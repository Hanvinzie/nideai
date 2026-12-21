import { z } from "zod";
import { PersonaIdSchema } from "./persona.schema.js";

export const RoomTypeSchema = z.enum(["board_meeting", "tongkrongan"]);
export type RoomType = z.infer<typeof RoomTypeSchema>;

export const BoardMeetingPhaseSchema = z.enum([
  "planning",
  "in_progress",
  "paused",
  "ended",
]);
export type BoardMeetingPhase = z.infer<typeof BoardMeetingPhaseSchema>;

export const BoardRoleIdSchema = z.enum([
  "chairman",
  "moderator",
  "ceo",
  "cmo",
  "cto",
  "cfo",
  "ciso",
  "coo",
  "secretary",
]);
export type BoardRoleId = z.infer<typeof BoardRoleIdSchema>;

export const BoardAiRoleIdSchema = z.enum([
  "moderator",
  "ceo",
  "cmo",
  "cto",
  "cfo",
  "ciso",
  "coo",
  "secretary",
]);
export type BoardAiRoleId = z.infer<typeof BoardAiRoleIdSchema>;

export const BoardSelectableRoleIdSchema = z.enum([
  "ceo",
  "cmo",
  "cto",
  "cfo",
  "ciso",
  "coo",
  "secretary",
]);
export type BoardSelectableRoleId = z.infer<typeof BoardSelectableRoleIdSchema>;

export const AnySpeakerIdSchema = z.union([PersonaIdSchema, BoardRoleIdSchema]);
export type AnySpeakerId = z.infer<typeof AnySpeakerIdSchema>;

export const RoomSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(100),
  type: RoomTypeSchema,
  agenda: z.string().max(500).default(""),
  agendas: z.array(z.string().max(200)).optional(),
  phase: BoardMeetingPhaseSchema.optional(),
  timer_started_at: z.number().int().nullable().optional(),
  timer_elapsed_ms: z.number().int().nonnegative().optional(),
  timer_running: z.boolean().optional(),
  last_message_at: z.string().datetime(),
  last_message_preview: z.string().max(280).nullable().optional(),
  unread_count: z.number().int().nonnegative().default(0),
  current_rebuttal_round: z.number().int().nonnegative().default(0),
  max_rebuttal_rounds: z.number().int().nonnegative().default(2),
});
export type RoomSummary = z.infer<typeof RoomSummarySchema>;

export const BoardAgendaRequestSchema = z.object({
  agenda: z.string().trim().max(500),
});
export type BoardAgendaRequest = z.infer<typeof BoardAgendaRequestSchema>;

export const BoardAgendaResponseSchema = z.object({
  room_id: z.string().uuid(),
  agenda: z.string().max(500),
});
export type BoardAgendaResponse = z.infer<typeof BoardAgendaResponseSchema>;

export const BoardStopResponseSchema = z.object({
  room_id: z.string().uuid(),
  stopped: z.boolean(),
});
export type BoardStopResponse = z.infer<typeof BoardStopResponseSchema>;

export const BoardMinutesResponseSchema = z.object({
  room_id: z.string().uuid(),
  message_id: z.string().uuid(),
  markdown: z.string().min(1),
  created_at: z.string().datetime(),
});
export type BoardMinutesResponse = z.infer<typeof BoardMinutesResponseSchema>;
