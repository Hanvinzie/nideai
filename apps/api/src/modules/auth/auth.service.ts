import {
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import type { AccountType, PrismaClient, User } from "@prisma/client";
import type { Redis } from "ioredis";
import { z } from "zod";
import type {
  AuthTokensResponse,
  ClaimGuestRequest,
  GuestAuthRequest,
  LoginRequest,
  RegisterRequest,
  UserPublic,
  WsTicketResponse,
} from "@app/shared-contracts";
import { AppError } from "../../app.js";
import { env } from "../../config/env.js";
import {
  signAccessToken as defaultSignAccessToken,
  type AccessTokenInput,
  type SignedAccessToken,
  type TokenAccountType,
} from "../../lib/jwt.js";
import {
  hashPassword as defaultHashPassword,
  verifyPassword as defaultVerifyPassword,
} from "../../lib/password.js";
import { prisma as defaultPrisma } from "../../lib/prisma.js";
import { redis as defaultRedis } from "../../lib/redis.js";

const DEFAULT_ROOM_TITLE = "Grup Tongkrongan";
const DEFAULT_GUEST_NAME = "Teman";
const INVALID_CREDENTIALS_MESSAGE = "Invalid email or password";
const OAUTH_STATE_TTL_SEC = 300;
const OAUTH_EXCHANGE_TTL_SEC = 60;
const WS_TICKET_TTL_SEC = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const OAuthStatePayloadSchema = z.object({
  codeVerifier: z.string().min(1),
  guestUserId: z.string().uuid().optional(),
});

const OAuthExchangePayloadSchema = z.object({
  userId: z.string().uuid(),
  familyId: z.string().uuid(),
});

const GoogleTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  id_token: z.string().optional(),
  token_type: z.string().optional(),
});

const GoogleUserInfoSchema = z.object({
  sub: z.string().min(1),
  email: z.string().email(),
  email_verified: z.boolean().optional().default(false),
  name: z.string().min(1).optional(),
  picture: z.string().url().optional(),
});

export type SessionMeta = {
  userAgent?: string | null;
  ipAddress?: string | null;
};

export type AuthTokensResult = {
  payload: AuthTokensResponse;
  refreshToken: string;
  refreshMaxAgeSec: number;
};

export type AuthServiceConfig = {
  allowGuestUpgrade: boolean;
  refreshTtlGuestDays: number;
  refreshTtlRegisteredDays: number;
  googleClientId?: string;
  googleClientSecret?: string;
  googleRedirectUri?: string;
  frontendAuthCallbackUrl?: string;
};

export type AuthServicePrisma = Pick<
  PrismaClient,
  "user" | "oAuthAccount" | "refreshSession" | "room" | "$transaction"
>;

export type AuthServiceRedis = Pick<
  Redis,
  "set" | "getdel" | "status" | "connect"
>;

export type AuthServiceDeps = {
  prisma: AuthServicePrisma;
  redis: AuthServiceRedis;
  config: AuthServiceConfig;
  signAccessToken: (input: AccessTokenInput) => Promise<SignedAccessToken>;
  hashPassword: (plain: string) => Promise<string>;
  verifyPassword: (hash: string, plain: string) => Promise<boolean>;
  fetchFn: typeof fetch;
};

let dummyPasswordHashPromise: Promise<string> | null = null;

function getDummyPasswordHash(
  hashFn: (plain: string) => Promise<string>,
): Promise<string> {
  if (!dummyPasswordHashPromise) {
    dummyPasswordHashPromise = hashFn("dummy-timing-equalizer-password-value");
  }
  return dummyPasswordHashPromise;
}

export function hashOpaqueToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

function generateOpaqueToken(bytes = 48): string {
  return randomBytes(bytes).toString("base64url");
}

