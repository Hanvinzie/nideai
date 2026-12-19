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
import { getPersonaById } from "../../config/personas.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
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
export const MAX_TYPING_DELAY_MS = 2600;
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

export type TurnWaveInput = {
  roomId: string;
  waveId: string;
  userMessageId: string;
  userAreaHint?: string | null;
  scene: SceneOutput;
  emit: (event: WsServerEvent) => void;
  sleepFn?: (ms: number) => Promise<void>;
  emitCancelOnAbort?: boolean;
};

export async function executeTurnWave(
  input: TurnWaveInput,
): Promise<{ cancelled: boolean }> {
  const sleepFn = input.sleepFn ?? sleep;
  const emittedBySpeaker = new Map<PersonaId, string>();

  for (const turn of input.scene.turns) {
    if (!(await isWaveActive(input.roomId, input.waveId))) {
      if (input.emitCancelOnAbort) {
        input.emit({
          type: "turn.cancelled",
          payload: { wave_id: input.waveId, reason: "user_interrupted" },
        });
      }
      return { cancelled: true };
    }

    if (turn.action === "REACT") {
      const reactDelayMs = 600 + Math.floor(Math.random() * 600);
      await sleepFn(reactDelayMs);

      if (!(await isWaveActive(input.roomId, input.waveId))) {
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

    if (!(await isWaveActive(input.roomId, input.waveId))) {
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

    const aiMessageId = randomUUID();
    const messageCreatedAt = new Date();
    const replyToMessageId = resolveReplyTargetMessageId(
      turn.reply_to_ref,
      input.userMessageId,
      emittedBySpeaker,
    );
    const emittedBubbles: string[] = [];

    for (let bubbleIndex = 0; bubbleIndex < bubbles.length; bubbleIndex += 1) {
      const text = bubbles[bubbleIndex];
      if (!text) {
        continue;
      }

      const typingDelayMs = clampTypingDelayMs(
        text.length,
        persona.chat_style.typing_speed_cps,
      );
      await sleepFn(typingDelayMs);

      if (!(await isWaveActive(input.roomId, input.waveId))) {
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

      const isLastBubble = bubbleIndex === bubbles.length - 1;
      const placeCard = isLastBubble
        ? await resolveTurnPlaceCard(
            input.roomId,
            turn,
            input.userAreaHint ?? undefined,
          )
        : null;

      emittedBubbles.push(text);
      const metadata: Record<string, unknown> | undefined = placeCard
        ? { place_card: placeCard }
        : undefined;

      await prisma.message.upsert({
        where: { id: aiMessageId },
        update: {
          displayBubbles: emittedBubbles as Prisma.InputJsonValue,
          canonicalText: emittedBubbles.join(" "),
          ...(metadata ? { metadata: metadata as Prisma.InputJsonValue } : {}),
        },
        create: {
          id: aiMessageId,
          roomId: input.roomId,
          senderType: "ai",
          senderId: turn.speaker_id,
          replyToMessageId,
          modality: "chat",
          displayBubbles: emittedBubbles as Prisma.InputJsonValue,
          canonicalText: emittedBubbles.join(" "),
          reactions: [] as Prisma.InputJsonValue,
          ...(metadata ? { metadata: metadata as Prisma.InputJsonValue } : {}),
          createdAt: messageCreatedAt,
        },
      });

      if (bubbleIndex === 0) {
        await prisma.room.update({
          where: { id: input.roomId },
          data: { lastMessageAt: messageCreatedAt },
        });
      }

      emittedBySpeaker.set(turn.speaker_id, aiMessageId);

      input.emit({
        type: "message.bubble",
        payload: {
          wave_id: input.waveId,
          message_id: aiMessageId,
          bubble_index: bubbleIndex,
          is_last_bubble: isLastBubble,
          speaker_id: turn.speaker_id,
          reply_to_message_id: replyToMessageId,
          text,
          place_card: placeCard,
          created_at: messageCreatedAt.toISOString(),
        },
      });
    }

    input.emit({
      type: "ai.typing",
      payload: {
        wave_id: input.waveId,
        speaker_id: turn.speaker_id,
        is_typing: false,
      },
    });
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
          take: 15,
          select: {
            id: true,
            senderType: true,
            senderId: true,
            canonicalText: true,
            replyToMessageId: true,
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

        return {
          id: msg.id,
          sender_type: msg.senderType,
          sender_id: msg.senderId,
          canonical_text: msg.canonicalText,
          reply_to_message_id: msg.replyToMessageId,
          place_name:
            typeof placeCardObj?.name === "string" ? placeCardObj.name : null,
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
    });

    const scene = await sceneGenerator.generateScene(prompt, {
      maxSpeakTurns: waveDynamics.targetSpeakCount,
      maxReactTurns: waveDynamics.maxReactCount,
    });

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
