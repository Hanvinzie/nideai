import { PrismaClient } from "@prisma/client";
import { env } from "../config/env.js";

const globalForPrisma = globalThis as typeof globalThis & {
  __nideaiPrisma?: PrismaClient;
};

export const prisma =
  globalForPrisma.__nideaiPrisma ??
  new PrismaClient({
    log: env.APP_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (env.APP_ENV !== "production") {
  globalForPrisma.__nideaiPrisma = prisma;
}

export async function pingDatabase(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect();
}
