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
  agendas: z.array(z.string().max(200)).optional(),
});
export type BoardAgendaResponse = z.infer<typeof BoardAgendaResponseSchema>;

export const BoardAgendasUpdateRequestSchema = z.object({
  agendas: z.array(z.string().trim().min(1).max(200)).max(8),
});
export type BoardAgendasUpdateRequest = z.infer<
  typeof BoardAgendasUpdateRequestSchema
>;

export const BoardTimerActionSchema = z.enum([
  "start",
  "pause",
  "resume",
  "reset",
  "end",
]);
export type BoardTimerAction = z.infer<typeof BoardTimerActionSchema>;

export const BoardTimerControlRequestSchema = z.object({
  action: BoardTimerActionSchema,
});
export type BoardTimerControlRequest = z.infer<
  typeof BoardTimerControlRequestSchema
>;

export const BoardTimerControlResponseSchema = z.object({
  room_id: z.string().uuid(),
  phase: BoardMeetingPhaseSchema,
  timer_started_at: z.number().int().nullable(),
  timer_elapsed_ms: z.number().int().nonnegative(),
  timer_running: z.boolean(),
});
export type BoardTimerControlResponse = z.infer<
  typeof BoardTimerControlResponseSchema
>;

export const BoardVoteStanceSchema = z.enum([
  "approve",
  "conditional",
  "reject",
]);
export type BoardVoteStance = z.infer<typeof BoardVoteStanceSchema>;

export const BoardVoteEntrySchema = z.object({
  role_id: BoardSelectableRoleIdSchema,
  speaker_name: z.string().min(1).max(80),
  stance: BoardVoteStanceSchema,
  reason: z.string().min(1).max(280),
});
export type BoardVoteEntry = z.infer<typeof BoardVoteEntrySchema>;

export const BoardVoteCardSchema = z.object({
  topic: z.string().min(1).max(300),
  summary: z.string().min(1).max(400),
  counts: z.object({
    approve: z.number().int().nonnegative(),
    conditional: z.number().int().nonnegative(),
    reject: z.number().int().nonnegative(),
  }),
  votes: z.array(BoardVoteEntrySchema).min(1).max(8),
  created_at: z.string().datetime(),
});
export type BoardVoteCard = z.infer<typeof BoardVoteCardSchema>;

export const BoardVoteRequestSchema = z.object({
  topic: z.string().trim().max(300).optional(),
});
export type BoardVoteRequest = z.infer<typeof BoardVoteRequestSchema>;

export const BoardVoteResponseSchema = z.object({
  room_id: z.string().uuid(),
  message_id: z.string().uuid(),
  vote_card: BoardVoteCardSchema,
  created_at: z.string().datetime(),
});
export type BoardVoteResponse = z.infer<typeof BoardVoteResponseSchema>;

export const BoardStopResponseSchema = z.object({
  room_id: z.string().uuid(),
  stopped: z.boolean(),
});
export type BoardStopResponse = z.infer<typeof BoardStopResponseSchema>;

export const BoardMinutesResponseSchema = z.object({
  room_id: z.string().uuid(),
  message_id: z.string().uuid(),
  markdown: z.string().min(1),
  agenda: z.string().max(500).optional(),
  created_at: z.string().datetime(),
});
export type BoardMinutesResponse = z.infer<typeof BoardMinutesResponseSchema>;

export const BoardMinutesArchiveItemSchema = z.object({
  message_id: z.string().uuid(),
  markdown: z.string().min(1),
  agenda: z.string().max(500),
  created_at: z.string().datetime(),
});
export type BoardMinutesArchiveItem = z.infer<
  typeof BoardMinutesArchiveItemSchema
>;

export const BoardMinutesListResponseSchema = z.object({
  room_id: z.string().uuid(),
  items: z.array(BoardMinutesArchiveItemSchema),
});
export type BoardMinutesListResponse = z.infer<
  typeof BoardMinutesListResponseSchema
>;

export const CreateRoomRequestSchema = z.object({
  name: z.string().trim().min(1).max(100),
  agenda: z.string().trim().max(500).optional(),
  agendas: z.array(z.string().trim().min(1).max(200)).max(8).optional(),
});
export type CreateRoomRequest = z.infer<typeof CreateRoomRequestSchema>;

export const UpdateRoomRequestSchema = z.object({
  name: z.string().trim().min(1).max(100),
});
export type UpdateRoomRequest = z.infer<typeof UpdateRoomRequestSchema>;

export const DeleteRoomResponseSchema = z.object({
  deleted: z.literal(true),
  room_id: z.string().uuid(),
});
export type DeleteRoomResponse = z.infer<typeof DeleteRoomResponseSchema>;
