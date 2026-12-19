import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PrismaClient } from "@prisma/client";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppEnv } from "../../app.js";
import type { CleanupServiceDeps } from "./cleanup.service.js";

// Populate minimal valid env before importing modules that parse env at load time
process.env.APP_ENV = "development";
process.env.AUTH_MODE = "guest";
process.env.ALLOW_GUEST_UPGRADE = "true";
process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/test";
process.env.DIRECT_URL = "postgresql://user:pass@localhost:5432/test";
process.env.REDIS_URL = "redis://localhost:6379";
process.env.JWT_SECRET = "test-secret-key-with-at-least-32-characters-long";
process.env.CORS_ALLOWED_ORIGINS = "http://localhost:3000";

const { AppError } = await import("../../app.js");
const { buildScenePrompt, truncateContextMessageText } = await import(
  "../orchestrator/prompt-builder.js"
);
const { scoreCandidates } = await import("../orchestrator/topic-scorer.js");
const {
  CLEANUP_LOCK_KEY,
  MIN_RECENT_MESSAGES_TO_KEEP,
  createCleanupService,
  verifyCleanupSecret,
} = await import("./cleanup.service.js");
const { createMaintenanceRouter } = await import("./cleanup.routes.js");

function createFakeRedis() {
  const store = new Map<string, string>();
  const ttls = new Map<string, number>();

  return {
    store,
    ttls,
    redis: {
      status: "ready",
      async connect() {
        return;
      },
      async set(
        key: string,
        value: string,
        exMode?: string,
        ttl?: number,
        nxMode?: string,
      ) {
        if (nxMode === "NX" && store.has(key)) {
          return null;
        }
        store.set(key, value);
        if (exMode === "EX" && typeof ttl === "number") {
          ttls.set(key, ttl);
        }
        return "OK" as const;
      },
      async del(...keys: string[]) {
        let count = 0;
        for (const key of keys) {
          if (store.delete(key)) count += 1;
        }
        return count;
      },
    } as unknown as CleanupServiceDeps["redis"],
  };
}

type FakeMessage = {
  id: string;
  roomId: string;
  createdAt: Date;
};

type FakeSummary = {
  roomId: string;
  coveredUntilMsgId: string | null;
  updatedAt: Date;
};

function createFakeCleanupPrisma(initial: {
  messages: FakeMessage[];
  summaries: FakeSummary[];
}) {
  let messages = [...initial.messages];
  const summaries = [...initial.summaries];

  const prisma = {
    refreshSession: {
      async findMany() {
        return [];
      },
      async deleteMany() {
        return { count: 0 };
      },
    },
    user: {
      async findMany() {
        return [];
      },
      async deleteMany() {
        return { count: 0 };
      },
    },
    memorySummary: {
      async findUnique(args: { where: { roomId: string } }) {
        return summaries.find((s) => s.roomId === args.where.roomId) ?? null;
      },
      async findMany() {
        return summaries
          .filter((s) => s.coveredUntilMsgId !== null)
          .map((s) => ({ roomId: s.roomId }));
      },
    },
    message: {
      async findUnique(args: { where: { id: string } }) {
        return messages.find((m) => m.id === args.where.id) ?? null;
      },
      async count(args: { where: { roomId: string } }) {
        return messages.filter((m) => m.roomId === args.where.roomId).length;
      },
      async findMany(args: {
        where: {
          roomId: string;
          id?: { notIn?: string[] };
          createdAt?: { lt?: Date };
        };
        orderBy?: Array<{ createdAt?: "asc" | "desc"; id?: "asc" | "desc" }>;
        take?: number;
      }) {
        const excluded = new Set(args.where.id?.notIn ?? []);
        let filtered = messages.filter((m) => {
          if (m.roomId !== args.where.roomId) return false;
          if (excluded.has(m.id)) return false;
          if (
            args.where.createdAt?.lt &&
            !(m.createdAt.getTime() < args.where.createdAt.lt.getTime())
          ) {
            return false;
          }
          return true;
        });

        const dir = args.orderBy?.[0]?.createdAt ?? "asc";
        filtered = [...filtered].sort((a, b) => {
          const diff = a.createdAt.getTime() - b.createdAt.getTime();
          if (diff !== 0) return dir === "desc" ? -diff : diff;
          return dir === "desc"
            ? b.id.localeCompare(a.id)
            : a.id.localeCompare(b.id);
        });

        return typeof args.take === "number"
          ? filtered.slice(0, args.take)
          : filtered;
      },
      async deleteMany(args: { where: { id: { in: string[] } } }) {
        const toDelete = new Set(args.where.id.in);
        const before = messages.length;
        messages = messages.filter((m) => !toDelete.has(m.id));
        return { count: before - messages.length };
      },
    },
  };

  return {
    prisma: prisma as unknown as PrismaClient,
    getRemainingMessages: () => [...messages],
  };
}

