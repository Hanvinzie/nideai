import type { Message as PrismaMessage, PrismaClient } from "@prisma/client";
import type { Redis } from "ioredis";
import {
  PlaceCardSchema,
  ReactionSpeakerSchema,
  type AuthMode,
  type BoardAgendaResponse,
  type BoardMinutesResponse,
  type BoardStopResponse,
  type BootstrapResponse,
  type GetMessagesResponse,
  type Message,
  type PlaceCard,
  type Reaction,
  type RoomSummary,
  type RoomType,
} from "@app/shared-contracts";
import { AppError } from "../../app.js";
import { env, type Env } from "../../config/env.js";
import { getPublicPersonas } from "../../config/personas.js";
import { prisma as defaultPrisma } from "../../lib/prisma.js";
import { redis as defaultRedis } from "../../lib/redis.js";
import type { AuthContext } from "../../middleware/auth.js";
import {
  BOARD_MEETING_ROOM_TITLE,
  DEFAULT_MAX_REBUTTAL_ROUNDS,
  generateBoardMinutes,
  getBoardRoomRuntime,
  loadBoardAgenda,
  loadBoardMeta,
  removeBoardRoomRuntime,
  setBoardAgenda,
  stopBoardCycle,
} from "../../services/boardOrchestrator.js";
import { toUserPublic } from "../auth/index.js";
import { maybeRunMaintenanceAsync } from "../maintenance/cleanup.service.js";

const DEFAULT_ROOM_TITLE = "Grup Tongkrongan";

export function inferRoomTypeFromTitle(title: string): RoomType {
  return title.trim().toLowerCase() === BOARD_MEETING_ROOM_TITLE.toLowerCase()
    ? "board_meeting"
    : "tongkrongan";
}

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

