import { z } from "zod";
import { BoardVoteCardSchema } from "./board.schema.js";
import { PersonaIdSchema } from "./persona.schema.js";

export const PlaceCardSchema = z.object({
  place_id: z.string().min(1),
  name: z.string().min(1),
  short_address: z.string().min(1),
  category: z.string().min(1),
  maps_url: z.string().url(),
});
export type PlaceCard = z.infer<typeof PlaceCardSchema>;

export const ReactionSpeakerSchema = z.union([
  PersonaIdSchema,
  z.literal("user"),
]);
export type ReactionSpeaker = z.infer<typeof ReactionSpeakerSchema>;

export const ReactionSchema = z.object({
  emoji: z.string().min(1).max(8),
  speaker_id: ReactionSpeakerSchema,
  created_at: z.string().datetime().optional(),
});
export type Reaction = z.infer<typeof ReactionSchema>;

export const MessageSenderTypeSchema = z.enum(["user", "ai"]);
export type MessageSenderType = z.infer<typeof MessageSenderTypeSchema>;

export const MessageAttachmentKindSchema = z.enum(["image", "document"]);
export type MessageAttachmentKind = z.infer<typeof MessageAttachmentKindSchema>;

export const MessageAttachmentSchema = z.object({
  id: z.string().min(1).max(128),
  kind: MessageAttachmentKindSchema,
  file_name: z.string().min(1).max(180),
  mime_type: z.string().min(1).max(120),
  size_bytes: z.number().int().nonnegative(),
  preview_data_url: z.string().max(180_000).nullable().optional(),
});
export type MessageAttachment = z.infer<typeof MessageAttachmentSchema>;

export const AttachmentUploadResponseSchema = z.object({
  attachment_id: z.string().min(1).max(128),
  attachment: MessageAttachmentSchema,
});
export type AttachmentUploadResponse = z.infer<
  typeof AttachmentUploadResponseSchema
>;

export const ToggleReactionRequestSchema = z.object({
  emoji: z.string().trim().min(1).max(8),
});
export type ToggleReactionRequest = z.infer<typeof ToggleReactionRequestSchema>;

export const ToggleReactionResponseSchema = z.object({
  room_id: z.string().uuid(),
  message_id: z.string().uuid(),
  emoji: z.string().min(1).max(8),
  action: z.enum(["add", "remove"]),
  reactions: z.array(ReactionSchema),
});
export type ToggleReactionResponse = z.infer<
  typeof ToggleReactionResponseSchema
>;

export const MessageSchema = z.object({
  id: z.string().uuid(),
  room_id: z.string().uuid(),
  sender_type: MessageSenderTypeSchema,
  sender_id: z.string().min(1),
  reply_to_message_id: z.string().uuid().nullable(),
  display_bubbles: z.array(z.string().min(1).max(280)).min(1).max(3),
  canonical_text: z.string().min(1),
  place_card: PlaceCardSchema.nullable(),
  vote_card: BoardVoteCardSchema.nullable().optional(),
  attachment: MessageAttachmentSchema.nullable().optional(),
  reactions: z.array(ReactionSchema),
  created_at: z.string().datetime(),
});
export type Message = z.infer<typeof MessageSchema>;

export const SearchMessagesQuerySchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  sender_id: z.string().trim().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
});
export type SearchMessagesQuery = z.infer<typeof SearchMessagesQuerySchema>;

export const SearchMessagesResponseSchema = z.object({
  messages: z.array(MessageSchema),
});
export type SearchMessagesResponse = z.infer<
  typeof SearchMessagesResponseSchema
>;

export const MemoryFactsSchema = z.object({
  preferences: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  recent_concerns: z
    .array(z.string().trim().min(1).max(200))
    .max(20)
    .default([]),
  personal_notes: z
    .array(z.string().trim().min(1).max(200))
    .max(20)
    .default([]),
  timeline_events: z
    .array(z.string().trim().min(1).max(200))
    .max(20)
    .default([]),
});
export type MemoryFacts = z.infer<typeof MemoryFactsSchema>;

export const RoomMemoryResponseSchema = z.object({
  room_id: z.string().uuid(),
  summary_text: z.string().max(4000),
  user_facts: MemoryFactsSchema,
  updated_at: z.string().datetime().nullable(),
});
export type RoomMemoryResponse = z.infer<typeof RoomMemoryResponseSchema>;

export const UpdateRoomMemoryRequestSchema = z.object({
  summary_text: z.string().trim().max(4000).default(""),
  user_facts: MemoryFactsSchema,
});
export type UpdateRoomMemoryRequest = z.infer<
  typeof UpdateRoomMemoryRequestSchema
>;

export const DeleteRoomMemoryResponseSchema = z.object({
  cleared: z.literal(true),
  room_id: z.string().uuid(),
});
export type DeleteRoomMemoryResponse = z.infer<
  typeof DeleteRoomMemoryResponseSchema
>;

export const GetMessagesQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type GetMessagesQuery = z.infer<typeof GetMessagesQuerySchema>;

export const GetMessagesResponseSchema = z.object({
  messages: z.array(MessageSchema),
  next_cursor: z.string().uuid().nullable(),
});
export type GetMessagesResponse = z.infer<typeof GetMessagesResponseSchema>;

export const LocationSyncRequestSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  timezone: z.string().trim().min(1).max(64).optional(),
});
export type LocationSyncRequest = z.infer<typeof LocationSyncRequestSchema>;

export const ReferencedPlaceIdSchema = z.enum(["p1", "p2", "p3", "p4", "p5"]);
export type ReferencedPlaceId = z.infer<typeof ReferencedPlaceIdSchema>;

export const SceneTurnSchema = z.object({
  speaker_id: PersonaIdSchema,
  reply_to_ref: z.string().nullable(),
  action: z.enum(["SPEAK", "REACT"]),
  bubbles: z.array(z.string().min(1).max(280)).max(3).optional(),
  emoji: z.string().max(8).optional(),
  referenced_place_id: ReferencedPlaceIdSchema.nullable().optional(),
  attach_place_card: z.boolean().default(false),
  maps_search_query: z.string().max(60).nullable().optional(),
});
export type SceneTurn = z.infer<typeof SceneTurnSchema>;

export const SceneOutputSchema = z.object({
  turns: z.array(SceneTurnSchema).max(5),
  silent_members: z.array(z.string()),
});
export type SceneOutput = z.infer<typeof SceneOutputSchema>;
