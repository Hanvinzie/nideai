import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import {
  ApiErrorResponseSchema,
  createApiSuccessSchema,
} from "@app/shared-contracts";
import { AppError, type AppEnv } from "../../app.js";
import {
  cleanupService as defaultCleanupService,
  verifyCleanupSecret,
  type CleanupSummary,
} from "./cleanup.service.js";

const CleanupSummaryResponseSchema = z.object({
  deleted_sessions: z.number().int().nonnegative(),
  deleted_guest_users: z.number().int().nonnegative(),
  deleted_messages: z.number().int().nonnegative(),
  rooms_checked: z.number().int().nonnegative(),
  duration_ms: z.number().int().nonnegative(),
});

const internalCleanupRoute = createRoute({
  method: "post",
  path: "/v1/internal/cleanup",
  tags: ["Maintenance"],
  summary: "Trigger database retention cleanup (requires X-Cleanup-Secret)",
  responses: {
    200: {
      description: "Cleanup completed",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(CleanupSummaryResponseSchema),
        },
      },
    },
    401: {
      description: "Invalid or missing cleanup secret",
      content: {
        "application/json": {
          schema: ApiErrorResponseSchema,
        },
      },
    },
    404: {
      description: "Endpoint disabled (CLEANUP_SECRET is empty)",
      content: {
        "application/json": {
          schema: ApiErrorResponseSchema,
        },
      },
    },
  },
});

export type MaintenanceRouterDeps = {
  cleanupSecret: string;
  runMaintenanceCleanup: () => Promise<CleanupSummary>;
};

export function createMaintenanceRouter(
  defaultHook?: NonNullable<
    ConstructorParameters<typeof OpenAPIHono<AppEnv>>[0]
  >["defaultHook"],
  deps?: MaintenanceRouterDeps,
): OpenAPIHono<AppEnv> {
  const router = new OpenAPIHono<AppEnv>(
    defaultHook ? { defaultHook } : undefined,
  );

  router.openapi(internalCleanupRoute, async (c) => {
    const configuredSecret = (
      deps?.cleanupSecret ?? defaultCleanupService.config.cleanupSecret
    ).trim();
    if (!configuredSecret) {
      throw new AppError(404, "NOT_FOUND", "Route not found");
    }

    const headerSecret = c.req.header("x-cleanup-secret");
    if (!verifyCleanupSecret(headerSecret, configuredSecret)) {
      throw new AppError(401, "UNAUTHORIZED", "Invalid cleanup secret");
    }

    const runCleanup =
      deps?.runMaintenanceCleanup ??
      (() => defaultCleanupService.runMaintenanceCleanup());
    const data = await runCleanup();
    return c.json({ data }, 200);
  });

  return router;
}