export type ResetRoomResponse = {
  reset: true;
  room_id: string;
  deleted_messages: number;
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
  redis: Pick<Redis, "del" | "connect"> & { status?: string } = defaultRedis,
) {
  async function ensureDefaultRooms(userId: string): Promise<RoomSummary[]> {
    const existingRooms = await prisma.room.findMany({
      where: { userId },
      orderBy: [{ createdAt: "asc" }],
      select: {
        id: true,
        title: true,
        lastMessageAt: true,
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { canonicalText: true },
        },
      },
    });

    let tongkrongan = existingRooms.find(
      (r) => inferRoomTypeFromTitle(r.title) === "tongkrongan",
    );
    let boardMeeting = existingRooms.find(
      (r) => inferRoomTypeFromTitle(r.title) === "board_meeting",
    );

    if (!tongkrongan) {
      const created = await prisma.room.create({
        data: {
          userId,
          title: DEFAULT_ROOM_TITLE,
        },
        select: {
          id: true,
          title: true,
          lastMessageAt: true,
        },
      });
      tongkrongan = { ...created, messages: [] };
    }

    if (!boardMeeting) {
      const created = await prisma.room.create({
        data: {
          userId,
          title: BOARD_MEETING_ROOM_TITLE,
        },
        select: {
          id: true,
          title: true,
          lastMessageAt: true,
        },
      });
      boardMeeting = { ...created, messages: [] };
    }

    const [boardAgenda, boardMeta] = await Promise.all([
      loadBoardAgenda(boardMeeting.id),
      loadBoardMeta(boardMeeting.id),
    ]);
    const boardRuntime = getBoardRoomRuntime(boardMeeting.id);

    const summaries: RoomSummary[] = [
      {
        id: boardMeeting.id,
        name: BOARD_MEETING_ROOM_TITLE,
        type: "board_meeting",
        agenda: boardMeta?.agenda || boardAgenda,
        agendas: boardRuntime?.agendas ?? boardMeta?.agendas ?? [],
        phase: boardRuntime?.phase ?? boardMeta?.phase ?? "planning",
        timer_started_at:
          boardRuntime?.timerStartedAt ?? boardMeta?.timerStartedAt ?? null,
        timer_elapsed_ms:
          boardRuntime?.timerElapsedMs ?? boardMeta?.timerElapsedMs ?? 0,
        timer_running:
          boardRuntime?.timerRunning ?? boardMeta?.timerRunning ?? false,
        last_message_at: boardMeeting.lastMessageAt.toISOString(),
        last_message_preview:
          boardMeeting.messages[0]?.canonicalText.slice(0, 280) ?? null,
        unread_count: 0,
        current_rebuttal_round: boardRuntime?.currentRebuttalRound ?? 0,
        max_rebuttal_rounds:
          boardRuntime?.maxRebuttalRounds ?? DEFAULT_MAX_REBUTTAL_ROUNDS,
      },
      {
        id: tongkrongan.id,
        name: tongkrongan.title || DEFAULT_ROOM_TITLE,
        type: "tongkrongan",
        agenda: "",
        last_message_at: tongkrongan.lastMessageAt.toISOString(),
        last_message_preview:
          tongkrongan.messages[0]?.canonicalText.slice(0, 280) ?? null,
        unread_count: 0,
        current_rebuttal_round: 0,
        max_rebuttal_rounds: 0,
      },
    ];

    return summaries;
  }

  async function ensureDefaultRoom(userId: string): Promise<string> {
    const rooms = await ensureDefaultRooms(userId);
    const tongkrongan = rooms.find((r) => r.type === "tongkrongan");
    return tongkrongan?.id ?? rooms[0]!.id;
  }

  async function getBootstrap(auth: AuthContext | null): Promise<BootstrapResponse> {
    void maybeRunMaintenanceAsync();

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
      rooms: [],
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

    const rooms = await ensureDefaultRooms(user.id);
    const defaultRoomId =
      rooms.find((r) => r.type === "tongkrongan")?.id ?? rooms[0]?.id ?? null;

    return {
      ...baseResponse,
      user: toUserPublic(user),
      default_room_id: defaultRoomId,
      rooms,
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

  async function resetRoom(
    auth: AuthContext,
    roomId: string,
  ): Promise<ResetRoomResponse> {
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

    const deletedMessages = await prisma.$transaction(async (tx) => {
      const deleted = await tx.message.deleteMany({
        where: { roomId: room.id },
      });
      await tx.memorySummary.deleteMany({
        where: { roomId: room.id },
      });
      await tx.room.update({
        where: { id: room.id },
        data: { lastMessageAt: new Date() },
      });
      return deleted.count;
    });

    try {
      if (redis.status === "wait") {
        await redis.connect();
      }
      await redis.del(
        `session:places:${room.id}`,
        `room:turn:${room.id}`,
        `board:agenda:${room.id}`,
        `board:meta:${room.id}`,
      );
    } catch {
      // Best-effort Redis session cleanup
    }
    removeBoardRoomRuntime(room.id);

    return {
      reset: true,
      room_id: room.id,
      deleted_messages: deletedMessages,
    };
  }

  async function assertRoomOwnership(auth: AuthContext, roomId: string) {
    const room = await prisma.room.findUnique({
      where: { id: roomId },
      select: { id: true, userId: true, title: true },
    });
    if (!room) {
      throw new AppError(404, "NOT_FOUND", "Room not found");
    }
    if (room.userId !== auth.userId) {
      throw new AppError(403, "FORBIDDEN", "You do not have access to this room");
    }
    return room;
  }

  async function updateBoardAgenda(
    auth: AuthContext,
    roomId: string,
    agenda: string,
  ): Promise<BoardAgendaResponse> {
    const room = await assertRoomOwnership(auth, roomId);
    const savedAgenda = await setBoardAgenda(room.id, agenda);
    return {
      room_id: room.id,
      agenda: savedAgenda,
    };
  }

  async function stopBoardRoom(
    auth: AuthContext,
    roomId: string,
  ): Promise<BoardStopResponse> {
    const room = await assertRoomOwnership(auth, roomId);
    const stopped = stopBoardCycle(room.id);
    return {
      room_id: room.id,
      stopped,
    };
  }

  async function generateRoomMinutes(
    auth: AuthContext,
    roomId: string,
  ): Promise<BoardMinutesResponse> {
    const room = await assertRoomOwnership(auth, roomId);
    if (inferRoomTypeFromTitle(room.title) !== "board_meeting") {
      throw new AppError(
        400,
        "BAD_REQUEST",
        "Minutes generation is only available for Board Meeting rooms",
      );
    }
    const result = await generateBoardMinutes(room.id);
    return {
      room_id: room.id,
      message_id: result.messageId,
      markdown: result.markdown,
      created_at: result.createdAt,
    };
  }

  return {
    ensureDefaultRoom,
    ensureDefaultRooms,
    getBootstrap,
    getRoomMessages,
    resetRoom,
    updateBoardAgenda,
    stopBoardRoom,
    generateRoomMinutes,
  };
}

export const roomsService = createRoomsService();
