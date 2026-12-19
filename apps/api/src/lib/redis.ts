import { Redis } from "ioredis";
import { env } from "../config/env.js";

const globalForRedis = globalThis as typeof globalThis & {
  __nideaiRedis?: Redis;
};

function createRedisClient(): Redis {
  const client = new Redis(env.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: 2,
    connectTimeout: 5000,
    enableReadyCheck: true,
  });

  client.on("error", (error: Error) => {
    if (env.APP_ENV !== "production") {
      console.error("[redis] connection error:", error.message);
    }
  });

  return client;
}

export const redis = globalForRedis.__nideaiRedis ?? createRedisClient();

if (env.APP_ENV !== "production") {
  globalForRedis.__nideaiRedis = redis;
}

export async function pingRedis(): Promise<boolean> {
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    const response = await redis.ping();
    return response === "PONG";
  } catch {
    return false;
  }
}

export async function disconnectRedis(): Promise<void> {
  if (redis.status === "end") {
    return;
  }
  try {
    await redis.quit();
  } catch {
    redis.disconnect();
  }
}
