import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import { env } from "../config/env.js";

const secretKey = new TextEncoder().encode(env.JWT_SECRET);

export const TokenAccountTypeSchema = z.enum(["dev", "guest", "registered"]);
export type TokenAccountType = z.infer<typeof TokenAccountTypeSchema>;

const VerifiedClaimsSchema = z.object({
  sub: z.string().uuid(),
  account_type: TokenAccountTypeSchema,
  sid: z.string().uuid().optional(),
});

export interface AccessTokenInput {
  userId: string;
  accountType: TokenAccountType;
  sessionId?: string;
}

export interface SignedAccessToken {
  token: string;
  expiresIn: number;
}

export interface VerifiedAccessToken {
  userId: string;
  accountType: TokenAccountType;
  sessionId: string | null;
}

export async function signAccessToken(
  input: AccessTokenInput,
): Promise<SignedAccessToken> {
  const claims: { account_type: TokenAccountType; sid?: string } = {
    account_type: input.accountType,
  };
  if (input.sessionId) {
    claims.sid = input.sessionId;
  }

  const token = await new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(input.userId)
    .setIssuedAt()
    .setExpirationTime(`${env.JWT_ACCESS_TTL_SEC}s`)
    .sign(secretKey);

  return {
    token,
    expiresIn: env.JWT_ACCESS_TTL_SEC,
  };
}

export async function verifyAccessToken(
  token: string,
): Promise<VerifiedAccessToken> {
  const { payload } = await jwtVerify(token, secretKey, {
    algorithms: ["HS256"],
  });

  const parsed = VerifiedClaimsSchema.parse(payload);
  return {
    userId: parsed.sub,
    accountType: parsed.account_type,
    sessionId: parsed.sid ?? null,
  };
}
