import { GoogleGenAI, Type, type Schema } from "@google/genai";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { env } from "../../config/env.js";
import { PERSONAS } from "../../config/personas.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { maybeRunMaintenanceAsync } from "../maintenance/cleanup.service.js";

export const MEMORY_COMPACT_BATCH_SIZE = 15;
export const MEMORY_SUMMARY_MAX_WORDS = 320;
const COMPACT_LOCK_TTL_SEC = 60;

const CompactionOutputSchema = z.object({
  summary_text: z.string().min(1),
  user_facts: z.record(z.string(), z.unknown()).default({}),
});

const COMPACTION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    summary_text: { type: Type.STRING },
    user_facts: {
      type: Type.OBJECT,
      properties: {
        preferences: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        recent_concerns: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        personal_notes: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        timeline_events: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
    },
  },
  required: ["summary_text", "user_facts"],
};

export function truncateToMaxWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) {
    return words.join(" ");
  }
  return words.slice(0, maxWords).join(" ");
}

function compactLockKey(roomId: string): string {
  return `memory:compact:lock:${roomId}`;
}

export async function compactRoomMemoryIfNeeded(roomId: string): Promise<boolean> {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return false;
  }

  const existingSummary = await prisma.memorySummary.findUnique({
    where: { roomId },
  });

  let afterDate: Date | null = null;
  if (existingSummary?.coveredUntilMsgId) {
    const coveredMessage = await prisma.message.findUnique({
      where: { id: existingSummary.coveredUntilMsgId },
      select: { createdAt: true },
    });
    if (coveredMessage) {
      afterDate = coveredMessage.createdAt;
    }
  }

  const newMessageCount = await prisma.message.count({
    where: {
      roomId,
      ...(afterDate ? { createdAt: { gt: afterDate } } : {}),
    },
  });

  if (newMessageCount < MEMORY_COMPACT_BATCH_SIZE) {
    return false;
  }

  if (redis.status === "wait") {
    await redis.connect();
  }
  const lockAcquired = await redis.set(
    compactLockKey(roomId),
    "1",
    "EX",
    COMPACT_LOCK_TTL_SEC,
    "NX",
  );
  if (lockAcquired !== "OK") {
    return false;
  }

  try {
    const messagesToCompact = await prisma.message.findMany({
      where: {
        roomId,
        ...(afterDate ? { createdAt: { gt: afterDate } } : {}),
      },
      orderBy: { createdAt: "asc" },
      take: 30,
      select: {
        id: true,
        senderType: true,
        senderId: true,
        canonicalText: true,
        createdAt: true,
      },
    });

    if (messagesToCompact.length < MEMORY_COMPACT_BATCH_SIZE) {
      return false;
    }

    const nameMap = new Map(PERSONAS.map((p) => [p.id as string, p.display_name]));
    const formattedMessages = messagesToCompact
      .map((m) => {
        const speaker =
          m.senderType === "user"
            ? "User"
            : nameMap.get(m.senderId) ?? m.senderId;
        const isoTime = m.createdAt.toISOString().slice(0, 16).replace("T", " ");
        return `[${isoTime} UTC] ${speaker}: ${m.canonicalText}`;
      })
      .join("\n");

    const prompt = [
      `Ringkas percakapan grup ini menjadi rolling summary Bahasa Indonesia yang padat (MAKSIMAL ${MEMORY_SUMMARY_MAX_WORDS} kata).`,
      "Sertakan pula fakta penting tentang user (preferensi makanan, pekerjaan/topik yang dikhawatirkan, catatan personal, serta `timeline_events` yang memuat kejadian/jadwal/rencana beserta tanggal atau waktunya).",
      "PENTING soal koreksi: jika user mengoreksi fakta/pernyataan lama yang salah, WAJIB ganti/hapus fakta lama dengan koreksi terbaru dari user agar AI tidak mengulang kesalahan yang sama.",
      "Catatan nama panggilan: catat panggilan user hanya jika berupa panggilan 3-4 huruf yang natural (contoh: Vincent -> Vin, bukan Vince) atau memang diminta langsung oleh user; jangan mengunci potongan janggal 5 huruf dari pesan lama.",
      "",
      "Ringkasan sebelumnya:",
      existingSummary?.summaryText || "(belum ada)",
      "",
      "Fakta user sebelumnya:",
      JSON.stringify(existingSummary?.userFactsJson ?? {}),
      "",
      "Pesan baru:",
      formattedMessages,
    ].join("\n");

    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: env.GEMINI_MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: COMPACTION_SCHEMA,
        temperature: 0.3,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      return false;
    }

    const parsed = CompactionOutputSchema.safeParse(JSON.parse(rawText));
    if (!parsed.success) {
      return false;
    }

    const summaryText = truncateToMaxWords(
      parsed.data.summary_text,
      MEMORY_SUMMARY_MAX_WORDS,
    );
    const existingFacts =
      existingSummary?.userFactsJson &&
      typeof existingSummary.userFactsJson === "object" &&
      !Array.isArray(existingSummary.userFactsJson)
        ? (existingSummary.userFactsJson as Record<string, unknown>)
        : {};
    const mergedFacts: Record<string, unknown> = {
      ...existingFacts,
      ...parsed.data.user_facts,
    };

    const lastCompactedMsg = messagesToCompact[messagesToCompact.length - 1];
    if (!lastCompactedMsg) {
      return false;
    }

    await prisma.memorySummary.upsert({
      where: { roomId },
      update: {
        summaryText,
        userFactsJson: mergedFacts as Prisma.InputJsonValue,
        coveredUntilMsgId: lastCompactedMsg.id,
      },
      create: {
        roomId,
        summaryText,
        userFactsJson: mergedFacts as Prisma.InputJsonValue,
        coveredUntilMsgId: lastCompactedMsg.id,
      },
    });

    void maybeRunMaintenanceAsync();
    return true;
  } finally {
    await redis.del(compactLockKey(roomId)).catch(() => undefined);
  }
}

export function triggerMemoryCompaction(roomId: string): void {
  void compactRoomMemoryIfNeeded(roomId).catch((error: unknown) => {
    console.error("[orchestrator] background memory compaction failed:", error);
  });
}
