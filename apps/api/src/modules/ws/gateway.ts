import { randomUUID } from "node:crypto";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { NodeWebSocket } from "@hono/node-ws";
import type { WSContext, WSMessageReceive } from "hono/ws";
import { Prisma } from "@prisma/client";
import {
  WsClientEventSchema,
  WsHandshakeQuerySchema,
  type RoomType,
  type WsServerEvent,
} from "@app/shared-contracts";
import { AppError, type AppEnv } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import {
  getStoredAttachment,
  toMultimodalPart,
} from "../attachments/attachment.service.js";
import {
  appendBoardMessage,
  detectModeratorTimerCommand,
  hydrateBoardRoomFromDb,
  isChairmanConcludingMessage,
  runBoardCycle,
  stopBoardCycle,
} from "../../services/boardOrchestrator.js";
import {
  clearWaveIfMatches,
  processUserChatTurn,
  setActiveWave,
} from "../orchestrator/index.js";
import { inferRoomTypeFromTitle } from "../rooms/rooms.service.js";

export const WS_IDLE_TIMEOUT_MS = 60_000;

export type WsSessionContext = {
  userId: string;
  roomId: string;
  roomType: RoomType;
};

type GatewayWsContext = WSContext;

const roomConnections = new Map<string, Set<GatewayWsContext>>();

function registerRoomSocket(roomId: string, ws: GatewayWsContext): void {
  let sockets = roomConnections.get(roomId);
  if (!sockets) {
    sockets = new Set();
    roomConnections.set(roomId, sockets);
  }
  sockets.add(ws);
}

function unregisterRoomSocket(roomId: string, ws: GatewayWsContext): void {
  const sockets = roomConnections.get(roomId);
  if (!sockets) {
    return;
  }
  sockets.delete(ws);
  if (sockets.size === 0) {
    roomConnections.delete(roomId);
  }
}

function sendEvent(ws: GatewayWsContext, event: WsServerEvent): void {
  if (ws.readyState !== 1) {
    return;
  }
  try {
    ws.send(JSON.stringify(event));
  } catch (error) {
    console.error("[ws] failed to send event:", error);
  }
}

export function broadcastToRoom(roomId: string, event: WsServerEvent): void {
  const sockets = roomConnections.get(roomId);
  if (!sockets || sockets.size === 0) {
    return;
  }
  const payload = JSON.stringify(event);
  for (const socket of sockets) {
    if (socket.readyState !== 1) {
      continue;
    }
    try {
      socket.send(payload);
    } catch (error) {
      console.error("[ws] failed to broadcast event:", error);
    }
  }
}

function decodeWsMessageData(data: WSMessageReceive): string | null {
  if (typeof data === "string") {
    return data;
  }
  if (data instanceof ArrayBuffer) {
    return Buffer.from(data).toString("utf8");
  }
  if (
    typeof SharedArrayBuffer !== "undefined" &&
    data instanceof SharedArrayBuffer
  ) {
    return Buffer.from(new Uint8Array(data)).toString("utf8");
  }
  return null;
}

