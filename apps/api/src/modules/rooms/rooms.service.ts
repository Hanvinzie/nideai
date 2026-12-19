import type { Message as PrismaMessage, PrismaClient } from "@prisma/client";
import {
  PlaceCardSchema,
  ReactionSpeakerSchema,
  type AuthMode,
  type BootstrapResponse,
  type GetMessagesResponse,
  type Message,
  type PlaceCard,
  type Reaction,
} from "@app/shared-contracts";
import { AppError } from "../../app.js";
import { env, type Env } from "../../config/env.js";
import { getPublicPersonas } from "../../config/personas.js";
import { prisma as defaultPrisma } from "../../lib/prisma.js";
import type { AuthContext } from "../../middleware/auth.js";
import { toUserPublic } from "../auth/index.js";

const DEFAULT_ROOM_TITLE = "Grup Tongkrongan";

function mapAuthMode(mode: Env["AUTH_MODE"]): AuthMode {
  switch (mode) {
    case "dev_bypass":
      return "dev_bypass";
    case "guest":
      return "guest_allowed";
    case "jwt":
      return "auth_required";
  }
}

function parseDisplayBubbles(raw: unknown, fallbackText: string): string[] {
  if (Array.isArray(raw)) {
    const bubbles = raw
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
      .slice(0, 3)
      .map((item) => item.slice(0, 280));
    if (bubbles.length > 0) {
      return bubbles;
    }
  }
  return [fallbackText.slice(0, 280) || " "];
}

function parsePlaceCard(metadata: unknown): PlaceCard | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return null;
  }
  const candidate = (metadata as Record<string, unknown>).place_card;
  if (!candidate) {
    return null;
  }
  const parsed = PlaceCardSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

function parseReactions(raw: unknown): Reaction[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const reactions: Reaction[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }
    const record = item as Record<string, unknown>;
    const emoji = typeof record.emoji === "string" ? record.emoji.trim() : "";
    const speakerCandidate = record.speaker_id ?? record.persona_id;
    const parsedSpeaker = ReactionSpeakerSchema.safeParse(speakerCandidate);
    if (!emoji || emoji.length > 8 || !parsedSpeaker.success) {
      continue;
    }
    const reaction: Reaction = {
      emoji,
      speaker_id: parsedSpeaker.data,
    };
    if (typeof record.created_at === "string") {
      reaction.created_at = record.created_at;
    }
    reactions.push(reaction);
  }
  return reactions;
}

function toMessageDto(record: PrismaMessage): Message {
  return {
    id: record.id,
    room_id: record.roomId,
    sender_type: record.senderType === "user" ? "user" : "ai",
    sender_id: record.senderId,
    reply_to_message_id: record.replyToMessageId,
    display_bubbles: parseDisplayBubbles(record.displayBubbles, record.canonicalText),
    canonical_text: record.canonicalText,
    place_card: parsePlaceCard(record.metadata),
    reactions: parseReactions(record.reactions),
    created_at: record.createdAt.toISOString(),
  };
}

export type RoomsServiceConfig = {
  authMode: Env["AUTH_MODE"];
  allowGuestUpgrade: boolean;
  googleOAuthEnabled: boolean;
};

export function createRoomsService(
  prisma: PrismaClient = defaultPrisma,
  config: RoomsServiceConfig = {
    authMode: env.AUTH_MODE,
    allowGuestUpgrade: env.ALLOW_GUEST_UPGRADE,
    googleOAuthEnabled: Boolean(
      env.GOOGLE_CLIENT_ID &&
        env.GOOGLE_CLIENT_SECRET &&
        env.GOOGLE_REDIRECT_URI &&
        env.FRONTEND_AUTH_CALLBACK_URL,
    ),
  },
) {
  async function ensureDefaultRoom(userId: string): Promise<string> {
    const existing = await prisma.room.findFirst({
      where: { userId },
      orderBy: [{ createdAt: "asc" }],
      select: { id: true },
    });
    if (existing) {
      return existing.id;
    }
    const created = await prisma.room.create({
      data: {
        userId,
        title: DEFAULT_ROOM_TITLE,
      },
      select: { id: true },
    });
    return created.id;
  }

  async function getBootstrap(auth: AuthContext | null): Promise<BootstrapResponse> {
    const baseResponse: BootstrapResponse = {
      auth_mode: mapAuthMode(config.authMode),
      features: {
        google_oauth_enabled: config.googleOAuthEnabled,
        guest_login_enabled:
          config.authMode === "guest" || config.allowGuestUpgrade,
        location_enabled: true,
      },
      user: null,
      default_room_id: null,
      personas: getPublicPersonas(),
    };

    if (!auth) {
      return baseResponse;
    }

    const user = await prisma.user.findUnique({
      where: { id: auth.userId },
    });

    if (!user || !user.isActive) {
      return baseResponse;
    }

    const defaultRoomId = await ensureDefaultRoom(user.id);

    return {
      ...baseResponse,
      user: toUserPublic(user),
      default_room_id: defaultRoomId,
    };
  }

  async function getRoomMessages(
    auth: AuthContext,
    roomId: string,
    params: { cursor?: string; limit: number },
  ): Promise<GetMessagesResponse> {
    const room = await prisma.room.findUnique({
      where: { id: roomId },
      select: { id: true, userId: true },
    });

    if (!room) {
      throw new AppError(404, "NOT_FOUND", "Room not found");
    }

    if (room.userId !== auth.userId) {
      throw new AppError(403, "FORBIDDEN", "You do not have access to this room");
    }

    const limit = Math.min(Math.max(params.limit, 1), 100);

    let cursorMessage: { id: string; createdAt: Date } | null = null;
    if (params.cursor) {
      cursorMessage = await prisma.message.findFirst({
        where: { id: params.cursor, roomId: room.id },
        select: { id: true, createdAt: true },
      });
      if (!cursorMessage) {
        throw new AppError(400, "BAD_REQUEST", "Invalid pagination cursor");
      }
    }

    const rows = await prisma.message.findMany({
      where: {
        roomId: room.id,
        senderType: { in: ["user", "ai"] },
        ...(cursorMessage
          ? {
              OR: [
                { createdAt: { lt: cursorMessage.createdAt } },
                {
                  createdAt: cursorMessage.createdAt,
                  id: { lt: cursorMessage.id },
                },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const lastRow = pageRows[pageRows.length - 1];

    return {
      messages: pageRows.map(toMessageDto),
      next_cursor: hasMore && lastRow ? lastRow.id : null,
    };
  }

  return {
    ensureDefaultRoom,
    getBootstrap,
    getRoomMessages,
  };
}

export const roomsService = createRoomsService();
