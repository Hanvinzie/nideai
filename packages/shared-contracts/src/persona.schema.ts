import { z } from "zod";

export const PersonaIdSchema = z.enum([
  "ai_raka",
  "ai_sari",
  "ai_bima",
  "ai_nadia",
  "ai_doni",
]);
export type PersonaId = z.infer<typeof PersonaIdSchema>;

export const TopicKeySchema = z.enum([
  "topik_berat",
  "karier_finansial",
  "curhat",
  "kuliner_lokal",
  "receh_santai",
]);
export type TopicKey = z.infer<typeof TopicKeySchema>;

const AffinityScoreSchema = z.number().min(0).max(1);

export const TopicAffinitySchema = z.object({
  topik_berat: AffinityScoreSchema,
  karier_finansial: AffinityScoreSchema,
  curhat: AffinityScoreSchema,
  kuliner_lokal: AffinityScoreSchema,
  receh_santai: AffinityScoreSchema,
});
export type TopicAffinity = z.infer<typeof TopicAffinitySchema>;

export const ChatStyleSchema = z.object({
  read_delay_ms: z.number().int().nonnegative(),
  typing_speed_cps: z.number().positive(),
  max_bubbles_per_turn: z.number().int().min(1).max(3).default(3),
  slang_level: z.enum(["low", "medium", "high"]),
  emoji_frequency: z.enum(["rare", "moderate", "frequent"]),
  lowercase_preference: z.boolean().default(true),
});
export type ChatStyle = z.infer<typeof ChatStyleSchema>;

export const PersonaConfigSchema = z.object({
  id: PersonaIdSchema,
  display_name: z.string().min(1).max(40),
  short_handle: z.string().min(1).max(20),
  role_label: z.string().min(1).max(60),
  avatar_color: z.string().min(1).max(32),
  avatar_url: z.string().url().nullable().optional(),
  bio: z.string().min(1).max(240),
  personality_prompt: z.string().min(1),
  topic_affinity: TopicAffinitySchema,
  chat_style: ChatStyleSchema,
});
export type PersonaConfig = z.infer<typeof PersonaConfigSchema>;

export const PersonaPublicSchema = PersonaConfigSchema.omit({
  personality_prompt: true,
});
export type PersonaPublic = z.infer<typeof PersonaPublicSchema>;
