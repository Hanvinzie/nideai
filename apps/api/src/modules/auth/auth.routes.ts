import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import {
  ApiErrorResponseSchema,
  AuthTokensResponseSchema,
  ClaimGuestRequestSchema,
  GuestAuthRequestSchema,
  LoginRequestSchema,
  LogoutQuerySchema,
  OAuthExchangeRequestSchema,
  RefreshTokenRequestSchema,
  RegisterRequestSchema,
  UserPublicSchema,
  WsTicketResponseSchema,
  createApiSuccessSchema,
} from "@app/shared-contracts";
import { AppError, type AppEnv } from "../../app.js";
import { env } from "../../config/env.js";
import { getAuth, getOptionalAuth, optionalAuth, requireAuth } from "../../middleware/auth.js";
import { getClientIp, rateLimit } from "../../middleware/rate-limit.js";
import { authService, type SessionMeta } from "./auth.service.js";

const REFRESH_COOKIE_NAME = "nideai_refresh_token";

function getCookieBaseOptions() {
  if (env.COOKIE_DOMAIN) {
    return {
      httpOnly: true,
      path: "/v1/auth",
      domain: env.COOKIE_DOMAIN,
      sameSite: "Lax" as const,
      secure: env.APP_ENV !== "development",
    };
  }
  if (env.APP_ENV !== "development") {
    return {
      httpOnly: true,
      path: "/v1/auth",
      sameSite: "None" as const,
      secure: true,
    };
  }
  return {
    httpOnly: true,
    path: "/v1/auth",
    sameSite: "Lax" as const,
    secure: false,
  };
}

function setRefreshCookie(c: Context, token: string, maxAgeSec: number): void {
  setCookie(c, REFRESH_COOKIE_NAME, token, {
    ...getCookieBaseOptions(),
    maxAge: maxAgeSec,
  });
}

function clearRefreshCookie(c: Context): void {
  deleteCookie(c, REFRESH_COOKIE_NAME, getCookieBaseOptions());
}

function extractSessionMeta(c: Context): SessionMeta {
  return {
    userAgent: c.req.header("user-agent") ?? null,
    ipAddress: getClientIp(c),
  };
}

const errorResponses = {
  400: {
    description: "Bad request or validation error",
    content: { "application/json": { schema: ApiErrorResponseSchema } },
  },
  401: {
    description: "Unauthorized",
    content: { "application/json": { schema: ApiErrorResponseSchema } },
  },
  403: {
    description: "Forbidden",
    content: { "application/json": { schema: ApiErrorResponseSchema } },
  },
  409: {
    description: "Conflict",
    content: { "application/json": { schema: ApiErrorResponseSchema } },
  },
  429: {
    description: "Rate limited",
    content: { "application/json": { schema: ApiErrorResponseSchema } },
  },
  503: {
    description: "Service unavailable",
    content: { "application/json": { schema: ApiErrorResponseSchema } },
  },
};

const guestRoute = createRoute({
  method: "post",
  path: "/v1/auth/guest",
  tags: ["Auth"],
  summary: "Create a guest account with a default room",
  middleware: [rateLimit({ bucket: "auth:guest", max: 15, windowSec: 600 })],
  request: {
    body: {
      required: false,
      content: {
        "application/json": {
          schema: GuestAuthRequestSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: "Guest account created",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(AuthTokensResponseSchema),
        },
      },
    },
    400: errorResponses[400],
    429: errorResponses[429],
  },
});

const registerRoute = createRoute({
  method: "post",
  path: "/v1/auth/register",
  tags: ["Auth"],
  summary: "Register a new account with email and password",
  middleware: [rateLimit({ bucket: "auth:register", max: 10, windowSec: 900 })],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: RegisterRequestSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: "User registered",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(AuthTokensResponseSchema),
        },
      },
    },
    400: errorResponses[400],
    409: errorResponses[409],
    429: errorResponses[429],
  },
});

const loginRoute = createRoute({
  method: "post",
  path: "/v1/auth/login",
  tags: ["Auth"],
  summary: "Login with email and password",
  middleware: [rateLimit({ bucket: "auth:login", max: 10, windowSec: 300 })],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: LoginRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Login successful",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(AuthTokensResponseSchema),
        },
      },
    },
    400: errorResponses[400],
    401: errorResponses[401],
    429: errorResponses[429],
  },
});

