import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import type { RefreshSession, Room, User } from "@prisma/client";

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
const { createAuthMiddlewares, getAuth, getOptionalAuth } = await import(
  "../../middleware/auth.js"
);
const { createAuthService } = await import("./auth.service.js");
const { signAccessToken, verifyAccessToken } = await import("../../lib/jwt.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiRoot = path.resolve(__dirname, "../../..");

describe("Fail-Fast Boot Guard", () => {
  it("exits with code 1 when APP_ENV=production and AUTH_MODE=dev_bypass", () => {
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", "src/index.ts"],
      {
        cwd: apiRoot,
        env: {
          ...process.env,
          APP_ENV: "production",
          AUTH_MODE: "dev_bypass",
        },
        encoding: "utf8",
        timeout: 10000,
      },
    );

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /FATAL: AUTH_MODE=dev_bypass is strictly forbidden/,
    );
  });
});

describe("Auth Middleware (3 modes)", () => {
  const devUserId = "00000000-0000-4000-8000-000000000001";
  const guestUserId = randomUUID();
  const regUserId = randomUUID();
  const sessionId = randomUUID();

  function buildTestApp(authMode: "dev_bypass" | "guest" | "jwt") {
    const { requireAuth, optionalAuth } = createAuthMiddlewares({
      authMode,
      devDefaultUserId: devUserId,
      verifyToken: verifyAccessToken,
    });

    const app = new Hono();
    app.onError((err, c) => {
      if (err instanceof AppError) {
        return c.json({ error: { code: err.code } }, err.status);
      }
      return c.json({ error: { code: "INTERNAL_ERROR" } }, 500);
    });

    app.get("/req", requireAuth, (c) => c.json({ auth: getAuth(c) }));
    app.get("/opt", optionalAuth, (c) => c.json({ auth: getOptionalAuth(c) }));
    return app;
  }

  it("dev_bypass: resolves DEV_DEFAULT_USER_ID when no header is sent", async () => {
    const app = buildTestApp("dev_bypass");
    const reqRes = await app.request("/req");
    assert.equal(reqRes.status, 200);
    const reqBody = (await reqRes.json()) as {
      auth: { userId: string; accountType: string; sessionId: string | null };
    };
    assert.deepEqual(reqBody.auth, {
      userId: devUserId,
      accountType: "dev",
      sessionId: null,
    });

    const optRes = await app.request("/opt");
    assert.equal(optRes.status, 200);
    const optBody = (await optRes.json()) as { auth: { userId: string } };
    assert.equal(optBody.auth.userId, devUserId);
  });

  it("guest: accepts guest & registered tokens, rejects missing token & query-string JWT", async () => {
    const app = buildTestApp("guest");
    const guestJwt = await signAccessToken({
      userId: guestUserId,
      accountType: "guest",
      sessionId,
    });
    const regJwt = await signAccessToken({
      userId: regUserId,
      accountType: "registered",
      sessionId,
    });

    // Missing token
    assert.equal((await app.request("/req")).status, 401);
    const optNoToken = (await (await app.request("/opt")).json()) as {
      auth: unknown;
    };
    assert.equal(optNoToken.auth, null);

    // Query string JWT must NEVER be accepted
    assert.equal(
      (await app.request(`/req?token=${guestJwt.token}`)).status,
      401,
    );

    // Valid guest token
    const gRes = await app.request("/req", {
      headers: { Authorization: `Bearer ${guestJwt.token}` },
    });
    assert.equal(gRes.status, 200);
    const gBody = (await gRes.json()) as {
      auth: { userId: string; accountType: string; sessionId: string | null };
    };
    assert.deepEqual(gBody.auth, {
      userId: guestUserId,
      accountType: "guest",
      sessionId,
    });

    // Valid registered token
    const rRes = await app.request("/req", {
      headers: { Authorization: `Bearer ${regJwt.token}` },
    });
    assert.equal(rRes.status, 200);
  });

  it("jwt: accepts only registered tokens, rejects guest tokens with 403", async () => {
    const app = buildTestApp("jwt");
    const guestJwt = await signAccessToken({
      userId: guestUserId,
      accountType: "guest",
      sessionId,
    });
    const regJwt = await signAccessToken({
      userId: regUserId,
      accountType: "registered",
      sessionId,
    });

    assert.equal((await app.request("/req")).status, 401);

    const gReq = await app.request("/req", {
      headers: { Authorization: `Bearer ${guestJwt.token}` },
    });
    assert.equal(gReq.status, 403);

    const gOpt = (await (
      await app.request("/opt", {
        headers: { Authorization: `Bearer ${guestJwt.token}` },
      })
    ).json()) as { auth: unknown };
    assert.equal(gOpt.auth, null);

    const rReq = await app.request("/req", {
      headers: { Authorization: `Bearer ${regJwt.token}` },
    });
    assert.equal(rReq.status, 200);
    const rBody = (await rReq.json()) as {
      auth: { userId: string; accountType: string; sessionId: string | null };
    };
    assert.deepEqual(rBody.auth, {
      userId: regUserId,
      accountType: "registered",
      sessionId,
    });
  });
});

