import { createHash, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { Redis } from "ioredis";
import { env } from "../../config/env.js";
import { prisma as defaultPrisma } from "../../lib/prisma.js";
import { redis as defaultRedis } from "../../lib/redis.js";

export const CLEANUP_LOCK_KEY = "maintenance:cleanup:last_run";
export const CLEANUP_BATCH_SIZE = 200;
export const MAX_BATCHES_PER_CATEGORY = 5;
export const MAX_ROOMS_PER_RUN = 50;
export const MIN_RECENT_MESSAGES_TO_KEEP = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type CleanupSummary = {
  deleted_sessions: number;
  deleted_guest_users: number;
  deleted_messages: number;
  rooms_checked: number;
  duration_ms: number;
};

export type CleanupConfig = {
  roomMaxMessages: number;
  messageRetentionDays: number;
  guestRetentionDays: number;
  tokenRetentionDays: number;
  cleanupIntervalSec: number;
  cleanupSecret: string;
};

export type CleanupServiceDeps = {
  prisma: PrismaClient;
  redis: Pick<Redis, "set" | "del" | "connect"> & { status?: string };
  config: CleanupConfig;
  now: () => Date;
};

function sha256Buffer(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

export function verifyCleanupSecret(
  provided: string | undefined,
  expected: string,
): boolean {
  const cleanExpected = expected.trim();
  const cleanProvided = provided?.trim() ?? "";
  if (!cleanExpected || !cleanProvided) {
    return false;
  }
  return timingSafeEqual(
    sha256Buffer(cleanProvided),
    sha256Buffer(cleanExpected),
  );
}

export function createCleanupService(
  deps: CleanupServiceDeps = {
    prisma: defaultPrisma,
    redis: defaultRedis,
    config: {
      roomMaxMessages: env.ROOM_MAX_MESSAGES,
      messageRetentionDays: env.MESSAGE_RETENTION_DAYS,
      guestRetentionDays: env.GUEST_RETENTION_DAYS,
      tokenRetentionDays: env.TOKEN_RETENTION_DAYS,
      cleanupIntervalSec: env.CLEANUP_INTERVAL_SEC,
      cleanupSecret: env.CLEANUP_SECRET,
    },
    now: () => new Date(),
  },
) {
  async function cleanupExpiredSessions(now: Date): Promise<number> {
    const revokedCutoff = new Date(
      now.getTime() - deps.config.tokenRetentionDays * MS_PER_DAY,
    );
    let totalDeleted = 0;

    for (let batch = 0; batch < MAX_BATCHES_PER_CATEGORY; batch += 1) {
      const rows = await deps.prisma.refreshSession.findMany({
        where: {
          OR: [
            { expiresAt: { lt: now } },
            { revokedAt: { lt: revokedCutoff } },
          ],
        },
        select: { id: true },
        take: CLEANUP_BATCH_SIZE,
      });

      if (rows.length === 0) {
        break;
      }

      const ids = rows.map((row) => row.id);
      const deleted = await deps.prisma.refreshSession.deleteMany({
        where: { id: { in: ids } },
      });
      totalDeleted += deleted.count;

      if (rows.length < CLEANUP_BATCH_SIZE) {
        break;
      }
    }

    return totalDeleted;
  }

  async function cleanupInactiveGuests(now: Date): Promise<number> {
    const guestCutoff = new Date(
      now.getTime() - deps.config.guestRetentionDays * MS_PER_DAY,
    );
    let totalDeleted = 0;

    for (let batch = 0; batch < MAX_BATCHES_PER_CATEGORY; batch += 1) {
      const candidates = await deps.prisma.user.findMany({
        where: {
          accountType: "guest",
          updatedAt: { lt: guestCutoff },
          rooms: {
            every: {
              lastMessageAt: { lt: guestCutoff },
            },
          },
        },
        select: { id: true },
        take: CLEANUP_BATCH_SIZE,
      });

      if (candidates.length === 0) {
        break;
      }

      const ids = candidates.map((u) => u.id);
      // Cascade on User cleans up rooms, messages, memory_summaries, refresh_sessions, oauth_accounts
      const deleted = await deps.prisma.user.deleteMany({
        where: {
          id: { in: ids },
          accountType: "guest",
        },
      });
      totalDeleted += deleted.count;

      // Best-effort cleanup of passive user location keys in Redis
      if (ids.length > 0) {
        const locKeys = ids.map((id) => `user:loc:${id}`);
        await deps.redis.del(...locKeys).catch(() => undefined);
      }

      if (candidates.length < CLEANUP_BATCH_SIZE) {
        break;
      }
    }

    return totalDeleted;
  }

  async function cleanupRoomMessages(
    roomId: string,
    messageCutoff: Date,
  ): Promise<number> {
    const summary = await deps.prisma.memorySummary.findUnique({
      where: { roomId },
      select: { coveredUntilMsgId: true, updatedAt: true },
    });

    // Strict safety rule: never delete messages that have not yet been summarized
    if (!summary || !summary.coveredUntilMsgId) {
      return 0;
    }

    const coveredMessage = await deps.prisma.message.findUnique({
      where: { id: summary.coveredUntilMsgId },
      select: { id: true, createdAt: true },
    });

    // Preserve the coveredUntilMsgId anchor itself so memory-compactor keeps its cursor intact
    const summarizedWatermark = coveredMessage
      ? coveredMessage.createdAt
      : summary.updatedAt;

    const totalCount = await deps.prisma.message.count({
      where: { roomId },
    });
    if (totalCount <= MIN_RECENT_MESSAGES_TO_KEEP) {
      return 0;
    }

    // Always protect at least the 30 newest messages + the coveredUntilMsgId anchor
    const recentProtected = await deps.prisma.message.findMany({
      where: { roomId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: MIN_RECENT_MESSAGES_TO_KEEP,
      select: { id: true },
    });

    const protectedIds = new Set<string>(recentProtected.map((m) => m.id));
    protectedIds.add(summary.coveredUntilMsgId);
    const protectedIdList = Array.from(protectedIds);

    const safeCap = Math.max(
      MIN_RECENT_MESSAGES_TO_KEEP,
      deps.config.roomMaxMessages,
    );
    let roomDeleted = 0;

    // Pass 1: Delete summarized messages older than MESSAGE_RETENTION_DAYS
    const retentionCeiling =
      messageCutoff.getTime() < summarizedWatermark.getTime()
        ? messageCutoff
        : summarizedWatermark;

    for (let batch = 0; batch < MAX_BATCHES_PER_CATEGORY; batch += 1) {
      const oldRows = await deps.prisma.message.findMany({
        where: {
          roomId,
          id: { notIn: protectedIdList },
          createdAt: { lt: retentionCeiling },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
        take: CLEANUP_BATCH_SIZE,
      });

      if (oldRows.length === 0) {
        break;
      }

      const ids = oldRows.map((row) => row.id);
      const deleted = await deps.prisma.message.deleteMany({
        where: { id: { in: ids } },
      });
      roomDeleted += deleted.count;

      if (oldRows.length < CLEANUP_BATCH_SIZE) {
        break;
      }
    }

    // Pass 2: If room still exceeds ROOM_MAX_MESSAGES, trim oldest summarized messages
    let remainingExcess = totalCount - roomDeleted - safeCap;
    for (
      let batch = 0;
      batch < MAX_BATCHES_PER_CATEGORY && remainingExcess > 0;
      batch += 1
    ) {
      const takeCount = Math.min(CLEANUP_BATCH_SIZE, remainingExcess);
      const excessRows = await deps.prisma.message.findMany({
        where: {
          roomId,
          id: { notIn: protectedIdList },
          createdAt: { lt: summarizedWatermark },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true },
        take: takeCount,
      });

      if (excessRows.length === 0) {
        break;
      }

      const ids = excessRows.map((row) => row.id);
      const deleted = await deps.prisma.message.deleteMany({
        where: { id: { in: ids } },
      });
      roomDeleted += deleted.count;
      remainingExcess -= deleted.count;

      if (excessRows.length < takeCount) {
        break;
      }
    }

    return roomDeleted;
  }

  async function cleanupOldRoomMessages(
    now: Date,
  ): Promise<{ deletedMessages: number; roomsChecked: number }> {
    const messageCutoff = new Date(
      now.getTime() - deps.config.messageRetentionDays * MS_PER_DAY,
    );

    // Only rooms that already have a MemorySummary can have summarized messages pruned
    const summarizedRooms = await deps.prisma.memorySummary.findMany({
      where: {
        coveredUntilMsgId: { not: null },
      },
      select: { roomId: true },
      orderBy: { updatedAt: "asc" },
      take: MAX_ROOMS_PER_RUN,
    });

    let deletedMessages = 0;
    for (const entry of summarizedRooms) {
      deletedMessages += await cleanupRoomMessages(entry.roomId, messageCutoff);
    }

    return {
      deletedMessages,
      roomsChecked: summarizedRooms.length,
    };
  }

  async function runMaintenanceCleanup(): Promise<CleanupSummary> {
    const startedAt = Date.now();
    const now = deps.now();

    const deletedSessions = await cleanupExpiredSessions(now);
    const deletedGuestUsers = await cleanupInactiveGuests(now);
    const { deletedMessages, roomsChecked } = await cleanupOldRoomMessages(now);

    return {
      deleted_sessions: deletedSessions,
      deleted_guest_users: deletedGuestUsers,
      deleted_messages: deletedMessages,
      rooms_checked: roomsChecked,
      duration_ms: Math.max(0, Date.now() - startedAt),
    };
  }

  async function maybeRunMaintenanceAsync(): Promise<boolean> {
    try {
      if (deps.redis.status === "wait") {
        await deps.redis.connect();
      }
      const acquired = await deps.redis.set(
        CLEANUP_LOCK_KEY,
        "1",
        "EX",
        deps.config.cleanupIntervalSec,
        "NX",
      );
      if (acquired !== "OK") {
        return false;
      }
    } catch {
      // Never block or fail caller requests if Redis lock fails
      return false;
    }

    void runMaintenanceCleanup().catch((error: unknown) => {
      console.error("[maintenance] async cleanup failed:", error);
    });

    return true;
  }

  return {
    config: deps.config,
    cleanupExpiredSessions,
    cleanupInactiveGuests,
    cleanupRoomMessages,
    runMaintenanceCleanup,
    maybeRunMaintenanceAsync,
  };
}

export const cleanupService = createCleanupService();

export function maybeRunMaintenanceAsync(): Promise<boolean> {
  return cleanupService.maybeRunMaintenanceAsync();
}