const googleOAuthStartRoute = createRoute({
  method: "get",
  path: "/v1/auth/oauth/google",
  tags: ["Auth"],
  summary: "Start Google OAuth 2.0 PKCE flow",
  middleware: [
    rateLimit({ bucket: "auth:oauth", max: 20, windowSec: 300 }),
    optionalAuth,
  ],
  responses: {
    302: {
      description: "Redirect to Google OAuth consent screen",
    },
    429: errorResponses[429],
    503: errorResponses[503],
  },
});

const GoogleCallbackQuerySchema = z.object({
  code: z.string().min(1).optional(),
  state: z.string().min(1).optional(),
  error: z.string().min(1).optional(),
});

const googleOAuthCallbackRoute = createRoute({
  method: "get",
  path: "/v1/auth/oauth/google/callback",
  tags: ["Auth"],
  summary: "Google OAuth callback redirecting with one-time exchange code",
  middleware: [rateLimit({ bucket: "auth:oauth", max: 30, windowSec: 300 })],
  request: {
    query: GoogleCallbackQuerySchema,
  },
  responses: {
    302: {
      description: "Redirect to frontend callback with exchange code",
    },
    400: errorResponses[400],
    401: errorResponses[401],
    429: errorResponses[429],
    503: errorResponses[503],
  },
});

const oauthExchangeRoute = createRoute({
  method: "post",
  path: "/v1/auth/oauth/exchange",
  tags: ["Auth"],
  summary: "Exchange one-time OAuth code for access and refresh tokens",
  middleware: [rateLimit({ bucket: "auth:oauth-exchange", max: 20, windowSec: 300 })],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: OAuthExchangeRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Tokens issued",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(AuthTokensResponseSchema),
        },
      },
    },
    400: errorResponses[400],
    401: errorResponses[401],
    429: errorResponses[429],
  },
});

const refreshRoute = createRoute({
  method: "post",
  path: "/v1/auth/refresh",
  tags: ["Auth"],
  summary: "Rotate refresh token with reuse detection",
  middleware: [rateLimit({ bucket: "auth:refresh", max: 30, windowSec: 300 })],
  request: {
    body: {
      required: false,
      content: {
        "application/json": {
          schema: RefreshTokenRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Tokens rotated",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(AuthTokensResponseSchema),
        },
      },
    },
    401: errorResponses[401],
    429: errorResponses[429],
  },
});

const LogoutOkSchema = z.object({ ok: z.literal(true) });

const logoutRoute = createRoute({
  method: "post",
  path: "/v1/auth/logout",
  tags: ["Auth"],
  summary: "Revoke current session or all user devices",
  middleware: [requireAuth],
  request: {
    query: LogoutQuerySchema,
  },
  responses: {
    200: {
      description: "Logged out",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(LogoutOkSchema),
        },
      },
    },
    401: errorResponses[401],
  },
});

const claimGuestRoute = createRoute({
  method: "post",
  path: "/v1/auth/claim-guest",
  tags: ["Auth"],
  summary: "Upgrade current guest account to registered preserving userId",
  middleware: [
    requireAuth,
    rateLimit({ bucket: "auth:claim", max: 10, windowSec: 900 }),
  ],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: ClaimGuestRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Guest account upgraded to registered",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(AuthTokensResponseSchema),
        },
      },
    },
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    409: errorResponses[409],
    429: errorResponses[429],
  },
});

const wsTicketRoute = createRoute({
  method: "post",
  path: "/v1/auth/ws-ticket",
  tags: ["Auth"],
  summary: "Issue a one-time opaque WebSocket ticket (TTL 30s)",
  middleware: [
    requireAuth,
    rateLimit({ bucket: "auth:ws-ticket", max: 30, windowSec: 60 }),
  ],
  responses: {
    200: {
      description: "WebSocket ticket issued",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(WsTicketResponseSchema),
        },
      },
    },
    401: errorResponses[401],
    429: errorResponses[429],
  },
});

const meRoute = createRoute({
  method: "get",
  path: "/v1/auth/me",
  tags: ["Auth"],
  summary: "Get current authenticated user profile",
  middleware: [requireAuth],
  responses: {
    200: {
      description: "Authenticated user profile",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(UserPublicSchema),
        },
      },
    },
    401: errorResponses[401],
    404: {
      description: "User not found",
      content: { "application/json": { schema: ApiErrorResponseSchema } },
    },
  },
});

