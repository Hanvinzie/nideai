import { z } from "zod";

const booleanStringSchema = z
  .enum(["true", "false"])
  .default("true")
  .transform((value) => value === "true");

const optionalTrimmedString = z
  .string()
  .optional()
  .default("")
  .transform((value) => {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  });

const corsOriginsSchema = z
  .string()
  .min(1, "CORS_ALLOWED_ORIGINS is required")
  .transform((raw) =>
    raw
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0),
  )
  .refine((origins) => origins.length > 0, {
    message: "CORS_ALLOWED_ORIGINS must contain at least one origin",
  })
  .refine((origins) => !origins.includes("*"), {
    message: "CORS_ALLOWED_ORIGINS must not contain wildcard '*'",
  })
  .refine(
    (origins) =>
      origins.every((origin) => {
        try {
          const parsed = new URL(origin);
          return parsed.protocol === "http:" || parsed.protocol === "https:";
        } catch {
          return false;
        }
      }),
    {
      message: "Each entry in CORS_ALLOWED_ORIGINS must be a valid http/https URL",
    },
  );

export const EnvSchema = z.object({
  APP_ENV: z.enum(["development", "staging", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  AUTH_MODE: z.enum(["dev_bypass", "guest", "jwt"]).default("dev_bypass"),
  ALLOW_GUEST_UPGRADE: booleanStringSchema,
  DEV_DEFAULT_USER_ID: z
    .string()
    .uuid()
    .default("00000000-0000-4000-8000-000000000001"),

  DATABASE_URL: z.string().url("DATABASE_URL must be a valid URL"),
  DIRECT_URL: z.string().url("DIRECT_URL must be a valid URL"),
  REDIS_URL: z.string().url("REDIS_URL must be a valid URL"),

  JWT_SECRET: z
    .string()
    .min(32, "JWT_SECRET must be at least 32 characters long"),
  JWT_ACCESS_TTL_SEC: z.coerce.number().int().positive().default(900),
  REFRESH_TTL_GUEST_DAYS: z.coerce.number().int().positive().default(14),
  REFRESH_TTL_REGISTERED_DAYS: z.coerce.number().int().positive().default(30),
  CORS_ALLOWED_ORIGINS: corsOriginsSchema,
  COOKIE_DOMAIN: optionalTrimmedString,

  GOOGLE_CLIENT_ID: optionalTrimmedString,
  GOOGLE_CLIENT_SECRET: optionalTrimmedString,
  GOOGLE_REDIRECT_URI: optionalTrimmedString,
  FRONTEND_AUTH_CALLBACK_URL: optionalTrimmedString,

  GEMINI_API_KEY: optionalTrimmedString,
  GEMINI_MODEL: z.string().min(1).default("gemini-2.5-flash-lite"),
  GOOGLE_PLACES_API_KEY: z
    .string()
    .optional()
    .default("")
    .transform((value) => value.trim()),

  CONTEXT_MESSAGE_LIMIT: z.coerce.number().int().min(2).max(50).default(24),
  CONTEXT_MAX_CHARS_PER_MSG: z.coerce.number().int().min(50).max(2000).default(450),
  ROOM_MAX_MESSAGES: z.coerce.number().int().min(30).max(5000).default(200),
  MESSAGE_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  GUEST_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(14),
  TOKEN_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(7),
  CLEANUP_INTERVAL_SEC: z.coerce.number().int().min(60).max(604800).default(43200),
  CLEANUP_SECRET: z
    .string()
    .optional()
    .default("")
    .transform((value) => value.trim()),
});

export type Env = z.infer<typeof EnvSchema>;

export function parseEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `- ${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  return parsed.data;
}

export const env: Env = parseEnv(process.env);
