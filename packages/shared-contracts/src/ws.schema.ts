import { z } from "zod";
import { PlaceCardSchema, ReactionSpeakerSchema } from "./chat.schema.js";
import {
  AnySpeakerIdSchema,
  BoardMeetingPhaseSchema,
  BoardRoleIdSchema,
  BoardVoteCardSchema,
} from "./board.schema.js";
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

export const WsMessageSendPayloadSchema = z
  .object({
    client_msg_id: z.string().min(1).max(128),
    text: z.string().trim().max(2000).default(""),
    reply_to_message_id: z.string().uuid().nullable(),
    attachment_id: z.string().min(1).max(128).nullable().optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
  })
  .superRefine((val, ctx) => {
    const hasText = val.text.trim().length > 0;
    const hasAttachment = Boolean(val.attachment_id?.trim());
    if (!hasText && !hasAttachment) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["text"],
        message: "Pesan atau lampiran wajib diisi",
      });
    }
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
  speaker_id: AnySpeakerIdSchema,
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
  speaker_id: ReactionSpeakerSchema,
  emoji: z.string().min(1).max(8),
  action: z.enum(["add", "remove"]).optional().default("add"),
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

export const WsStreamChunkPayloadSchema = z.object({
  wave_id: z.string().min(1),
  message_id: z.string().uuid(),
  speaker_id: BoardRoleIdSchema,
  speaker_name: z.string().min(1).max(60),
  delta: z.string(),
  content: z.string().max(16000),
  is_done: z.boolean(),
  created_at: z.string().datetime(),
});
export type WsStreamChunkPayload = z.infer<typeof WsStreamChunkPayloadSchema>;

export const WsStreamChunkEventSchema = z.object({
  type: z.literal("message.chunk"),
  payload: WsStreamChunkPayloadSchema,
});
export type WsStreamChunkEvent = z.infer<typeof WsStreamChunkEventSchema>;

export const WsBoardStatePayloadSchema = z.object({
  room_id: z.string().uuid(),
  is_processing: z.boolean(),
  current_rebuttal_round: z.number().int().nonnegative(),
  max_rebuttal_rounds: z.number().int().nonnegative(),
  active_speakers: z.array(BoardRoleIdSchema),
  agenda: z.string().max(500).optional(),
  agendas: z.array(z.string().max(200)).optional(),
  phase: BoardMeetingPhaseSchema.optional(),
  timer_started_at: z.number().int().nullable().optional(),
  timer_elapsed_ms: z.number().int().nonnegative().optional(),
  timer_running: z.boolean().optional(),
});
export type WsBoardStatePayload = z.infer<typeof WsBoardStatePayloadSchema>;

export const WsBoardStateEventSchema = z.object({
  type: z.literal("board.state"),
  payload: WsBoardStatePayloadSchema,
});
export type WsBoardStateEvent = z.infer<typeof WsBoardStateEventSchema>;

export const WsBoardVotePayloadSchema = z.object({
  room_id: z.string().uuid(),
  message_id: z.string().uuid(),
  speaker_id: BoardRoleIdSchema,
  speaker_name: z.string().min(1).max(60),
  text: z.string().min(1).max(2000),
  vote_card: BoardVoteCardSchema,
  created_at: z.string().datetime(),
});
export type WsBoardVotePayload = z.infer<typeof WsBoardVotePayloadSchema>;

export const WsBoardVoteEventSchema = z.object({
  type: z.literal("board.vote"),
  payload: WsBoardVotePayloadSchema,
});
export type WsBoardVoteEvent = z.infer<typeof WsBoardVoteEventSchema>;

export const WsServerEventSchema = z.discriminatedUnion("type", [
  WsPongEventSchema,
  WsMessageAckEventSchema,
  WsAiTypingEventSchema,
  WsMessageBubbleEventSchema,
  WsStreamChunkEventSchema,
  WsBoardStateEventSchema,
  WsBoardVoteEventSchema,
  WsMessageReactionEventSchema,
  WsTurnCancelledEventSchema,
]);
export type WsServerEvent = z.infer<typeof WsServerEventSchema>;
