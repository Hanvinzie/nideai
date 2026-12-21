import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import {
  ApiErrorResponseSchema,
  AttachmentUploadResponseSchema,
  BoardAgendaRequestSchema,
  BoardAgendaResponseSchema,
  BoardAgendasUpdateRequestSchema,
  BoardMinutesListResponseSchema,
  BoardMinutesResponseSchema,
  BoardStopResponseSchema,
  BoardTimerControlRequestSchema,
  BoardTimerControlResponseSchema,
  BoardVoteRequestSchema,
  BoardVoteResponseSchema,
  BootstrapResponseSchema,
  CreateRoomRequestSchema,
  DeleteRoomMemoryResponseSchema,
  DeleteRoomResponseSchema,
  GetMessagesQuerySchema,
  GetMessagesResponseSchema,
  RoomMemoryResponseSchema,
  RoomSummarySchema,
  SearchMessagesQuerySchema,
  SearchMessagesResponseSchema,
  ToggleReactionRequestSchema,
  ToggleReactionResponseSchema,
  UpdateRoomMemoryRequestSchema,
  UpdateRoomRequestSchema,
  createApiSuccessSchema,
} from "@app/shared-contracts";
import { AppError, type AppEnv } from "../../app.js";
import {
  getAuth,
  getOptionalAuth,
  optionalAuth,
  requireAuth,
} from "../../middleware/auth.js";
import { storeUploadedAttachment } from "../attachments/attachment.service.js";
import { roomsService } from "./rooms.service.js";

const RoomIdParamsSchema = z.object({
  roomId: z.string().uuid(),
});

const MessageIdParamsSchema = z.object({
  roomId: z.string().uuid(),
  messageId: z.string().uuid(),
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

const listMinutesRoute = createRoute({
  method: "get",
  path: "/v1/rooms/{roomId}/minutes",
  tags: ["Rooms"],
  summary: "List archived Markdown meeting minutes for a Board Meeting room",
  middleware: [requireAuth] as const,
  request: {
    params: RoomIdParamsSchema,
  },
  responses: {
    200: {
      description: "Archived meeting minutes list",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(BoardMinutesListResponseSchema),
        },
      },
    },
  },
});

const createRoomRoute = createRoute({
  method: "post",
  path: "/v1/rooms",
  tags: ["Rooms"],
  summary: "Create a new custom Board Meeting room",
  middleware: [requireAuth] as const,
  request: {
    body: {
      content: {
        "application/json": {
          schema: CreateRoomRequestSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: "Room created",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(RoomSummarySchema),
        },
      },
    },
  },
});

const updateRoomRoute = createRoute({
  method: "patch",
  path: "/v1/rooms/{roomId}",
  tags: ["Rooms"],
  summary: "Rename a Board Meeting room",
  middleware: [requireAuth] as const,
  request: {
    params: RoomIdParamsSchema,
    body: {
      content: {
        "application/json": {
          schema: UpdateRoomRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Room renamed",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(RoomSummarySchema),
        },
      },
    },
  },
});

const deleteRoomRoute = createRoute({
  method: "delete",
  path: "/v1/rooms/{roomId}",
  tags: ["Rooms"],
  summary: "Delete a custom Board Meeting room",
  middleware: [requireAuth] as const,
  request: {
    params: RoomIdParamsSchema,
  },
  responses: {
    200: {
      description: "Room deleted",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(DeleteRoomResponseSchema),
        },
      },
    },
  },
});

const updateAgendasRoute = createRoute({
  method: "post",
  path: "/v1/rooms/{roomId}/agendas",
  tags: ["Rooms"],
  summary: "Replace Board Meeting agenda checklist items",
  middleware: [requireAuth] as const,
  request: {
    params: RoomIdParamsSchema,
    body: {
      content: {
        "application/json": {
          schema: BoardAgendasUpdateRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Agenda items updated",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(BoardAgendaResponseSchema),
        },
      },
    },
  },
});

const controlTimerRoute = createRoute({
  method: "post",
  path: "/v1/rooms/{roomId}/timer",
  tags: ["Rooms"],
  summary: "Control Board Meeting timer and phase (start, pause, resume, reset, end)",
  middleware: [requireAuth] as const,
  request: {
    params: RoomIdParamsSchema,
    body: {
      content: {
        "application/json": {
          schema: BoardTimerControlRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Updated timer state",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(BoardTimerControlResponseSchema),
        },
      },
    },
  },
});

const runVoteRoute = createRoute({
  method: "post",
  path: "/v1/rooms/{roomId}/vote",
  tags: ["Rooms"],
  summary: "Request structured C-suite voting decision card",
  middleware: [requireAuth] as const,
  request: {
    params: RoomIdParamsSchema,
    body: {
      content: {
        "application/json": {
          schema: BoardVoteRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Board vote result",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(BoardVoteResponseSchema),
        },
      },
    },
  },
});

const searchMessagesRoute = createRoute({
  method: "get",
  path: "/v1/rooms/{roomId}/messages/search",
  tags: ["Rooms"],
  summary: "Search room messages by keyword and/or speaker",
  middleware: [requireAuth] as const,
  request: {
    params: RoomIdParamsSchema,
    query: SearchMessagesQuerySchema,
  },
  responses: {
    200: {
      description: "Matching messages (newest first)",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(SearchMessagesResponseSchema),
        },
      },
    },
  },
});

const getMemoryRoute = createRoute({
  method: "get",
  path: "/v1/rooms/{roomId}/memory",
  tags: ["Rooms"],
  summary: "Fetch room AI memory summary and user facts",
  middleware: [requireAuth] as const,
  request: {
    params: RoomIdParamsSchema,
  },
  responses: {
    200: {
      description: "Room memory payload",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(RoomMemoryResponseSchema),
        },
      },
    },
  },
});