export function registerWsGateway(
  app: OpenAPIHono<AppEnv>,
  upgradeWebSocket: NodeWebSocket["upgradeWebSocket"],
): void {
  app.get(
    "/v1/ws",
    async (c, next) => {
      const parsedQuery = WsHandshakeQuerySchema.safeParse({
        ticket: c.req.query("ticket"),
        room_id: c.req.query("room_id"),
      });

      if (!parsedQuery.success) {
        throw new AppError(
          400,
          "VALIDATION_ERROR",
          "Invalid WebSocket handshake query parameters",
        );
      }

      const { ticket, room_id: roomId } = parsedQuery.data;

      if (redis.status === "wait") {
        await redis.connect();
      }
      const userId = await redis.getdel(`ws:ticket:${ticket}`);
      if (!userId) {
        throw new AppError(
          401,
          "UNAUTHORIZED",
          "Invalid or expired WebSocket ticket",
        );
      }

      const room = await prisma.room.findFirst({
        where: { id: roomId, userId },
        select: { id: true, title: true },
      });

      if (!room) {
        throw new AppError(
          403,
          "FORBIDDEN",
          "You do not have access to this room",
        );
      }

      c.set("wsSession", {
        userId,
        roomId,
        roomType: inferRoomTypeFromTitle(room.title),
      });
      await next();
    },
    upgradeWebSocket((c) => {
      const session = c.get("wsSession");
      let idleTimer: ReturnType<typeof setTimeout> | null = null;

      const resetIdleTimer = (ws: GatewayWsContext): void => {
        if (idleTimer) {
          clearTimeout(idleTimer);
        }
        idleTimer = setTimeout(() => {
          ws.close(1000, "Idle timeout");
        }, WS_IDLE_TIMEOUT_MS);
      };

      const clearIdleTimer = (): void => {
        if (idleTimer) {
          clearTimeout(idleTimer);
          idleTimer = null;
        }
      };

      return {
        onOpen(_event, ws) {
          if (!session) {
            ws.close(1008, "Unauthorized");
            return;
          }
          registerRoomSocket(session.roomId, ws);
          resetIdleTimer(ws);
        },

        async onMessage(event, ws) {
          if (!session) {
            ws.close(1008, "Unauthorized");
            return;
          }

          resetIdleTimer(ws);

          const rawText = decodeWsMessageData(event.data);
          if (!rawText) {
            return;
          }

          let json: unknown;
          try {
            json = JSON.parse(rawText);
          } catch {
            return;
          }

          const parsed = WsClientEventSchema.safeParse(json);
          if (!parsed.success) {
            return;
          }

          const clientEvent = parsed.data;

          if (clientEvent.type === "ping") {
            sendEvent(ws, { type: "pong" });
            return;
          }

          if (clientEvent.type === "turn.interrupt") {
            const { wave_id: waveId } = clientEvent.payload;
            if (session.roomType === "board_meeting") {
              stopBoardCycle(session.roomId);
              return;
            }
            await clearWaveIfMatches(session.roomId, waveId);
            broadcastToRoom(session.roomId, {
              type: "turn.cancelled",
              payload: {
                wave_id: waveId,
                reason: "user_interrupted",
              },
            });
            return;
          }

          if (clientEvent.type === "message.send") {
            const {
              client_msg_id: clientMsgId,
              text: rawText,
              reply_to_message_id: requestedReplyId,
              attachment_id: requestedAttachmentId,
              timezone,
            } = clientEvent.payload;

            const storedAttachment = requestedAttachmentId
              ? await getStoredAttachment(session.roomId, requestedAttachmentId)
              : null;
            const multimodalPart = toMultimodalPart(storedAttachment);
            const fallbackLabel = storedAttachment
              ? `[Lampiran: ${storedAttachment.meta.file_name}]`
              : "";
            const text = rawText.trim() || fallbackLabel;
            if (!text) {
              return;
            }

            let validReplyToMessageId: string | null = null;
            if (requestedReplyId) {
              const target = await prisma.message.findFirst({
                where: { id: requestedReplyId, roomId: session.roomId },
                select: { id: true },
              });
              validReplyToMessageId = target ? target.id : null;
            }

            const messageMetadata: Record<string, unknown> = {
              client_msg_id: clientMsgId,
              ...(storedAttachment ? { attachment: storedAttachment.meta } : {}),
            };

            if (session.roomType === "board_meeting") {
              // Automatic Chairman veto: immediately abort any ongoing AI discussion
              stopBoardCycle(session.roomId);

              const userMessage = await prisma.message.create({
                data: {
                  roomId: session.roomId,
                  senderType: "user",
                  senderId: "chairman",
                  replyToMessageId: validReplyToMessageId,
                  modality: "chat",
                  displayBubbles: [text.slice(0, 280)] as Prisma.InputJsonValue,
                  canonicalText: text,
                  reactions: [] as Prisma.InputJsonValue,
                  metadata: messageMetadata as Prisma.InputJsonValue,
                },
              });

              await prisma.room.update({
                where: { id: session.roomId },
                data: { lastMessageAt: userMessage.createdAt },
              });

              sendEvent(ws, {
                type: "message.ack",
                payload: {
                  client_msg_id: clientMsgId,
                  message_id: userMessage.id,
                  created_at: userMessage.createdAt.toISOString(),
                },
              });

              await hydrateBoardRoomFromDb(session.roomId, (serverEvent) => {
                broadcastToRoom(session.roomId, serverEvent);
              });
              appendBoardMessage(session.roomId, {
                id: userMessage.id,
                roomId: session.roomId,
                senderId: "chairman",
                senderName: "Chairman",
                content: text,
                timestamp: userMessage.createdAt.getTime(),
                isStreaming: false,
              });

              // Allow Moderator timer/end commands to run so Jonathan announces pause/reset/duration;
              // skip only pure abrupt veto/stop commands.
              if (
                detectModeratorTimerCommand(text) !== null ||
                !isChairmanConcludingMessage(text)
              ) {
                void runBoardCycle(session.roomId, {
                  attachment: multimodalPart,
                });
              }
              return;
            }

            const waveId = `wave_${randomUUID()}`;
            const previousWaveId = await setActiveWave(session.roomId, waveId);
            if (previousWaveId && previousWaveId !== waveId) {
              broadcastToRoom(session.roomId, {
                type: "turn.cancelled",
                payload: {
                  wave_id: previousWaveId,
                  reason: "user_interrupted",
                },
              });
            }

            const userMessage = await prisma.message.create({
              data: {
                roomId: session.roomId,
                senderType: "user",
                senderId: session.userId,
                replyToMessageId: validReplyToMessageId,
                modality: "chat",
                displayBubbles: [text] as Prisma.InputJsonValue,
                canonicalText: text,
                reactions: [] as Prisma.InputJsonValue,
                metadata: messageMetadata as Prisma.InputJsonValue,
              },
            });

            await prisma.room.update({
              where: { id: session.roomId },
              data: { lastMessageAt: userMessage.createdAt },
            });

            sendEvent(ws, {
              type: "message.ack",
              payload: {
                client_msg_id: clientMsgId,
                message_id: userMessage.id,
                created_at: userMessage.createdAt.toISOString(),
              },
            });

            void processUserChatTurn({
              userId: session.userId,
              roomId: session.roomId,
              waveId,
              userMessageId: userMessage.id,
              userText: text,
              replyToMessageId: validReplyToMessageId,
              attachment: multimodalPart,
              timezone,
              emit: (serverEvent) => {
                broadcastToRoom(session.roomId, serverEvent);
              },
            });
          }
        },

        onClose(_event, ws) {
          clearIdleTimer();
          if (session) {
            unregisterRoomSocket(session.roomId, ws);
          }
        },

        onError(error, ws) {
          clearIdleTimer();
          if (session) {
            unregisterRoomSocket(session.roomId, ws);
          }
          console.error("[ws] socket error:", error);
        },
      };
    }),
  );
}
