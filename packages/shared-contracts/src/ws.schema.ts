import { z } from "zod";
import { PlaceCardSchema } from "./chat.schema.js";
import { PersonaIdSchema } from "./persona.schema.js";

export const WsHandshakeQuerySchema = z.object({
  ticket: z.string().min(1),
  room_id: z.string().uuid(),
});
export type WsHandshakeQuery = z.infer<typeof WsHandshakeQuerySchema>;

// Client -> Server events (SPECS.md 6.1 & 6.2)
export const WsPingEventSchema = z.object({
  type: z.literal("ping"),
});
export type WsPingEvent = z.infer<typeof WsPingEventSchema>;

export const WsMessageSendPayloadSchema = z.object({
  client_msg_id: z.string().min(1).max(128),
  text: z.string().trim().min(1).max(2000),
  reply_to_message_id: z.string().uuid().nullable(),
  timezone: z.string().trim().min(1).max(64).optional(),
});
export type WsMessageSendPayload = z.infer<typeof WsMessageSendPayloadSchema>;

export const WsMessageSendEventSchema = z.object({
  type: z.literal("message.send"),
  payload: WsMessageSendPayloadSchema,
});
export type WsMessageSendEvent = z.infer<typeof WsMessageSendEventSchema>;

export const WsTurnInterruptPayloadSchema = z.object({
  wave_id: z.string().min(1),
});
export type WsTurnInterruptPayload = z.infer<typeof WsTurnInterruptPayloadSchema>;

export const WsTurnInterruptEventSchema = z.object({
  type: z.literal("turn.interrupt"),
  payload: WsTurnInterruptPayloadSchema,
});
export type WsTurnInterruptEvent = z.infer<typeof WsTurnInterruptEventSchema>;

export const WsClientEventSchema = z.discriminatedUnion("type", [
  WsPingEventSchema,
  WsMessageSendEventSchema,
  WsTurnInterruptEventSchema,
]);
export type WsClientEvent = z.infer<typeof WsClientEventSchema>;

// Server -> Client events (SPECS.md 6.1 & 6.3)
export const WsPongEventSchema = z.object({
  type: z.literal("pong"),
});
export type WsPongEvent = z.infer<typeof WsPongEventSchema>;

export const WsMessageAckPayloadSchema = z.object({
  client_msg_id: z.string().min(1),
  message_id: z.string().uuid(),
  created_at: z.string().datetime(),
});
export type WsMessageAckPayload = z.infer<typeof WsMessageAckPayloadSchema>;

export const WsMessageAckEventSchema = z.object({
  type: z.literal("message.ack"),
  payload: WsMessageAckPayloadSchema,
});
export type WsMessageAckEvent = z.infer<typeof WsMessageAckEventSchema>;

export const WsAiTypingPayloadSchema = z.object({
  wave_id: z.string().min(1),
  speaker_id: PersonaIdSchema,
  is_typing: z.boolean(),
});
export type WsAiTypingPayload = z.infer<typeof WsAiTypingPayloadSchema>;

export const WsAiTypingEventSchema = z.object({
  type: z.literal("ai.typing"),
  payload: WsAiTypingPayloadSchema,
});
export type WsAiTypingEvent = z.infer<typeof WsAiTypingEventSchema>;

export const WsMessageBubblePayloadSchema = z.object({
  wave_id: z.string().min(1),
  message_id: z.string().uuid(),
  bubble_index: z.number().int().nonnegative(),
  is_last_bubble: z.boolean(),
  speaker_id: PersonaIdSchema,
  reply_to_message_id: z.string().uuid().nullable(),
  text: z.string().min(1).max(280),
  place_card: PlaceCardSchema.nullable(),
  created_at: z.string().datetime(),
});
export type WsMessageBubblePayload = z.infer<typeof WsMessageBubblePayloadSchema>;

export const WsMessageBubbleEventSchema = z.object({
  type: z.literal("message.bubble"),
  payload: WsMessageBubblePayloadSchema,
});
export type WsMessageBubbleEvent = z.infer<typeof WsMessageBubbleEventSchema>;

export const WsMessageReactionPayloadSchema = z.object({
  wave_id: z.string().min(1),
  target_message_id: z.string().uuid(),
  speaker_id: PersonaIdSchema,
  emoji: z.string().min(1).max(8),
});
export type WsMessageReactionPayload = z.infer<
  typeof WsMessageReactionPayloadSchema
>;

export const WsMessageReactionEventSchema = z.object({
  type: z.literal("message.reaction"),
  payload: WsMessageReactionPayloadSchema,
});
export type WsMessageReactionEvent = z.infer<typeof WsMessageReactionEventSchema>;

export const WsTurnCancelledReasonSchema = z.enum([
  "user_interrupted",
  "timeout",
  "error",
]);
export type WsTurnCancelledReason = z.infer<typeof WsTurnCancelledReasonSchema>;

export const WsTurnCancelledPayloadSchema = z.object({
  wave_id: z.string().min(1),
  reason: WsTurnCancelledReasonSchema,
});
export type WsTurnCancelledPayload = z.infer<typeof WsTurnCancelledPayloadSchema>;

export const WsTurnCancelledEventSchema = z.object({
  type: z.literal("turn.cancelled"),
  payload: WsTurnCancelledPayloadSchema,
});
export type WsTurnCancelledEvent = z.infer<typeof WsTurnCancelledEventSchema>;

export const WsServerEventSchema = z.discriminatedUnion("type", [
  WsPongEventSchema,
  WsMessageAckEventSchema,
  WsAiTypingEventSchema,
  WsMessageBubbleEventSchema,
  WsMessageReactionEventSchema,
  WsTurnCancelledEventSchema,
]);
export type WsServerEvent = z.infer<typeof WsServerEventSchema>;