describe("Refresh Token Reuse Detection", () => {
  function createInMemoryService() {
    const users = new Map<string, User>();
    const rooms = new Map<string, Room>();
    const sessions = new Map<string, RefreshSession>();
    const redisStore = new Map<string, string>();

    const tx = {
      user: {
        create: async ({ data }: { data: Partial<User> }) => {
          const now = new Date();
          const user: User = {
            id: randomUUID(),
            email: data.email ?? null,
            emailVerified: data.emailVerified ?? false,
            passwordHash: data.passwordHash ?? null,
            displayName: data.displayName ?? "Teman",
            avatarUrl: data.avatarUrl ?? null,
            accountType: data.accountType ?? "guest",
            isActive: true,
            createdAt: now,
            updatedAt: now,
          };
          users.set(user.id, user);
          return user;
        },
      },
      room: {
        create: async ({ data }: { data: { userId: string; title: string } }) => {
          const now = new Date();
          const room: Room = {
            id: randomUUID(),
            userId: data.userId,
            title: data.title,
            lastMessageAt: now,
            createdAt: now,
            updatedAt: now,
          };
          rooms.set(room.id, room);
          return room;
        },
        findFirst: async ({ where }: { where: { userId: string } }) => {
          return [...rooms.values()].find((r) => r.userId === where.userId) ?? null;
        },
      },
      refreshSession: {
        create: async ({
          data,
        }: {
          data: {
            userId: string;
            familyId: string;
            tokenHash: string;
            userAgent?: string | null;
            ipAddress?: string | null;
            expiresAt: Date;
          };
        }) => {
          const session: RefreshSession = {
            id: randomUUID(),
            userId: data.userId,
            familyId: data.familyId,
            tokenHash: data.tokenHash,
            userAgent: data.userAgent ?? null,
            ipAddress: data.ipAddress ?? null,
            expiresAt: data.expiresAt,
            revokedAt: null,
            createdAt: new Date(),
          };
          sessions.set(session.id, session);
          return session;
        },
        findUnique: async ({
          where,
          include,
        }: {
          where: { tokenHash: string };
          include?: { user?: boolean };
        }) => {
          const found =
            [...sessions.values()].find(
              (s) => s.tokenHash === where.tokenHash,
            ) ?? null;
          if (!found) return null;
          if (include?.user) {
            return { ...found, user: users.get(found.userId)! };
          }
          return found;
        },
        updateMany: async ({
          where,
          data,
        }: {
          where: { id?: string; familyId?: string; revokedAt?: null };
          data: { revokedAt: Date };
        }) => {
          let count = 0;
          for (const session of sessions.values()) {
            const matchId = !where.id || session.id === where.id;
            const matchFamily =
              !where.familyId || session.familyId === where.familyId;
            const matchRevoked =
              where.revokedAt === undefined || session.revokedAt === null;
            if (matchId && matchFamily && matchRevoked) {
              session.revokedAt = data.revokedAt;
              count += 1;
            }
          }
          return { count };
        },
      },
    };

    const fakePrisma = {
      user: tx.user,
      oAuthAccount: {},
      refreshSession: tx.refreshSession,
      room: tx.room,
      $transaction: async <T>(fn: (client: typeof tx) => Promise<T>) => fn(tx),
    };

    const fakeRedis = {
      status: "ready",
      connect: async () => undefined,
      set: async (key: string, val: string) => {
        redisStore.set(key, val);
        return "OK";
      },
      getdel: async (key: string) => {
        const val = redisStore.get(key) ?? null;
        redisStore.delete(key);
        return val;
      },
    };

    const service = createAuthService({
      prisma: fakePrisma as never,
      redis: fakeRedis as never,
      config: {
        allowGuestUpgrade: true,
        refreshTtlGuestDays: 14,
        refreshTtlRegisteredDays: 30,
      },
      signAccessToken,
      hashPassword: async (p) => `hashed:${p}`,
      verifyPassword: async (h, p) => h === `hashed:${p}`,
      fetchFn: fetch,
    });

    return { service, sessions };
  }

  it("rotates token and revokes entire familyId on refresh token reuse", async () => {
    const { service, sessions } = createInMemoryService();

    // 1. Issue initial guest session (T1)
    const initial = await service.createGuest({ display_name: "Budi" }, {});
    const token1 = initial.refreshToken;

    // 2. Rotate T1 -> T2 (same familyId)
    const rotated = await service.refreshSession(token1, {});
    const token2 = rotated.refreshToken;
    assert.notEqual(token1, token2);

    // 3. Reuse already-revoked T1 -> must throw TOKEN_REUSE_DETECTED and revoke entire family
    await assert.rejects(
      () => service.refreshSession(token1, {}),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.status, 401);
        assert.equal(err.code, "TOKEN_REUSE_DETECTED");
        return true;
      },
    );

    // All sessions in the family must now be revoked
    assert.equal(sessions.size, 2);
    for (const session of sessions.values()) {
      assert.notEqual(session.revokedAt, null);
    }

    // 4. Subsequent refresh with T2 must also fail
    await assert.rejects(
      () => service.refreshSession(token2, {}),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.status, 401);
        assert.equal(err.code, "TOKEN_REUSE_DETECTED");
        return true;
      },
    );
  });
});
