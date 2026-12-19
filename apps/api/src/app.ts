import { randomUUID } from "node:crypto";
import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import { createNodeWebSocket, type NodeWebSocket } from "@hono/node-ws";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  type ApiErrorResponse,
  type ErrorCode,
  HealthCheckResponseSchema,
  createApiSuccessSchema,
} from "@app/shared-contracts";
import { env } from "./config/env.js";
import { pingDatabase } from "./lib/prisma.js";
import { pingRedis } from "./lib/redis.js";
import type { AuthContext } from "./middleware/auth.js";
import { createAuthRouter } from "./modules/auth/index.js";
import { createMaintenanceRouter } from "./modules/maintenance/index.js";
import { createPlacesRouter } from "./modules/places/index.js";
import { createRoomsRouter } from "./modules/rooms/index.js";
import {
  registerWsGateway,
  type WsSessionContext,
} from "./modules/ws/index.js";

export type AppVariables = {
  requestId: string;
  auth?: AuthContext | null;
  wsSession?: WsSessionContext;
};

export type AppEnv = {
  Variables: AppVariables;
};

export class AppError extends Error {
  readonly status: ContentfulStatusCode;
  readonly code: ErrorCode;

  constructor(
    status: ContentfulStatusCode,
    code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
  }
}

function buildErrorBody(
  code: ErrorCode,
  message: string,
  requestId: string,
): ApiErrorResponse {
  return {
    error: {
      code,
      message,
      request_id: requestId,
    },
  };
}

function mapHttpStatusToErrorCode(status: number): ErrorCode {
  switch (status) {
    case 400:
      return "BAD_REQUEST";
    case 401:
      return "UNAUTHORIZED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 409:
      return "CONFLICT";
    case 429:
      return "RATE_LIMITED";
    case 503:
      return "SERVICE_UNAVAILABLE";
    default:
      return status >= 500 ? "INTERNAL_ERROR" : "BAD_REQUEST";
  }
}

const healthRoute = createRoute({
  method: "get",
  path: "/v1/health",
  tags: ["System"],
  summary: "Health check for PostgreSQL and Redis",
  responses: {
    200: {
      description: "All core services are healthy",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(HealthCheckResponseSchema),
        },
      },
    },
    503: {
      description: "One or more core services are down",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(HealthCheckResponseSchema),
        },
      },
    },
  },
});

export function createAppWithWs(): {
  app: OpenAPIHono<AppEnv>;
  injectWebSocket: NodeWebSocket["injectWebSocket"];
} {
  const defaultHook: ConstructorParameters<typeof OpenAPIHono<AppEnv>>[0] = {
    defaultHook: (result, c) => {
      if (!result.success) {
        const requestId = c.get("requestId") || randomUUID();
        const message = result.error.issues
          .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
          .join("; ");
        return c.json(
          buildErrorBody(
            "VALIDATION_ERROR",
            message || "Request validation failed",
            requestId,
          ),
          400,
        );
      }
      return undefined;
    },
  };

  const app = new OpenAPIHono<AppEnv>(defaultHook);
  const { upgradeWebSocket, injectWebSocket } = createNodeWebSocket({ app });

  app.use("*", async (c, next) => {
    const incomingId = c.req.header("x-request-id")?.trim();
    const requestId = incomingId && incomingId.length > 0 ? incomingId : randomUUID();
    c.set("requestId", requestId);
    await next();
    c.header("X-Request-Id", requestId);
  });

  app.use(
    "*",
    cors({
      origin: (origin) => {
        if (!origin) {
          return null;
        }
        return env.CORS_ALLOWED_ORIGINS.includes(origin) ? origin : null;
      },
      credentials: true,
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
      exposeHeaders: ["X-Request-Id"],
    }),
  );

  app.openapi(healthRoute, async (c) => {
    const [dbUp, redisUp] = await Promise.all([pingDatabase(), pingRedis()]);
    const postgres = dbUp ? "up" : "down";
    const redis = redisUp ? "up" : "down";
    const isHealthy = dbUp && redisUp;

    const payload = {
      data: {
        status: isHealthy ? ("ok" as const) : ("degraded" as const),
        postgres: postgres as "up" | "down",
        redis: redis as "up" | "down",
      },
    };

    return c.json(payload, isHealthy ? 200 : 503);
  });

  app.route("/", createAuthRouter(defaultHook.defaultHook));
  app.route("/", createRoomsRouter(defaultHook.defaultHook));
  app.route("/", createPlacesRouter(defaultHook.defaultHook));
  app.route("/", createMaintenanceRouter(defaultHook.defaultHook));
  registerWsGateway(app, upgradeWebSocket);

  app.doc("/openapi.json", {
    openapi: "3.1.0",
    info: {
      title: "Nideai API",
      version: "0.1.0",
    },
  });

  app.notFound((c) => {
    const requestId = c.get("requestId") || randomUUID();
    return c.json(
      buildErrorBody("NOT_FOUND", "Route not found", requestId),
      404,
    );
  });

  app.onError((err, c) => {
    const requestId = c.get("requestId") || randomUUID();

    if (err instanceof AppError) {
      return c.json(
        buildErrorBody(err.code, err.message, requestId),
        err.status,
      );
    }

    if (err instanceof HTTPException) {
      const status = err.status as ContentfulStatusCode;
      const code = mapHttpStatusToErrorCode(status);
      return c.json(
        buildErrorBody(code, err.message || "Request error", requestId),
        status,
      );
    }

    console.error(`[api] unhandled error (request_id=${requestId}):`, err);
    return c.json(
      buildErrorBody("INTERNAL_ERROR", "Internal server error", requestId),
      500,
    );
  });

  return { app, injectWebSocket };
}

export function createApp(): OpenAPIHono<AppEnv> {
  return createAppWithWs().app;
}

const rootApp = createAppWithWs();
export const app = rootApp.app;
export const injectWebSocket = rootApp.injectWebSocket;
