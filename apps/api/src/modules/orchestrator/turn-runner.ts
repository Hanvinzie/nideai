import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import {
  type PersonaId,
  type PlaceCard,
  type ReferencedPlaceId,
  type SceneOutput,
  type SceneTurn,
  type WsServerEvent,
} from "@app/shared-contracts";
import { env } from "../../config/env.js";
import { getPersonaById } from "../../config/personas.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import type { MultimodalPartInput } from "../attachments/attachment.service.js";
import {
  buildMapsSearchCard,
  detectLocalIntent,
  detectMapConfirmIntent,
  getSessionPlaceById,
  getUserLocation,
  resolveNearbyPlacesForRoom,
  type PlaceItem,
} from "../places/places.service.js";
import {
  formatWeatherContext,
  getWeatherForUserLocation,
} from "../weather/bmkg.service.js";
import {
  getUserTimeContext,
  resolveValidTimezone,
} from "../weather/time-context.js";
import { triggerMemoryCompaction } from "./memory-compactor.js";
import {
  buildScenePrompt,
  type PromptHistoryMessage,
} from "./prompt-builder.js";
import { sceneGenerator } from "./scene-generator.js";
import {
  extractRecentSpeakerCounts,
  rollWaveDynamics,
  scoreCandidates,
} from "./topic-scorer.js";

export const ROOM_TURN_TTL_SEC = 300;
export const MIN_TYPING_DELAY_MS = 700;
export const MAX_TYPING_DELAY_MS = 2200;
export const MIN_INTER_BUBBLE_PAUSE_MS = 250;
export const MAX_INTER_BUBBLE_PAUSE_MS = 400;
export const MIN_INTER_AI_PAUSE_MS = 350;
export const MAX_INTER_AI_PAUSE_MS = 650;
const SESSION_PLACE_KEYS: readonly ReferencedPlaceId[] = [
  "p1",
  "p2",
  "p3",
  "p4",
  "p5",
];

export function roomTurnKey(roomId: string): string {
  return `room:turn:${roomId}`;
}

export function clampTypingDelayMs(length: number, cps: number): number {
  const safeCps = Math.max(1, cps);
  const raw = Math.round((length / safeCps) * 1000);
  return Math.min(MAX_TYPING_DELAY_MS, Math.max(MIN_TYPING_DELAY_MS, raw));
}

export function computeTypingDelayMs(
  length: number,
  cps: number,
  randomFn: () => number = Math.random,
): number {
  const base = clampTypingDelayMs(length, cps);
  const unit = Math.min(1, Math.max(0, randomFn()));
  // +/- 12% jitter to keep typing cadence natural without exceeding bounds
  const jitterFactor = 1 + (unit * 2 - 1) * 0.12;
  return Math.min(
    MAX_TYPING_DELAY_MS,
    Math.max(MIN_TYPING_DELAY_MS, Math.round(base * jitterFactor)),
  );
}

function randomInRange(
  min: number,
  max: number,
  randomFn: () => number,
): number {
  const unit = Math.min(1, Math.max(0, randomFn()));
  return Math.round(min + unit * (max - min));
}

export type PlaceCardResolverDeps = {
  getSessionPlaceById: (
    roomId: string,
    placeId: ReferencedPlaceId,
  ) => Promise<PlaceCard | null>;
  buildMapsSearchCard: (query: string, areaHint?: string) => PlaceCard;
};

const defaultPlaceCardResolverDeps: PlaceCardResolverDeps = {
  getSessionPlaceById,
  buildMapsSearchCard,
};

export async function resolveTurnPlaceCard(
  roomId: string,
  turn: Pick<
    SceneTurn,
    "attach_place_card" | "referenced_place_id" | "maps_search_query"
  >,
  areaHint?: string | null,
  deps: PlaceCardResolverDeps = defaultPlaceCardResolverDeps,
): Promise<PlaceCard | null> {
  if (!turn.attach_place_card) {
    return null;
  }

  if (turn.referenced_place_id) {
    const cachedPlace = await deps.getSessionPlaceById(
      roomId,
      turn.referenced_place_id,
    );
    if (cachedPlace) {
      return cachedPlace;
    }
  }

  const searchQuery = turn.maps_search_query?.trim();
  if (searchQuery) {
    try {
      return deps.buildMapsSearchCard(searchQuery, areaHint ?? undefined);
    } catch {
      return null;
    }
  }

  return null;
}

