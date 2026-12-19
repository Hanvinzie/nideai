import type { Context, MiddlewareHandler } from "hono";
import { env as defaultEnv, type Env } from "../config/env.js";
import {
  verifyAccessToken as defaultVerifyAccessToken,
  type TokenAccountType,
  type VerifiedAccessToken,
} from "../lib/jwt.js";
import { AppError } from "../app.js";

export type AuthContext = {
  userId: string;
  accountType: TokenAccountType;
  sessionId: string | null;
};

export type AuthMiddlewareDeps = {
  authMode: Env["AUTH_MODE"];
  devDefaultUserId: string;
  verifyToken: (token: string) => Promise<VerifiedAccessToken>;
};

function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue) {
    return null;
  }
  const match = /^Bearer\s+([^\s]+)$/i.exec(headerValue.trim());
  if (!match) {
    return null;
  }
  return match[1] ?? null;
}

export function createAuthMiddlewares(deps: AuthMiddlewareDeps): {
  requireAuth: MiddlewareHandler;
  optionalAuth: MiddlewareHandler;
} {
  const resolveAuth = async (
    c: Context,
    required: boolean,
  ): Promise<AuthContext | null> => {
    const authHeader = c.req.header("authorization");
    const token = extractBearerToken(authHeader);

    if (deps.authMode === "dev_bypass") {
      if (authHeader !== undefined) {
        if (!token) {
          if (required) {
            throw new AppError(401, "UNAUTHORIZED", "Invalid Authorization header");
          }
          return null;
        }
        try {
          const verified = await deps.verifyToken(token);
          return {
            userId: verified.userId,
            accountType: verified.accountType,
            sessionId: verified.sessionId,
          };
        } catch {
          if (required) {
            throw new AppError(401, "UNAUTHORIZED", "Invalid or expired access token");
          }
          return null;
        }
      }

      return {
        userId: deps.devDefaultUserId,
        accountType: "dev",
        sessionId: null,
      };
    }

    if (!token) {
      if (required) {
        throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      }
      return null;
    }

    let verified: VerifiedAccessToken;
    try {
      verified = await deps.verifyToken(token);
    } catch {
      if (required) {
        throw new AppError(401, "UNAUTHORIZED", "Invalid or expired access token");
      }
      return null;
    }

    if (deps.authMode === "jwt" && verified.accountType !== "registered") {
      if (required) {
        throw new AppError(
          403,
          "FORBIDDEN",
          "Registered account is required",
        );
      }
      return null;
    }

    return {
      userId: verified.userId,
      accountType: verified.accountType,
      sessionId: verified.sessionId,
    };
  };

  const requireAuth: MiddlewareHandler = async (c, next) => {
    const auth = await resolveAuth(c, true);
    if (!auth) {
      throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    }
    c.set("auth", auth);
    await next();
  };

  const optionalAuth: MiddlewareHandler = async (c, next) => {
    const auth = await resolveAuth(c, false);
    c.set("auth", auth);
    await next();
  };

  return { requireAuth, optionalAuth };
}

const defaultAuthMiddlewares = createAuthMiddlewares({
  authMode: defaultEnv.AUTH_MODE,
  devDefaultUserId: defaultEnv.DEV_DEFAULT_USER_ID,
  verifyToken: defaultVerifyAccessToken,
});

export const requireAuth = defaultAuthMiddlewares.requireAuth;
export const optionalAuth = defaultAuthMiddlewares.optionalAuth;

export function getAuth(c: Context): AuthContext {
  const auth = c.get("auth") as AuthContext | null | undefined;
  if (!auth) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required");
  }
  return auth;
}

export function getOptionalAuth(c: Context): AuthContext | null {
  return (c.get("auth") as AuthContext | null | undefined) ?? null;
}
