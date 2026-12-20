import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import {
  ApiErrorResponseSchema,
  BoardAgendaRequestSchema,
  BoardAgendaResponseSchema,
  BoardMinutesResponseSchema,
  BoardStopResponseSchema,
  BootstrapResponseSchema,
  GetMessagesQuerySchema,
  GetMessagesResponseSchema,
  createApiSuccessSchema,
} from "@app/shared-contracts";
import type { AppEnv } from "../../app.js";
import {
  getAuth,
  getOptionalAuth,
  optionalAuth,
  requireAuth,
} from "../../middleware/auth.js";
import { roomsService } from "./rooms.service.js";

const RoomIdParamsSchema = z.object({
  roomId: z.string().uuid(),
});

const ResetRoomResponseSchema = z.object({
  reset: z.literal(true),
  room_id: z.string().uuid(),
  deleted_messages: z.number().int().nonnegative(),
});

const bootstrapRoute = createRoute({
  method: "get",
  path: "/v1/bootstrap",
  tags: ["Rooms"],
  summary: "Bootstrap client configuration, optional user, default room, and AI personas",
  middleware: [optionalAuth] as const,
  responses: {
    200: {
      description: "Bootstrap payload",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(BootstrapResponseSchema),
        },
      },
    },
  },
});

const getRoomMessagesRoute = createRoute({
  method: "get",
  path: "/v1/rooms/{roomId}/messages",
  tags: ["Rooms"],
  summary: "List room messages with cursor pagination (newest first)",
  middleware: [requireAuth] as const,
  request: {
    params: RoomIdParamsSchema,
    query: GetMessagesQuerySchema,
  },
  responses: {
    200: {
      description: "Paginated messages",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(GetMessagesResponseSchema),
        },
      },
    },
    400: {
      description: "Invalid roomId or cursor",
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
    403: {
      description: "Forbidden",
      content: {
        "application/json": {
          schema: ApiErrorResponseSchema,
        },
      },
    },
    404: {
      description: "Room not found",
      content: {
        "application/json": {
          schema: ApiErrorResponseSchema,
        },
      },
    },
  },
});

const resetRoomRoute = createRoute({
  method: "post",
  path: "/v1/rooms/{roomId}/reset",
  tags: ["Rooms"],
  summary: "Clear room messages, memory summary, and active Redis session state",
  middleware: [requireAuth] as const,
  request: {
    params: RoomIdParamsSchema,
  },
  responses: {
    200: {
      description: "Room cleared",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(ResetRoomResponseSchema),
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
    403: {
      description: "Forbidden",
      content: {
        "application/json": {
          schema: ApiErrorResponseSchema,
        },
      },
    },
    404: {
      description: "Room not found",
      content: {
        "application/json": {
          schema: ApiErrorResponseSchema,
        },
      },
    },
  },
});

const updateAgendaRoute = createRoute({
  method: "post",
  path: "/v1/rooms/{roomId}/agenda",
  tags: ["Rooms"],
  summary: "Update Board Meeting agenda",
  middleware: [requireAuth] as const,
  request: {
    params: RoomIdParamsSchema,
    body: {
      content: {
        "application/json": {
          schema: BoardAgendaRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Agenda updated",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(BoardAgendaResponseSchema),
        },
      },
    },
  },
});

const stopBoardRoute = createRoute({
  method: "post",
  path: "/v1/rooms/{roomId}/stop",
  tags: ["Rooms"],
  summary: "Veto/stop ongoing Board Meeting AI cycle",
  middleware: [requireAuth] as const,
  request: {
    params: RoomIdParamsSchema,
  },
  responses: {
    200: {
      description: "Board meeting stop status",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(BoardStopResponseSchema),
        },
      },
    },
  },
});

const generateMinutesRoute = createRoute({
  method: "post",
  path: "/v1/rooms/{roomId}/minutes",
  tags: ["Rooms"],
  summary: "Generate Markdown meeting minutes via Secretary (Samantha)",
  middleware: [requireAuth] as const,
  request: {
    params: RoomIdParamsSchema,
  },
  responses: {
    200: {
      description: "Generated Markdown meeting minutes",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(BoardMinutesResponseSchema),
        },
      },
    },
  },
});

export function createRoomsRouter(
  defaultHook?: NonNullable<
    ConstructorParameters<typeof OpenAPIHono<AppEnv>>[0]
  >["defaultHook"],
): OpenAPIHono<AppEnv> {
  const router = new OpenAPIHono<AppEnv>(
    defaultHook ? { defaultHook } : undefined,
  );

  router.openapi(bootstrapRoute, async (c) => {
    const auth = getOptionalAuth(c);
    const data = await roomsService.getBootstrap(auth);
    return c.json({ data }, 200);
  });

  router.openapi(getRoomMessagesRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId } = c.req.valid("param");
    const query = c.req.valid("query");
    const data = await roomsService.getRoomMessages(auth, roomId, query);
    return c.json({ data }, 200);
  });

  router.openapi(resetRoomRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId } = c.req.valid("param");
    const data = await roomsService.resetRoom(auth, roomId);
    return c.json({ data }, 200);
  });

  router.openapi(updateAgendaRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId } = c.req.valid("param");
    const body = c.req.valid("json");
    const data = await roomsService.updateBoardAgenda(auth, roomId, body.agenda);
    return c.json({ data }, 200);
  });

  router.openapi(stopBoardRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId } = c.req.valid("param");
    const data = await roomsService.stopBoardRoom(auth, roomId);
    return c.json({ data }, 200);
  });

  router.openapi(generateMinutesRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId } = c.req.valid("param");
    const data = await roomsService.generateRoomMinutes(auth, roomId);
    return c.json({ data }, 200);
  });

  return router;
}