export async function setActiveWave(
  roomId: string,
  waveId: string,
): Promise<string | null> {
  if (redis.status === "wait") {
    await redis.connect();
  }
  const key = roomTurnKey(roomId);
  const previousWaveId = await redis.get(key);
  await redis.set(key, waveId, "EX", ROOM_TURN_TTL_SEC);
  return previousWaveId;
}

export async function clearWaveIfMatches(
  roomId: string,
  waveId: string,
): Promise<void> {
  if (redis.status === "wait") {
    await redis.connect();
  }
  const key = roomTurnKey(roomId);
  const current = await redis.get(key);
  if (current === waveId) {
    await redis.del(key);
  }
}

export async function isWaveActive(
  roomId: string,
  waveId: string,
): Promise<boolean> {
  if (redis.status === "wait") {
    await redis.connect();
  }
  const current = await redis.get(roomTurnKey(roomId));
  return current === waveId;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function resolveReplyTargetMessageId(
  replyToRef: string | null,
  userMessageId: string,
  emittedBySpeaker: ReadonlyMap<PersonaId, string>,
): string | null {
  if (!replyToRef || replyToRef === "user_latest") {
    return userMessageId;
  }
  return emittedBySpeaker.get(replyToRef as PersonaId) ?? userMessageId;
}

async function appendReactionToMessage(
  targetMessageId: string,
  speakerId: PersonaId,
  emoji: string,
): Promise<void> {
  const existing = await prisma.message.findUnique({
    where: { id: targetMessageId },
    select: { reactions: true },
  });
  if (!existing) {
    return;
  }

  const currentReactions = Array.isArray(existing.reactions)
    ? [...(existing.reactions as Array<Record<string, unknown>>)]
    : [];

  currentReactions.push({
    emoji,
    speaker_id: speakerId,
    created_at: new Date().toISOString(),
  });

  await prisma.message.update({
    where: { id: targetMessageId },
    data: {
      reactions: currentReactions as Prisma.InputJsonValue,
    },
  });
}

export type PersistedBubbleInput = {
  id: string;
  roomId: string;
  senderId: PersonaId;
  replyToMessageId: string | null;
  text: string;
  placeCard: PlaceCard | null;
  createdAt: Date;
  isFirstBubbleOfTurn: boolean;
};

export type TurnWaveInput = {
  roomId: string;
  waveId: string;
  userMessageId: string;
  userAreaHint?: string | null;
  scene: SceneOutput;
  emit: (event: WsServerEvent) => void;
  sleepFn?: (ms: number) => Promise<void>;
  isWaveActiveFn?: (roomId: string, waveId: string) => Promise<boolean>;
  persistBubbleFn?: (data: PersistedBubbleInput) => Promise<void>;
  resolvePlaceCardFn?: (
    roomId: string,
    turn: Pick<
      SceneTurn,
      "attach_place_card" | "referenced_place_id" | "maps_search_query"
    >,
    areaHint?: string | null,
  ) => Promise<PlaceCard | null>;
  randomFn?: () => number;
  emitCancelOnAbort?: boolean;
};

async function defaultPersistBubble(data: PersistedBubbleInput): Promise<void> {
  const metadata: Record<string, unknown> | undefined = data.placeCard
    ? { place_card: data.placeCard }
    : undefined;

  await prisma.message.create({
    data: {
      id: data.id,
      roomId: data.roomId,
      senderType: "ai",
      senderId: data.senderId,
      replyToMessageId: data.replyToMessageId,
      modality: "chat",
      displayBubbles: [data.text] as Prisma.InputJsonValue,
      canonicalText: data.text,
      reactions: [] as Prisma.InputJsonValue,
      ...(metadata ? { metadata: metadata as Prisma.InputJsonValue } : {}),
      createdAt: data.createdAt,
    },
  });

  await prisma.room.update({
    where: { id: data.roomId },
    data: { lastMessageAt: data.createdAt },
  });
}

export async function executeTurnWave(
  input: TurnWaveInput,
): Promise<{ cancelled: boolean }> {
  const sleepFn = input.sleepFn ?? sleep;
  const checkActive = input.isWaveActiveFn ?? isWaveActive;
  const persistBubble = input.persistBubbleFn ?? defaultPersistBubble;
  const resolvePlaceCard = input.resolvePlaceCardFn ?? resolveTurnPlaceCard;
  const randomFn = input.randomFn ?? Math.random;
  const emittedBySpeaker = new Map<PersonaId, string>();
  const turns = input.scene.turns;

  for (let turnIndex = 0; turnIndex < turns.length; turnIndex += 1) {
    const turn = turns[turnIndex];
    if (!turn) continue;

    if (!(await checkActive(input.roomId, input.waveId))) {
      if (input.emitCancelOnAbort) {
        input.emit({
          type: "turn.cancelled",
          payload: { wave_id: input.waveId, reason: "user_interrupted" },
        });
      }
      return { cancelled: true };
    }

    if (turn.action === "REACT") {
      const reactDelayMs = randomInRange(600, 1200, randomFn);
      await sleepFn(reactDelayMs);

      if (!(await checkActive(input.roomId, input.waveId))) {
        if (input.emitCancelOnAbort) {
          input.emit({
            type: "turn.cancelled",
            payload: { wave_id: input.waveId, reason: "user_interrupted" },
          });
        }
        return { cancelled: true };
      }

      const targetMessageId =
        resolveReplyTargetMessageId(
          turn.reply_to_ref,
          input.userMessageId,
          emittedBySpeaker,
        ) ?? input.userMessageId;
      const emoji = (turn.emoji ?? "👍").trim() || "👍";

      await appendReactionToMessage(targetMessageId, turn.speaker_id, emoji);

      input.emit({
        type: "message.reaction",
        payload: {
          wave_id: input.waveId,
          target_message_id: targetMessageId,
          speaker_id: turn.speaker_id,
          emoji,
          action: "add",
        },
      });
      continue;
    }

    const bubbles = turn.bubbles ?? [];
    if (bubbles.length === 0) {
      continue;
    }

    const persona = getPersonaById(turn.speaker_id);
    await sleepFn(persona.chat_style.read_delay_ms);

    if (!(await checkActive(input.roomId, input.waveId))) {
      if (input.emitCancelOnAbort) {
        input.emit({
          type: "turn.cancelled",
          payload: { wave_id: input.waveId, reason: "user_interrupted" },
        });
      }
      return { cancelled: true };
    }

    input.emit({
      type: "ai.typing",
      payload: {
        wave_id: input.waveId,
        speaker_id: turn.speaker_id,
        is_typing: true,
      },
    });

    const baseReplyToMessageId = resolveReplyTargetMessageId(
      turn.reply_to_ref,
      input.userMessageId,
      emittedBySpeaker,
    );

    for (let bubbleIndex = 0; bubbleIndex < bubbles.length; bubbleIndex += 1) {
      const text = bubbles[bubbleIndex];
      if (!text) {
        continue;
      }

      const typingDelayMs = computeTypingDelayMs(
        text.length,
        persona.chat_style.typing_speed_cps,
        randomFn,
      );
      await sleepFn(typingDelayMs);

      // Re-check barge-in / wave cancellation before persisting and sending every bubble
      if (!(await checkActive(input.roomId, input.waveId))) {
        input.emit({
          type: "ai.typing",
          payload: {
            wave_id: input.waveId,
            speaker_id: turn.speaker_id,
            is_typing: false,
          },
        });
        if (input.emitCancelOnAbort) {
          input.emit({
            type: "turn.cancelled",
            payload: { wave_id: input.waveId, reason: "user_interrupted" },
          });
        }
        return { cancelled: true };
      }

      const isFirstBubbleOfTurn = bubbleIndex === 0;
      const isLastBubbleOfTurn = bubbleIndex === bubbles.length - 1;
      const bubbleMessageId = randomUUID();
      const messageCreatedAt = new Date();
      // Attach quote reply only to the first bubble so follow-up bubbles stay clean
      const replyToMessageId = isFirstBubbleOfTurn ? baseReplyToMessageId : null;
      const placeCard = isLastBubbleOfTurn
        ? await resolvePlaceCard(
            input.roomId,
            turn,
            input.userAreaHint ?? undefined,
          )
        : null;

      await persistBubble({
        id: bubbleMessageId,
        roomId: input.roomId,
        senderId: turn.speaker_id,
        replyToMessageId,
        text,
        placeCard,
        createdAt: messageCreatedAt,
        isFirstBubbleOfTurn,
      });

      if (isFirstBubbleOfTurn) {
        emittedBySpeaker.set(turn.speaker_id, bubbleMessageId);
      }

      input.emit({
        type: "message.bubble",
        payload: {
          wave_id: input.waveId,
          message_id: bubbleMessageId,
          bubble_index: 0,
          is_last_bubble: true,
          speaker_id: turn.speaker_id,
          reply_to_message_id: replyToMessageId,
          text,
          place_card: placeCard,
          created_at: messageCreatedAt.toISOString(),
        },
      });

      if (!isLastBubbleOfTurn) {
        const interBubblePauseMs = randomInRange(
          MIN_INTER_BUBBLE_PAUSE_MS,
          MAX_INTER_BUBBLE_PAUSE_MS,
          randomFn,
        );
        await sleepFn(interBubblePauseMs);
      }
    }

    input.emit({
      type: "ai.typing",
      payload: {
        wave_id: input.waveId,
        speaker_id: turn.speaker_id,
        is_typing: false,
      },
    });

    if (turnIndex < turns.length - 1) {
      const interAiPauseMs = randomInRange(
        MIN_INTER_AI_PAUSE_MS,
        MAX_INTER_AI_PAUSE_MS,
        randomFn,
      );
      await sleepFn(interAiPauseMs);
    }
  }

  return { cancelled: false };
}

async function readExistingSessionPlaces(roomId: string): Promise<PlaceItem[]> {
  const results = await Promise.all(
    SESSION_PLACE_KEYS.map((key) => getSessionPlaceById(roomId, key)),
  );
  const items: PlaceItem[] = [];
  for (const card of results) {
    if (!card) continue;
    items.push({
      id: card.place_id,
      name: card.name,
      short_address: card.short_address,
      category: card.category,
      maps_url: card.maps_url,
    });
  }
  return items;
}

export type ProcessUserTurnInput = {
  userId: string;
  roomId: string;
  waveId: string;
  userMessageId: string;
  userText: string;
  replyToMessageId: string | null;
  attachment?: MultimodalPartInput | null;
  timezone?: string;
  emit: (event: WsServerEvent) => void;
};

export async function processUserChatTurn(
  input: ProcessUserTurnInput,
): Promise<void> {
  try {
    const [user, memorySummary, rawHistory, replyMessage, userLocation] =
      await Promise.all([
        prisma.user.findUnique({
          where: { id: input.userId },
          select: { displayName: true },
        }),
        prisma.memorySummary.findUnique({
          where: { roomId: input.roomId },
          select: { summaryText: true, userFactsJson: true },
        }),
        prisma.message.findMany({
          where: {
            roomId: input.roomId,
            id: { not: input.userMessageId },
          },
          orderBy: { createdAt: "desc" },
          take: env.CONTEXT_MESSAGE_LIMIT * 3,
          select: {
            id: true,
            senderType: true,
            senderId: true,
            canonicalText: true,
            replyToMessageId: true,
            reactions: true,
            metadata: true,
            createdAt: true,
          },
        }),
        input.replyToMessageId
          ? prisma.message.findUnique({
              where: { id: input.replyToMessageId },
              select: { senderId: true },
            })
          : Promise.resolve(null),
        getUserLocation(input.userId),
      ]);

    if (!(await isWaveActive(input.roomId, input.waveId))) {
      return;
    }

    const recentMessages: PromptHistoryMessage[] = rawHistory
      .reverse()
      .map((msg) => {
        const meta =
          msg.metadata &&
          typeof msg.metadata === "object" &&
          !Array.isArray(msg.metadata)
            ? (msg.metadata as Record<string, unknown>)
            : null;
        const placeCardObj =
          meta?.place_card &&
          typeof meta.place_card === "object" &&
          !Array.isArray(meta.place_card)
            ? (meta.place_card as Record<string, unknown>)
            : null;
        const attachmentObj =
          meta?.attachment &&
          typeof meta.attachment === "object" &&
          !Array.isArray(meta.attachment)
            ? (meta.attachment as Record<string, unknown>)
            : null;
        const userReactions = Array.isArray(msg.reactions)
          ? (msg.reactions as Array<Record<string, unknown>>)
              .filter(
                (r) =>
                  r &&
                  r.speaker_id === "user" &&
                  typeof r.emoji === "string" &&
                  r.emoji.trim().length > 0,
              )
              .map((r) => String(r.emoji))
          : [];

        return {
          id: msg.id,
          sender_type: msg.senderType,
          sender_id: msg.senderId,
          canonical_text: msg.canonicalText,
          reply_to_message_id: msg.replyToMessageId,
          place_name:
            typeof placeCardObj?.name === "string" ? placeCardObj.name : null,
          attachment_name:
            typeof attachmentObj?.file_name === "string"
              ? attachmentObj.file_name
              : null,
          user_reactions: userReactions,
          created_at: msg.createdAt,
        };
      });

    const resolvedTimezone = resolveValidTimezone(
      input.timezone ?? userLocation?.timezone,
    );
    const userTime = getUserTimeContext(resolvedTimezone);
    const timeContext = userTime.compactFormatted;
    const isLateNight = userTime.isLateNight;

    const recentSpeakers = extractRecentSpeakerCounts(recentMessages, 2);
    const scoring = scoreCandidates({
      text: input.userText,
      replyToSenderId: replyMessage?.senderId ?? null,
      recentSpeakers,
      isLateNight,
    });
    const waveDynamics = rollWaveDynamics({
      topic: scoring.topic,
      candidates: scoring.candidates,
      isLateNight,
    });

    const isLocationTopic =
      scoring.topic === "kuliner_lokal" || detectLocalIntent(input.userText);
    const isMapConfirm = detectMapConfirmIntent(input.userText);

    let placesAvailable = false;
    let places: PlaceItem[] = [];

    const weatherPromise = userLocation
      ? getWeatherForUserLocation(userLocation.lat, userLocation.lng)
      : Promise.resolve(null);

    if (isLocationTopic) {
      const resolved = await resolveNearbyPlacesForRoom(
        input.userId,
        input.roomId,
        input.userText,
      );
      placesAvailable = resolved.places_available;
      places = resolved.places;
    } else if (isMapConfirm) {
      const existingPlaces = await readExistingSessionPlaces(input.roomId);
      if (existingPlaces.length > 0) {
        placesAvailable = true;
        places = existingPlaces;
      }
    }

    const weatherSummary = await weatherPromise;
    const weatherContext = formatWeatherContext(weatherSummary);

    if (!(await isWaveActive(input.roomId, input.waveId))) {
      return;
    }

    const userFacts =
      memorySummary?.userFactsJson &&
      typeof memorySummary.userFactsJson === "object" &&
      !Array.isArray(memorySummary.userFactsJson)
        ? (memorySummary.userFactsJson as Record<string, unknown>)
        : {};

    const prompt = buildScenePrompt({
      userText: input.userText,
      userDisplayName: user?.displayName ?? "Kamu",
      latestUserMessageId: input.userMessageId,
      replyToMessageId: input.replyToMessageId,
      scoring,
      waveDynamics,
      memorySummary: memorySummary
        ? {
            summary_text: memorySummary.summaryText,
            user_facts_json: userFacts,
          }
        : null,
      recentMessages,
      location: {
        is_location_topic: isLocationTopic,
        is_map_confirm: isMapConfirm,
        user_has_location: Boolean(userLocation),
        places_available: placesAvailable,
        places,
      },
      timeContext,
      weatherContext,
      isLateNight,
      timezone: resolvedTimezone,
    });

    const scene = await sceneGenerator.generateScene(
      prompt,
      {
        maxSpeakTurns: waveDynamics.targetSpeakCount,
        maxReactTurns: waveDynamics.maxReactCount,
      },
      input.attachment,
    );

    if (!(await isWaveActive(input.roomId, input.waveId))) {
      return;
    }

    const result = await executeTurnWave({
      roomId: input.roomId,
      waveId: input.waveId,
      userMessageId: input.userMessageId,
      userAreaHint: userLocation?.areaHint ?? null,
      scene,
      emit: input.emit,
    });

    if (!result.cancelled) {
      await clearWaveIfMatches(input.roomId, input.waveId);
      triggerMemoryCompaction(input.roomId);
    }
  } catch (error) {
    console.error("[orchestrator] processUserChatTurn failed:", error);
    await clearWaveIfMatches(input.roomId, input.waveId).catch(() => undefined);
    input.emit({
      type: "turn.cancelled",
      payload: {
        wave_id: input.waveId,
        reason: "error",
      },
    });
  }
}
