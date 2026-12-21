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
  reactions: z.array(ReactionSchema),
  created_at: z.string().datetime(),
});
export type Message = z.infer<typeof MessageSchema>;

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