export function createAuthRouter(
  defaultHook?: NonNullable<
    ConstructorParameters<typeof OpenAPIHono<AppEnv>>[0]
  >["defaultHook"],
): OpenAPIHono<AppEnv> {
  const router = new OpenAPIHono<AppEnv>(
    defaultHook ? { defaultHook } : undefined,
  );

  router.openapi(guestRoute, async (c) => {
    const body = c.req.valid("json") ?? {};
    const result = await authService.createGuest(body, extractSessionMeta(c));
    setRefreshCookie(c, result.refreshToken, result.refreshMaxAgeSec);
    return c.json({ data: result.payload }, 201);
  });

  router.openapi(registerRoute, async (c) => {
    const body = c.req.valid("json");
    const result = await authService.register(body, extractSessionMeta(c));
    setRefreshCookie(c, result.refreshToken, result.refreshMaxAgeSec);
    return c.json({ data: result.payload }, 201);
  });

  router.openapi(loginRoute, async (c) => {
    const body = c.req.valid("json");
    const result = await authService.login(body, extractSessionMeta(c));
    setRefreshCookie(c, result.refreshToken, result.refreshMaxAgeSec);
    return c.json({ data: result.payload }, 200);
  });

  router.openapi(googleOAuthStartRoute, async (c) => {
    const auth = getOptionalAuth(c);
    const guestUserId = auth?.accountType === "guest" ? auth.userId : undefined;
    const redirectUrl = await authService.startGoogleOAuth(guestUserId);
    return c.redirect(redirectUrl, 302);
  });

  router.openapi(googleOAuthCallbackRoute, async (c) => {
    const query = c.req.valid("query");
    if (query.error) {
      throw new AppError(400, "BAD_REQUEST", `OAuth error: ${query.error}`);
    }
    if (!query.code || !query.state) {
      throw new AppError(400, "BAD_REQUEST", "Missing OAuth code or state");
    }
    const redirectUrl = await authService.handleGoogleOAuthCallback(
      query.code,
      query.state,
    );
    return c.redirect(redirectUrl, 302);
  });

  router.openapi(oauthExchangeRoute, async (c) => {
    const body = c.req.valid("json");
    const result = await authService.exchangeOAuthCode(
      body.code,
      extractSessionMeta(c),
    );
    setRefreshCookie(c, result.refreshToken, result.refreshMaxAgeSec);
    return c.json({ data: result.payload }, 200);
  });

  router.openapi(refreshRoute, async (c) => {
    const cookieToken = getCookie(c, REFRESH_COOKIE_NAME);
    const body = c.req.valid("json");
    const rawToken = cookieToken || body?.refresh_token;

    if (!rawToken) {
      throw new AppError(401, "UNAUTHORIZED", "Refresh token is required");
    }

    try {
      const result = await authService.refreshSession(
        rawToken,
        extractSessionMeta(c),
      );
      setRefreshCookie(c, result.refreshToken, result.refreshMaxAgeSec);
      return c.json({ data: result.payload }, 200);
    } catch (err) {
      clearRefreshCookie(c);
      throw err;
    }
  });

  router.openapi(logoutRoute, async (c) => {
    const auth = getAuth(c);
    const query = c.req.valid("query");
    const cookieToken = getCookie(c, REFRESH_COOKIE_NAME) ?? null;

    await authService.logout({
      userId: auth.userId,
      sessionId: auth.sessionId,
      rawRefreshToken: cookieToken,
      allDevices: query.all_devices === true,
    });

    clearRefreshCookie(c);
    return c.json({ data: { ok: true as const } }, 200);
  });

  router.openapi(claimGuestRoute, async (c) => {
    const auth = getAuth(c);
    const body = c.req.valid("json");
    const result = await authService.claimGuest(
      auth.userId,
      body,
      extractSessionMeta(c),
    );
    setRefreshCookie(c, result.refreshToken, result.refreshMaxAgeSec);
    return c.json({ data: result.payload }, 200);
  });

  router.openapi(wsTicketRoute, async (c) => {
    const auth = getAuth(c);
    const ticket = await authService.issueWsTicket(auth.userId);
    return c.json({ data: ticket }, 200);
  });

  router.openapi(meRoute, async (c) => {
    const auth = getAuth(c);
    const user = await authService.getMe(auth.userId);
    return c.json({ data: user }, 200);
  });

  return router;
}