describe("prompt-builder context capping", () => {
  it("keeps only CONTEXT_MESSAGE_LIMIT newest messages and truncates older ones while preserving last 2 full", () => {
    const longText = "A".repeat(420);
    const recentMessages = Array.from({ length: 16 }, (_, idx) => ({
      id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      sender_type: "user" as const,
      sender_id: "user-1",
      canonical_text: `msg-${idx + 1}-${longText}`,
      reply_to_message_id: null,
      created_at: new Date(1_700_000_000_000 + idx * 1000),
    }));

    const scoring = scoreCandidates({ text: "halo", replyToSenderId: null });
    const built = buildScenePrompt({
      userText: "halo semua",
      userDisplayName: "Budi",
      latestUserMessageId: "00000000-0000-4000-8000-000000000099",
      replyToMessageId: null,
      scoring,
      memorySummary: null,
      recentMessages,
      location: {
        is_location_topic: false,
        is_map_confirm: false,
        user_has_location: false,
        places_available: false,
        places: [],
      },
      contextMessageLimit: 6,
      contextMaxCharsPerMsg: 80,
    });

    // Should drop msg-1..msg-10 and include msg-11..msg-16
    assert.ok(!built.userPrompt.includes("msg-10-"));
    assert.ok(built.userPrompt.includes("=== 6 PESAN TERAKHIR ==="));
    assert.ok(built.userPrompt.includes("msg-11-"));

    // msg-11..msg-14 should be truncated with "..."
    const expectedOldTruncated = truncateContextMessageText(`msg-11-${longText}`, 80);
    assert.ok(expectedOldTruncated.endsWith("..."));
    assert.ok(expectedOldTruncated.length <= 80);
    assert.ok(built.userPrompt.includes(expectedOldTruncated));
    assert.ok(!built.userPrompt.includes(`msg-11-${longText}`));

    // Last 2 messages (msg-15 & msg-16) must NOT be truncated
    assert.ok(built.userPrompt.includes(`msg-15-${longText}`));
    assert.ok(built.userPrompt.includes(`msg-16-${longText}`));

    // Original input message must remain unmutated
    assert.equal(recentMessages[10]?.canonical_text, `msg-11-${longText}`);
  });
});

describe("cleanup.service retention safety rules", () => {
  it("never deletes messages in rooms without memory_summaries", async () => {
    const now = new Date("2026-12-19T12:00:00.000Z");
    const messages: FakeMessage[] = Array.from({ length: 60 }, (_, idx) => ({
      id: `m-${String(idx + 1).padStart(3, "0")}`,
      roomId: "room-unsummarized",
      createdAt: new Date(now.getTime() - (100 - idx) * 24 * 60 * 60 * 1000),
    }));

    const fakeDb = createFakeCleanupPrisma({ messages, summaries: [] });
    const fakeRedis = createFakeRedis();
    const service = createCleanupService({
      prisma: fakeDb.prisma,
      redis: fakeRedis.redis,
      config: {
        roomMaxMessages: 40,
        messageRetentionDays: 30,
        guestRetentionDays: 14,
        tokenRetentionDays: 7,
        cleanupIntervalSec: 43200,
        cleanupSecret: "",
      },
      now: () => now,
    });

    const deleted = await service.cleanupRoomMessages(
      "room-unsummarized",
      new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
    );

    assert.equal(deleted, 0);
    assert.equal(fakeDb.getRemainingMessages().length, 60);
  });

  it("preserves at least 30 newest messages and all unsummarized messages while pruning old summarized ones", async () => {
    const now = new Date("2026-12-19T12:00:00.000Z");
    const dayMs = 24 * 60 * 60 * 1000;

    // 55 messages total:
    // m-001..m-015: 60..46 days old (summarized, older than 30d -> eligible for deletion)
    // m-016: 45 days old (coveredUntilMsgId anchor -> preserved)
    // m-017..m-025: 44..36 days old (older than 30d BUT unsummarized -> MUST be preserved!)
    // m-026..m-055: 29..0 days old (30 newest messages -> MUST be preserved!)
    const messages: FakeMessage[] = Array.from({ length: 55 }, (_, idx) => {
      const n = idx + 1;
      const daysAgo = n <= 25 ? 61 - n : 55 - n;
      return {
        id: `m-${String(n).padStart(3, "0")}`,
        roomId: "room-1",
        createdAt: new Date(now.getTime() - daysAgo * dayMs),
      };
    });

    const fakeDb = createFakeCleanupPrisma({
      messages,
      summaries: [
        {
          roomId: "room-1",
          coveredUntilMsgId: "m-016",
          updatedAt: new Date(now.getTime() - 45 * dayMs),
        },
      ],
    });
    const fakeRedis = createFakeRedis();
    const service = createCleanupService({
      prisma: fakeDb.prisma,
      redis: fakeRedis.redis,
      config: {
        roomMaxMessages: 35,
        messageRetentionDays: 30,
        guestRetentionDays: 14,
        tokenRetentionDays: 7,
        cleanupIntervalSec: 43200,
        cleanupSecret: "",
      },
      now: () => now,
    });

    const result = await service.runMaintenanceCleanup();
    const remainingIds = new Set(fakeDb.getRemainingMessages().map((m) => m.id));

    // Only m-001..m-015 (15 messages) should be deleted
    assert.equal(result.deleted_messages, 15);
    assert.equal(remainingIds.size, 40);
    assert.ok(remainingIds.size >= MIN_RECENT_MESSAGES_TO_KEEP);

    // Anchor m-016 and unsummarized m-017..m-025 must remain
    for (let n = 16; n <= 55; n += 1) {
      assert.ok(
        remainingIds.has(`m-${String(n).padStart(3, "0")}`),
        `Expected m-${String(n).padStart(3, "0")} to be preserved`,
      );
    }
    // Old summarized m-001..m-015 must be deleted
    for (let n = 1; n <= 15; n += 1) {
      assert.ok(
        !remainingIds.has(`m-${String(n).padStart(3, "0")}`),
        `Expected m-${String(n).padStart(3, "0")} to be deleted`,
      );
    }
  });
});

