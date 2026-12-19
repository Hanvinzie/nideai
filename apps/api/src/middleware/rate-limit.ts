import { randomUUID } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";
import type { Redis } from "ioredis";
import { redis as defaultRedis } from "../lib/redis.js";
import { AppError } from "../app.js";

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local max_requests = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window_ms)
local count = redis.call('ZCARD', key)

if count >= max_requests then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local reset_ms = window_ms
  if #oldest >= 2 then
    reset_ms = math.max(0, math.floor(tonumber(oldest[2]) + window_ms - now))
  end
  return {0, 0, reset_ms}
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window_ms)
local remaining = math.max(0, max_requests - count - 1)
return {1, remaining, window_ms}
`;

export type RateLimitOptions = {
  bucket: string;
  max: number;
  windowSec: number;
  identifier?: (c: Context) => string;
  redisClient?: Pick<Redis, "eval" | "status" | "connect">;
};

export function getClientIp(c: Context): string {
  const forwarded = c.req.header("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) {
      return first;
    }
  }
  const realIp = c.req.header("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }
  return "unknown";
}

function defaultIdentifier(c: Context): string {
  const auth = c.get("auth") as { userId?: string } | undefined;
  if (auth?.userId) {
    return auth.userId;
  }
  return getClientIp(c);
}

export function rateLimit(options: RateLimitOptions): MiddlewareHandler {
  const client = options.redisClient ?? defaultRedis;
  const resolveId = options.identifier ?? defaultIdentifier;
  const windowMs = options.windowSec * 1000;

  return async (c, next) => {
    const id = resolveId(c);
    const key = `rl:${options.bucket}:${id}`;
    const now = Date.now();
    const member = `${now}:${randomUUID()}`;

    let allowed = 1;
    let remaining = options.max;
    let resetMs = windowMs;

    try {
      if (client.status === "wait") {
        await client.connect();
      }
      const raw = (await client.eval(
        SLIDING_WINDOW_LUA,
        1,
        key,
        String(now),
        String(windowMs),
        String(options.max),
        member,
      )) as [number, number, number];

      allowed = Number(raw[0]);
      remaining = Number(raw[1]);
      resetMs = Number(raw[2]);
    } catch (err) {
      console.warn(`[rate-limit] redis unavailable for bucket=${options.bucket}:`, err);
      await next();
      return;
    }

    const retryAfterSec = Math.max(1, Math.ceil(resetMs / 1000));
    c.header("X-RateLimit-Limit", String(options.max));
    c.header("X-RateLimit-Remaining", String(remaining));
    c.header("X-RateLimit-Reset", String(Math.ceil((now + resetMs) / 1000)));

    if (allowed !== 1) {
      c.header("Retry-After", String(retryAfterSec));
      throw new AppError(
        429,
        "RATE_LIMITED",
        "Too many requests, please try again later",
      );
    }

    await next();
  };
}