const updateMemoryRoute = createRoute({
  method: "put",
  path: "/v1/rooms/{roomId}/memory",
  tags: ["Rooms"],
  summary: "Update room AI memory summary and user facts",
  middleware: [requireAuth] as const,
  request: {
    params: RoomIdParamsSchema,
    body: {
      content: {
        "application/json": {
          schema: UpdateRoomMemoryRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Updated room memory",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(RoomMemoryResponseSchema),
        },
      },
    },
  },
});

const deleteMemoryRoute = createRoute({
  method: "delete",
  path: "/v1/rooms/{roomId}/memory",
  tags: ["Rooms"],
  summary: "Clear room AI memory summary and facts",
  middleware: [requireAuth] as const,
  request: {
    params: RoomIdParamsSchema,
  },
  responses: {
    200: {
      description: "Room memory cleared",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(DeleteRoomMemoryResponseSchema),
        },
      },
    },
  },
});

const toggleReactionRoute = createRoute({
  method: "post",
  path: "/v1/rooms/{roomId}/messages/{messageId}/reactions",
  tags: ["Rooms"],
  summary: "Toggle user emoji reaction on a message",
  middleware: [requireAuth] as const,
  request: {
    params: MessageIdParamsSchema,
    body: {
      content: {
        "application/json": {
          schema: ToggleReactionRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Updated message reactions",
      content: {
        "application/json": {
          schema: createApiSuccessSchema(ToggleReactionResponseSchema),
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

  router.openapi(listMinutesRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId } = c.req.valid("param");
    const data = await roomsService.listRoomMinutes(auth, roomId);
    return c.json({ data }, 200);
  });

  router.openapi(createRoomRoute, async (c) => {
    const auth = getAuth(c);
    const body = c.req.valid("json");
    const data = await roomsService.createBoardRoom(auth, body);
    return c.json({ data }, 201);
  });

  router.openapi(updateRoomRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId } = c.req.valid("param");
    const body = c.req.valid("json");
    const data = await roomsService.updateRoomTitle(auth, roomId, body.name);
    return c.json({ data }, 200);
  });

  router.openapi(deleteRoomRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId } = c.req.valid("param");
    const data = await roomsService.deleteBoardRoom(auth, roomId);
    return c.json({ data }, 200);
  });

  router.openapi(updateAgendasRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId } = c.req.valid("param");
    const body = c.req.valid("json");
    const data = await roomsService.updateBoardAgendas(auth, roomId, body.agendas);
    return c.json({ data }, 200);
  });

  router.openapi(controlTimerRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId } = c.req.valid("param");
    const body = c.req.valid("json");
    const data = await roomsService.controlBoardRoomTimer(
      auth,
      roomId,
      body.action,
    );
    return c.json({ data }, 200);
  });

  router.openapi(runVoteRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId } = c.req.valid("param");
    const body = c.req.valid("json");
    const data = await roomsService.runBoardRoomVote(auth, roomId, body.topic);
    return c.json({ data }, 200);
  });

  router.openapi(searchMessagesRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId } = c.req.valid("param");
    const query = c.req.valid("query");
    const data = await roomsService.searchRoomMessages(auth, roomId, query);
    return c.json({ data }, 200);
  });

  router.openapi(getMemoryRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId } = c.req.valid("param");
    const data = await roomsService.getRoomMemory(auth, roomId);
    return c.json({ data }, 200);
  });

  router.openapi(updateMemoryRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId } = c.req.valid("param");
    const body = c.req.valid("json");
    const data = await roomsService.updateRoomMemory(auth, roomId, body);
    return c.json({ data }, 200);
  });

  router.openapi(deleteMemoryRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId } = c.req.valid("param");
    const data = await roomsService.clearRoomMemory(auth, roomId);
    return c.json({ data }, 200);
  });

  router.openapi(toggleReactionRoute, async (c) => {
    const auth = getAuth(c);
    const { roomId, messageId } = c.req.valid("param");
    const body = c.req.valid("json");
    const data = await roomsService.toggleUserReaction(
      auth,
      roomId,
      messageId,
      body.emoji,
    );
    return c.json({ data }, 200);
  });

  router.post("/v1/rooms/:roomId/attachments", requireAuth, async (c) => {
    const auth = getAuth(c);
    const roomId = c.req.param("roomId");
    const parsedId = z.string().uuid().safeParse(roomId);
    if (!parsedId.success) {
      throw new AppError(400, "VALIDATION_ERROR", "roomId tidak valid");
    }

    await roomsService.assertCanUploadAttachment(auth, parsedId.data);

    const body = await c.req.parseBody();
    const rawFile = body["file"];
    if (!(rawFile instanceof File)) {
      throw new AppError(400, "BAD_REQUEST", "File lampiran tidak ditemukan");
    }

    const previewField = body["preview_data_url"];
    const previewDataUrl =
      typeof previewField === "string" ? previewField : null;

    const arrayBuffer = await rawFile.arrayBuffer();
    const attachment = await storeUploadedAttachment({
      roomId: parsedId.data,
      fileName: rawFile.name,
      mimeType: rawFile.type,
      buffer: Buffer.from(arrayBuffer),
      previewDataUrl,
    });

    const payload = AttachmentUploadResponseSchema.parse({
      attachment_id: attachment.id,
      attachment,
    });
    return c.json({ data: payload }, 201);
  });

  return router;
}