describe("CLEANUP_SECRET guard and Redis lock throttling", () => {
  it("enforces timing-safe secret check and returns 404 when disabled, 401 on wrong secret, 200 on valid secret", async () => {
    assert.equal(verifyCleanupSecret("my-secret", "my-secret"), true);
    assert.equal(verifyCleanupSecret("wrong", "my-secret"), false);
    assert.equal(verifyCleanupSecret("", "my-secret"), false);
    assert.equal(verifyCleanupSecret("my-secret", ""), false);

    const mountWithErrors = (secret: string, onRun: () => void) => {
      const app = new OpenAPIHono<AppEnv>();
      app.onError((err, c) => {
        if (err instanceof AppError) {
          return c.json(
            { error: { code: err.code, message: err.message, request_id: "test" } },
            err.status,
          );
        }
        return c.json(
          { error: { code: "INTERNAL_ERROR", message: "err", request_id: "test" } },
          500,
        );
      });
      app.route(
        "/",
        createMaintenanceRouter(undefined, {
          cleanupSecret: secret,
          runMaintenanceCleanup: async () => {
            onRun();
            return {
              deleted_sessions: 2,
              deleted_guest_users: 1,
              deleted_messages: 5,
              rooms_checked: 1,
              duration_ms: 4,
            };
          },
        }),
      );
      return app;
    };

    // 1. Disabled when secret is empty -> 404
    let runs = 0;
    const disabledApp = mountWithErrors("", () => {
      runs += 1;
    });
    const res404 = await disabledApp.request("/v1/internal/cleanup", {
      method: "POST",
      headers: { "X-Cleanup-Secret": "anything" },
    });
    assert.equal(res404.status, 404);
    assert.equal(runs, 0);

    // 2. Enabled with secret -> 401 when missing/wrong, 200 when matching
    const enabledApp = mountWithErrors("super-secret-token-123", () => {
      runs += 1;
    });
    const res401 = await enabledApp.request("/v1/internal/cleanup", {
      method: "POST",
      headers: { "X-Cleanup-Secret": "wrong-secret" },
    });
    assert.equal(res401.status, 401);
    assert.equal(runs, 0);

    const res200 = await enabledApp.request("/v1/internal/cleanup", {
      method: "POST",
      headers: { "X-Cleanup-Secret": "super-secret-token-123" },
    });
    assert.equal(res200.status, 200);
    assert.equal(runs, 1);
    const body = (await res200.json()) as {
      data: { deleted_sessions: number; deleted_guest_users: number; deleted_messages: number };
    };
    assert.equal(body.data.deleted_sessions, 2);
    assert.equal(body.data.deleted_guest_users, 1);
    assert.equal(body.data.deleted_messages, 5);
  });

  it("throttles maybeRunMaintenanceAsync using Redis NX EX lock", async () => {
    const fakeDb = createFakeCleanupPrisma({ messages: [], summaries: [] });
    const fakeRedis = createFakeRedis();
    const service = createCleanupService({
      prisma: fakeDb.prisma,
      redis: fakeRedis.redis,
      config: {
        roomMaxMessages: 200,
        messageRetentionDays: 30,
        guestRetentionDays: 14,
        tokenRetentionDays: 7,
        cleanupIntervalSec: 43200,
        cleanupSecret: "",
      },
      now: () => new Date("2026-12-19T12:00:00.000Z"),
    });

    const first = await service.maybeRunMaintenanceAsync();
    const second = await service.maybeRunMaintenanceAsync();

    assert.equal(first, true);
    assert.equal(second, false);
    assert.equal(fakeRedis.store.get(CLEANUP_LOCK_KEY), "1");
    assert.equal(fakeRedis.ttls.get(CLEANUP_LOCK_KEY), 43200);
  });
});