function createPkceCodeChallenge(codeVerifier: string): string {
  return createHash("sha256").update(codeVerifier).digest("base64url");
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

function toPublicAccountType(accountType: AccountType): "guest" | "registered" {
  return accountType === "guest" ? "guest" : "registered";
}

function toTokenAccountType(accountType: AccountType): TokenAccountType {
  return accountType;
}

export function toUserPublic(user: User): UserPublic {
  return {
    id: user.id,
    account_type: toPublicAccountType(user.accountType),
    email: user.email,
    display_name: user.displayName.slice(0, 60),
    avatar_url: user.avatarUrl ?? null,
    created_at: user.createdAt.toISOString(),
  };
}

function resolveRefreshTtlDays(
  accountType: AccountType,
  config: AuthServiceConfig,
): number {
  return accountType === "guest"
    ? config.refreshTtlGuestDays
    : config.refreshTtlRegisteredDays;
}

async function ensureRedisConnected(client: AuthServiceRedis): Promise<void> {
  if (client.status === "wait") {
    await client.connect();
  }
}

export function createAuthService(deps: AuthServiceDeps) {
  const { prisma, redis, config } = deps;

  async function issueTokens(
    user: User,
    sessionId: string,
    refreshToken: string,
    refreshTtlDays: number,
    defaultRoomId?: string,
  ): Promise<AuthTokensResult> {
    const signed = await deps.signAccessToken({
      userId: user.id,
      accountType: toTokenAccountType(user.accountType),
      sessionId,
    });

    const refreshMaxAgeSec = refreshTtlDays * 86400;
    const payload: AuthTokensResponse = {
      user: toUserPublic(user),
      access_token: signed.token,
      expires_in: signed.expiresIn,
      refresh_token: refreshToken,
      refresh_expires_in: refreshMaxAgeSec,
      ...(defaultRoomId ? { default_room_id: defaultRoomId } : {}),
    };

    return {
      payload,
      refreshToken,
      refreshMaxAgeSec,
    };
  }

  async function findDefaultRoomId(userId: string): Promise<string | undefined> {
    const room = await prisma.room.findFirst({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    return room?.id;
  }

  async function revokeFamily(familyId: string): Promise<void> {
    await prisma.refreshSession.updateMany({
      where: {
        familyId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  }

  function assertGoogleOAuthConfig(): {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    frontendCallbackUrl: string;
  } {
    if (
      !config.googleClientId ||
      !config.googleClientSecret ||
      !config.googleRedirectUri ||
      !config.frontendAuthCallbackUrl
    ) {
      throw new AppError(
        503,
        "SERVICE_UNAVAILABLE",
        "Google OAuth is not configured",
      );
    }
    return {
      clientId: config.googleClientId,
      clientSecret: config.googleClientSecret,
      redirectUri: config.googleRedirectUri,
      frontendCallbackUrl: config.frontendAuthCallbackUrl,
    };
  }

  async function createGuest(
    input: GuestAuthRequest,
    meta: SessionMeta,
  ): Promise<AuthTokensResult> {
    const displayName = (input.display_name?.trim() || DEFAULT_GUEST_NAME).slice(
      0,
      60,
    );
    const refreshToken = generateOpaqueToken(48);
    const tokenHash = hashOpaqueToken(refreshToken);
    const familyId = randomUUID();
    const ttlDays = resolveRefreshTtlDays("guest", config);
    const expiresAt = new Date(Date.now() + ttlDays * MS_PER_DAY);

    const { user, room, session } = await prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          accountType: "guest",
          displayName,
        },
      });
      const createdRoom = await tx.room.create({
        data: {
          userId: createdUser.id,
          title: DEFAULT_ROOM_TITLE,
        },
      });
      const createdSession = await tx.refreshSession.create({
        data: {
          userId: createdUser.id,
          familyId,
          tokenHash,
          userAgent: meta.userAgent ?? null,
          ipAddress: meta.ipAddress ?? null,
          expiresAt,
        },
      });
      return { user: createdUser, room: createdRoom, session: createdSession };
    });

    return issueTokens(user, session.id, refreshToken, ttlDays, room.id);
  }

  async function register(
    input: RegisterRequest,
    meta: SessionMeta,
  ): Promise<AuthTokensResult> {
    const email = normalizeEmail(input.email);
    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      throw new AppError(
        409,
        "EMAIL_ALREADY_EXISTS",
        "Email is already registered",
      );
    }

    const passwordHash = await deps.hashPassword(input.password);
    const refreshToken = generateOpaqueToken(48);
    const tokenHash = hashOpaqueToken(refreshToken);
    const familyId = randomUUID();
    const ttlDays = resolveRefreshTtlDays("registered", config);
    const expiresAt = new Date(Date.now() + ttlDays * MS_PER_DAY);

    try {
      const { user, room, session } = await prisma.$transaction(async (tx) => {
        const createdUser = await tx.user.create({
          data: {
            email,
            passwordHash,
            displayName: input.display_name.trim().slice(0, 60),
            accountType: "registered",
          },
        });
        const createdRoom = await tx.room.create({
          data: {
            userId: createdUser.id,
            title: DEFAULT_ROOM_TITLE,
          },
        });
        const createdSession = await tx.refreshSession.create({
          data: {
            userId: createdUser.id,
            familyId,
            tokenHash,
            userAgent: meta.userAgent ?? null,
            ipAddress: meta.ipAddress ?? null,
            expiresAt,
          },
        });
        return {
          user: createdUser,
          room: createdRoom,
          session: createdSession,
        };
      });

      return issueTokens(user, session.id, refreshToken, ttlDays, room.id);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new AppError(
          409,
          "EMAIL_ALREADY_EXISTS",
          "Email is already registered",
        );
      }
      throw err;
    }
  }

  async function login(
    input: LoginRequest,
    meta: SessionMeta,
  ): Promise<AuthTokensResult> {
    const email = normalizeEmail(input.email);
    const user = await prisma.user.findUnique({ where: { email } });

    if (!user || !user.passwordHash || !user.isActive) {
      const dummyHash = await getDummyPasswordHash(deps.hashPassword);
      await deps.verifyPassword(dummyHash, input.password);
      throw new AppError(
        401,
        "INVALID_CREDENTIALS",
        INVALID_CREDENTIALS_MESSAGE,
      );
    }

    const valid = await deps.verifyPassword(user.passwordHash, input.password);
    if (!valid) {
      throw new AppError(
        401,
        "INVALID_CREDENTIALS",
        INVALID_CREDENTIALS_MESSAGE,
      );
    }

    const refreshToken = generateOpaqueToken(48);
    const tokenHash = hashOpaqueToken(refreshToken);
    const familyId = randomUUID();
    const ttlDays = resolveRefreshTtlDays(user.accountType, config);
    const expiresAt = new Date(Date.now() + ttlDays * MS_PER_DAY);

    const [session, defaultRoomId] = await Promise.all([
      prisma.refreshSession.create({
        data: {
          userId: user.id,
          familyId,
          tokenHash,
          userAgent: meta.userAgent ?? null,
          ipAddress: meta.ipAddress ?? null,
          expiresAt,
        },
      }),
      findDefaultRoomId(user.id),
    ]);

    return issueTokens(user, session.id, refreshToken, ttlDays, defaultRoomId);
  }

  async function startGoogleOAuth(guestUserId?: string): Promise<string> {
    const oauth = assertGoogleOAuthConfig();
    const state = generateOpaqueToken(32);
    const codeVerifier = generateOpaqueToken(48);
    const codeChallenge = createPkceCodeChallenge(codeVerifier);

    await ensureRedisConnected(redis);
    const statePayload = guestUserId
      ? { codeVerifier, guestUserId }
      : { codeVerifier };
    await redis.set(
      `oauth:state:${state}`,
      JSON.stringify(statePayload),
      "EX",
      OAUTH_STATE_TTL_SEC,
    );

    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.searchParams.set("client_id", oauth.clientId);
    authUrl.searchParams.set("redirect_uri", oauth.redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", "openid email profile");
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("code_challenge", codeChallenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
    authUrl.searchParams.set("access_type", "offline");
    authUrl.searchParams.set("prompt", "select_account");

    return authUrl.toString();
  }

  async function handleGoogleOAuthCallback(
    code: string,
    state: string,
  ): Promise<string> {
    const oauth = assertGoogleOAuthConfig();

    await ensureRedisConnected(redis);
    const rawState = await redis.getdel(`oauth:state:${state}`);
    if (!rawState) {
      throw new AppError(400, "BAD_REQUEST", "Invalid or expired OAuth state");
    }

    const parsedState = OAuthStatePayloadSchema.safeParse(JSON.parse(rawState));
    if (!parsedState.success) {
      throw new AppError(400, "BAD_REQUEST", "Invalid OAuth state payload");
    }

    const tokenRes = await deps.fetchFn("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: oauth.clientId,
        client_secret: oauth.clientSecret,
        redirect_uri: oauth.redirectUri,
        grant_type: "authorization_code",
        code_verifier: parsedState.data.codeVerifier,
      }).toString(),
    });

    if (!tokenRes.ok) {
      throw new AppError(
        401,
        "UNAUTHORIZED",
        "Failed to exchange Google authorization code",
      );
    }

    const tokenJson = GoogleTokenResponseSchema.safeParse(await tokenRes.json());
    if (!tokenJson.success) {
      throw new AppError(
        503,
        "SERVICE_UNAVAILABLE",
        "Invalid response from Google token endpoint",
      );
    }

    const profileRes = await deps.fetchFn(
      "https://openidconnect.googleapis.com/v1/userinfo",
      {
        headers: {
          Authorization: `Bearer ${tokenJson.data.access_token}`,
        },
      },
    );

    if (!profileRes.ok) {
      throw new AppError(
        401,
        "UNAUTHORIZED",
        "Failed to fetch Google user profile",
      );
    }

    const profileParsed = GoogleUserInfoSchema.safeParse(
      await profileRes.json(),
    );
    if (!profileParsed.success) {
      throw new AppError(
        400,
        "BAD_REQUEST",
        "Google account profile is missing required fields",
      );
    }

    const profile = profileParsed.data;
    const normalizedEmail = normalizeEmail(profile.email);
    const displayName = (profile.name?.trim() || normalizedEmail.split("@")[0] || "User").slice(
      0,
      60,
    );

    const user = await prisma.$transaction(async (tx) => {
      const existingOAuth = await tx.oAuthAccount.findUnique({
        where: {
          provider_providerUserId: {
            provider: "google",
            providerUserId: profile.sub,
          },
        },
        include: { user: true },
      });

      if (existingOAuth) {
        return existingOAuth.user;
      }

      if (parsedState.data.guestUserId) {
        const guestUser = await tx.user.findUnique({
          where: { id: parsedState.data.guestUserId },
        });
        if (guestUser && guestUser.accountType === "guest") {
          const emailTaken = await tx.user.findUnique({
            where: { email: normalizedEmail },
            select: { id: true },
          });
          if (!emailTaken) {
            const upgraded = await tx.user.update({
              where: { id: guestUser.id },
              data: {
                email: normalizedEmail,
                emailVerified: profile.email_verified,
                accountType: "registered",
                displayName: guestUser.displayName || displayName,
                avatarUrl: guestUser.avatarUrl ?? profile.picture ?? null,
              },
            });
            await tx.oAuthAccount.create({
              data: {
                userId: upgraded.id,
                provider: "google",
                providerUserId: profile.sub,
              },
            });
            return upgraded;
          }
        }
      }

      const existingByEmail = await tx.user.findUnique({
        where: { email: normalizedEmail },
      });

      if (existingByEmail) {
        await tx.oAuthAccount.create({
          data: {
            userId: existingByEmail.id,
            provider: "google",
            providerUserId: profile.sub,
          },
        });
        if (profile.email_verified && !existingByEmail.emailVerified) {
          return tx.user.update({
            where: { id: existingByEmail.id },
            data: {
              emailVerified: true,
              avatarUrl: existingByEmail.avatarUrl ?? profile.picture ?? null,
            },
          });
        }
        return existingByEmail;
      }

      const createdUser = await tx.user.create({
        data: {
          email: normalizedEmail,
          emailVerified: profile.email_verified,
          displayName,
          avatarUrl: profile.picture ?? null,
          accountType: "registered",
        },
      });
      await tx.room.create({
        data: {
          userId: createdUser.id,
          title: DEFAULT_ROOM_TITLE,
        },
      });
      await tx.oAuthAccount.create({
        data: {
          userId: createdUser.id,
          provider: "google",
          providerUserId: profile.sub,
        },
      });
      return createdUser;
    });

    if (!user.isActive) {
      throw new AppError(403, "FORBIDDEN", "Account is inactive");
    }

    const exchangeCode = generateOpaqueToken(32);
    const familyId = randomUUID();
    await redis.set(
      `oauth:exchange:${exchangeCode}`,
      JSON.stringify({ userId: user.id, familyId }),
      "EX",
      OAUTH_EXCHANGE_TTL_SEC,
    );

    const callbackUrl = new URL(oauth.frontendCallbackUrl);
    callbackUrl.searchParams.set("code", exchangeCode);
    return callbackUrl.toString();
  }

  async function exchangeOAuthCode(
    code: string,
    meta: SessionMeta,
  ): Promise<AuthTokensResult> {
    await ensureRedisConnected(redis);
    const raw = await redis.getdel(`oauth:exchange:${code}`);
    if (!raw) {
      throw new AppError(
        401,
        "TOKEN_EXPIRED",
        "Invalid or expired exchange code",
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      throw new AppError(
        401,
        "TOKEN_EXPIRED",
        "Invalid or expired exchange code",
      );
    }

    const parsed = OAuthExchangePayloadSchema.safeParse(parsedJson);
    if (!parsed.success) {
      throw new AppError(
        401,
        "TOKEN_EXPIRED",
        "Invalid or expired exchange code",
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: parsed.data.userId },
    });
    if (!user || !user.isActive) {
      throw new AppError(401, "UNAUTHORIZED", "User not found or inactive");
    }

    const refreshToken = generateOpaqueToken(48);
    const tokenHash = hashOpaqueToken(refreshToken);
    const ttlDays = resolveRefreshTtlDays(user.accountType, config);
    const expiresAt = new Date(Date.now() + ttlDays * MS_PER_DAY);

    const [session, defaultRoomId] = await Promise.all([
      prisma.refreshSession.create({
        data: {
          userId: user.id,
          familyId: parsed.data.familyId,
          tokenHash,
          userAgent: meta.userAgent ?? null,
          ipAddress: meta.ipAddress ?? null,
          expiresAt,
        },
      }),
      findDefaultRoomId(user.id),
    ]);

    return issueTokens(user, session.id, refreshToken, ttlDays, defaultRoomId);
  }

  async function refreshSession(
    rawRefreshToken: string,
    meta: SessionMeta,
  ): Promise<AuthTokensResult> {
    const tokenHash = hashOpaqueToken(rawRefreshToken);
    const existing = await prisma.refreshSession.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!existing) {
      throw new AppError(401, "UNAUTHORIZED", "Invalid refresh token");
    }

    // Reuse detection: token already revoked => compromise suspected, revoke entire family
    if (existing.revokedAt !== null) {
      await revokeFamily(existing.familyId);
      throw new AppError(
        401,
        "TOKEN_REUSE_DETECTED",
        "Refresh token reuse detected. Please sign in again.",
      );
    }

    const now = new Date();
    if (existing.expiresAt.getTime() <= now.getTime() || !existing.user.isActive) {
      await prisma.refreshSession.updateMany({
        where: { id: existing.id, revokedAt: null },
        data: { revokedAt: now },
      });
      throw new AppError(401, "TOKEN_EXPIRED", "Refresh token expired");
    }

    const nextRefreshToken = generateOpaqueToken(48);
    const nextTokenHash = hashOpaqueToken(nextRefreshToken);
    const ttlDays = resolveRefreshTtlDays(existing.user.accountType, config);
    const nextExpiresAt = new Date(now.getTime() + ttlDays * MS_PER_DAY);

    const rotationResult = await prisma.$transaction(async (tx) => {
      const revoked = await tx.refreshSession.updateMany({
        where: {
          id: existing.id,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
        },
      });

      if (revoked.count === 0) {
        return null;
      }

      return tx.refreshSession.create({
        data: {
          userId: existing.userId,
          familyId: existing.familyId,
          tokenHash: nextTokenHash,
          userAgent: meta.userAgent ?? existing.userAgent ?? null,
          ipAddress: meta.ipAddress ?? existing.ipAddress ?? null,
          expiresAt: nextExpiresAt,
        },
      });
    });

    if (!rotationResult) {
      await revokeFamily(existing.familyId);
      throw new AppError(
        401,
        "TOKEN_REUSE_DETECTED",
        "Refresh token reuse detected. Please sign in again.",
      );
    }

    const defaultRoomId = await findDefaultRoomId(existing.userId);
    return issueTokens(
      existing.user,
      rotationResult.id,
      nextRefreshToken,
      ttlDays,
      defaultRoomId,
    );
  }

  async function logout(input: {
    userId: string;
    sessionId: string | null;
    rawRefreshToken?: string | null;
    allDevices?: boolean;
  }): Promise<void> {
    const now = new Date();

    if (input.allDevices) {
      await prisma.refreshSession.updateMany({
        where: {
          userId: input.userId,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
        },
      });
      return;
    }

    if (input.sessionId) {
      await prisma.refreshSession.updateMany({
        where: {
          id: input.sessionId,
          userId: input.userId,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
        },
      });
    }

    if (input.rawRefreshToken) {
      const tokenHash = hashOpaqueToken(input.rawRefreshToken);
      await prisma.refreshSession.updateMany({
        where: {
          tokenHash,
          userId: input.userId,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
        },
      });
    }
  }

  async function claimGuest(
    userId: string,
    input: ClaimGuestRequest,
    meta: SessionMeta,
  ): Promise<AuthTokensResult> {
    if (!config.allowGuestUpgrade) {
      throw new AppError(403, "FORBIDDEN", "Guest upgrade is disabled");
    }

    const email = normalizeEmail(input.email);
    const currentUser = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!currentUser || !currentUser.isActive) {
      throw new AppError(404, "NOT_FOUND", "User not found");
    }
    if (currentUser.accountType !== "guest") {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Only guest accounts can be claimed",
      );
    }

    const existingEmail = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existingEmail && existingEmail.id !== userId) {
      throw new AppError(
        409,
        "EMAIL_ALREADY_EXISTS",
        "Email is already registered",
      );
    }

    const passwordHash = await deps.hashPassword(input.password);
    const refreshToken = generateOpaqueToken(48);
    const tokenHash = hashOpaqueToken(refreshToken);
    const familyId = randomUUID();
    const ttlDays = resolveRefreshTtlDays("registered", config);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlDays * MS_PER_DAY);

    try {
      const { user, session, defaultRoomId } = await prisma.$transaction(
        async (tx) => {
          const updated = await tx.user.updateMany({
            where: {
              id: userId,
              accountType: "guest",
            },
            data: {
              email,
              passwordHash,
              accountType: "registered",
              ...(input.display_name?.trim()
                ? { displayName: input.display_name.trim().slice(0, 60) }
                : {}),
            },
          });

          if (updated.count === 0) {
            throw new AppError(
              403,
              "FORBIDDEN",
              "Only guest accounts can be claimed",
            );
          }

          await tx.refreshSession.updateMany({
            where: {
              userId,
              revokedAt: null,
            },
            data: {
              revokedAt: now,
            },
          });

          const upgradedUser = await tx.user.findUniqueOrThrow({
            where: { id: userId },
          });

          const createdSession = await tx.refreshSession.create({
            data: {
              userId,
              familyId,
              tokenHash,
              userAgent: meta.userAgent ?? null,
              ipAddress: meta.ipAddress ?? null,
              expiresAt,
            },
          });

          const room = await tx.room.findFirst({
            where: { userId },
            orderBy: { createdAt: "asc" },
            select: { id: true },
          });

          return {
            user: upgradedUser,
            session: createdSession,
            defaultRoomId: room?.id,
          };
        },
      );

      return issueTokens(
        user,
        session.id,
        refreshToken,
        ttlDays,
        defaultRoomId,
      );
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new AppError(
          409,
          "EMAIL_ALREADY_EXISTS",
          "Email is already registered",
        );
      }
      throw err;
    }
  }

  async function issueWsTicket(userId: string): Promise<WsTicketResponse> {
    const ticket = generateOpaqueToken(32);
    await ensureRedisConnected(redis);
    await redis.set(
      `ws:ticket:${ticket}`,
      userId,
      "EX",
      WS_TICKET_TTL_SEC,
    );
    return {
      ticket,
      expires_in: WS_TICKET_TTL_SEC,
    };
  }

  async function getMe(userId: string): Promise<UserPublic> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user || !user.isActive) {
      throw new AppError(404, "NOT_FOUND", "User not found");
    }
    return toUserPublic(user);
  }

  return {
    createGuest,
    register,
    login,
    startGoogleOAuth,
    handleGoogleOAuthCallback,
    exchangeOAuthCode,
    refreshSession,
    logout,
    claimGuest,
    issueWsTicket,
    getMe,
  };
}

export const authService = createAuthService({
  prisma: defaultPrisma,
  redis: defaultRedis,
  config: {
    allowGuestUpgrade: env.ALLOW_GUEST_UPGRADE,
    refreshTtlGuestDays: env.REFRESH_TTL_GUEST_DAYS,
    refreshTtlRegisteredDays: env.REFRESH_TTL_REGISTERED_DAYS,
    googleClientId: env.GOOGLE_CLIENT_ID,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET,
    googleRedirectUri: env.GOOGLE_REDIRECT_URI,
    frontendAuthCallbackUrl: env.FRONTEND_AUTH_CALLBACK_URL,
  },
  signAccessToken: defaultSignAccessToken,
  hashPassword: defaultHashPassword,
  verifyPassword: defaultVerifyPassword,
  fetchFn: fetch,
});
