import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import {
  ApiErrorResponseSchema,
  LocationSyncRequestSchema,
  createApiSuccessSchema,
} from "@app/shared-contracts";
import type { AppEnv } from "../../app.js";
import { getAuth, requireAuth } from "../../middleware/auth.js";
import { placesService } from "./places.service.js";

const LocationSyncResponseSchema = z.object({
  synced: z.boolean(),
  updated: z.boolean(),
  distance_meters: z.number().int().nullable(),
  geohash6: z.string().length(6),
  updated_at: z.string().datetime(),
});

const LocationDeleteResponseSchema = z.object({
  cleared: z.boolean(),
});

const syncLocationRoute = createRoute({
  method: "post",
  path: "/v1/location/sync",
  tags: ["Location"],
  summary: "Sync user passive location to Redis (updates only if moved > 500m)",
  middleware: [requireAuth] as const,
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: LocationSyncRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Location sync result",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(LocationSyncResponseSchema),
        },
      },
    },
    400: {
      description: "Invalid coordinates",
      content: {
        "application/json": {
          schema: ApiErrorResponseSchema,
        },
      },
    },
    401: {
      description: "Authentication required",
      content: {
        "application/json": {
          schema: ApiErrorResponseSchema,
        },
      },
    },
  },
});

const deleteLocationRoute = createRoute({
  method: "delete",
  path: "/v1/location/sync",
  tags: ["Location"],
  summary: "Clear stored passive location from Redis",
  middleware: [requireAuth] as const,
  responses: {
    200: {
      description: "Location cleared",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(LocationDeleteResponseSchema),
        },
      },
    },
    401: {
      description: "Authentication required",
      content: {
        "application/json": {
          schema: ApiErrorResponseSchema,
        },
      },
    },
  },
});

export function createPlacesRouter(
  defaultHook?: NonNullable<
    ConstructorParameters<typeof OpenAPIHono<AppEnv>>[0]
  >["defaultHook"],
): OpenAPIHono<AppEnv> {
  const router = new OpenAPIHono<AppEnv>(
    defaultHook ? { defaultHook } : undefined,
  );

  router.openapi(syncLocationRoute, async (c) => {
    const auth = getAuth(c);
    const body = c.req.valid("json");
    const data = await placesService.syncUserLocation(auth.userId, body);
    return c.json({ data }, 200);
  });

  router.openapi(deleteLocationRoute, async (c) => {
    const auth = getAuth(c);
    await placesService.deleteUserLocation(auth.userId);
    return c.json({ data: { cleared: true } }, 200);
  });

  return router;
}
