import { z } from "zod";
import { RoomSummarySchema } from "./board.schema.js";
import { PersonaPublicSchema } from "./persona.schema.js";

export const AuthModeSchema = z.enum([
  "dev_bypass",
  "guest_allowed",
  "auth_required",
]);
export type AuthMode = z.infer<typeof AuthModeSchema>;

export const AccountTypeSchema = z.enum(["guest", "registered"]);
export type AccountType = z.infer<typeof AccountTypeSchema>;

export const ErrorCodeSchema = z.enum([
  "BAD_REQUEST",
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "INVALID_CREDENTIALS",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "EMAIL_ALREADY_EXISTS",
  "TOKEN_EXPIRED",
  "TOKEN_REUSE_DETECTED",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
  "SERVICE_UNAVAILABLE",
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ApiErrorDetailSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string().min(1),
  request_id: z.string().min(1),
});
export type ApiErrorDetail = z.infer<typeof ApiErrorDetailSchema>;

export const ApiErrorResponseSchema = z.object({
  error: ApiErrorDetailSchema,
});
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

export function createApiSuccessSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.object({
    data: dataSchema,
  });
}

export type ApiSuccessResponse<T> = {
  data: T;
};

export const UserPublicSchema = z.object({
  id: z.string().uuid(),
  account_type: AccountTypeSchema,
  email: z.string().email().nullable(),
  display_name: z.string().min(1).max(60),
  avatar_url: z.string().url().nullable().optional(),
  created_at: z.string().datetime(),
});
export type UserPublic = z.infer<typeof UserPublicSchema>;

export const GuestAuthRequestSchema = z.object({
  display_name: z.string().trim().min(1).max(60).optional(),
});
export type GuestAuthRequest = z.infer<typeof GuestAuthRequestSchema>;

export const RegisterRequestSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
  display_name: z.string().trim().min(1).max(60),
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const ClaimGuestRequestSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
  display_name: z.string().trim().min(1).max(60).optional(),
});
export type ClaimGuestRequest = z.infer<typeof ClaimGuestRequestSchema>;

export const OAuthExchangeRequestSchema = z.object({
  code: z.string().min(1),
});
export type OAuthExchangeRequest = z.infer<typeof OAuthExchangeRequestSchema>;

export const RefreshTokenRequestSchema = z.object({
  refresh_token: z.string().min(1).optional(),
});
export type RefreshTokenRequest = z.infer<typeof RefreshTokenRequestSchema>;

export const LogoutQuerySchema = z.object({
  all_devices: z.coerce.boolean().optional(),
});
export type LogoutQuery = z.infer<typeof LogoutQuerySchema>;

export const AuthTokensResponseSchema = z.object({
  user: UserPublicSchema,
  access_token: z.string().min(1),
  expires_in: z.number().int().positive(),
  refresh_token: z.string().min(1).optional(),
  refresh_expires_in: z.number().int().positive().optional(),
  default_room_id: z.string().uuid().optional(),
});
export type AuthTokensResponse = z.infer<typeof AuthTokensResponseSchema>;

export const WsTicketResponseSchema = z.object({
  ticket: z.string().min(1),
  expires_in: z.number().int().positive(),
});
export type WsTicketResponse = z.infer<typeof WsTicketResponseSchema>;

export const BootstrapFeaturesSchema = z.object({
  google_oauth_enabled: z.boolean(),
  guest_login_enabled: z.boolean(),
  location_enabled: z.boolean(),
});
export type BootstrapFeatures = z.infer<typeof BootstrapFeaturesSchema>;

export const BootstrapResponseSchema = z.object({
  auth_mode: AuthModeSchema,
  features: BootstrapFeaturesSchema,
  user: UserPublicSchema.nullable(),
  default_room_id: z.string().uuid().nullable(),
  rooms: z.array(RoomSummarySchema).optional(),
  personas: z.array(PersonaPublicSchema),
});
export type BootstrapResponse = z.infer<typeof BootstrapResponseSchema>;

export const HealthCheckResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  postgres: z.enum(["up", "down"]),
  redis: z.enum(["up", "down"]),
});
export type HealthCheckResponse = z.infer<typeof HealthCheckResponseSchema>;
