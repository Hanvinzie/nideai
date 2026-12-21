import { randomUUID } from "node:crypto";
import { GoogleGenAI, Type, type Schema } from "@google/genai";
import { Prisma } from "@prisma/client";
import type {
  BoardAiRoleId,
  BoardRoleId,
  BoardSelectableRoleId,
  WsServerEvent,
} from "@app/shared-contracts";
import {
  BOARD_PERSONAS,
  BOARD_SELECTABLE_ROLE_IDS,
  getBoardPersona,
  getBoardSpeakerName,
} from "../config/boardPersonas.js";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { redis } from "../lib/redis.js";

export type BoardSelectionMode = "initial" | "rebuttal";

export interface BoardMessage {
  id: string;
  roomId: string;
  senderId: BoardRoleId | string;
  senderName: string;
  content: string;
  timestamp: number;
  isStreaming?: boolean;
}

export interface BoardRoomRuntime {
  roomId: string;
  agenda: string;
  messages: BoardMessage[];
  isProcessing: boolean;
  currentRebuttalRound: number;
  maxRebuttalRounds: number;
  activeSpeakers: BoardRoleId[];
  abortController: AbortController | null;
  activeWaveId: string | null;
  emit: (event: WsServerEvent) => void;
}

export interface BoardLlmSelectorClient {
  generateJsonArray(params: {
    systemInstruction: string;
    userPrompt: string;
    model: string;
    signal?: AbortSignal;
  }): Promise<string>;
}

export interface BoardLlmStreamClient {
  streamText(params: {
    systemInstruction: string;
    userPrompt: string;
    model: string;
    signal: AbortSignal;
    onChunk: (delta: string) => void;
  }): Promise<string>;
}

export const BOARD_MEETING_ROOM_TITLE = "Board Meeting";
export const DEFAULT_MAX_REBUTTAL_ROUNDS = 2;
export const BOARD_INITIAL_READ_DELAY_MS = 1200;
export const BOARD_INTER_SPEAKER_DELAY_MS = 2800;
export const BOARD_PRE_MODERATOR_DELAY_MS = 2400;
const BOARD_AGENDA_REDIS_PREFIX = "board:agenda:";
const VALID_SELECTABLE_SET = new Set<string>(BOARD_SELECTABLE_ROLE_IDS);

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Strips markdown bold/italic markers, headings, and explicit control headers
 * so normal board meeting replies read like plain natural chat text.
 */
export function sanitizeBoardChatText(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) =>
      line
        // Remove leading markdown headings (#, ##, ###)
        .replace(/^\s*#{1,6}\s+/, "")
        // Remove explicit control/meta headers at start of line (supports **Label:** and **Label**:)
        .replace(
          /^\s*[*_]{0,2}(?:agenda(?:\s+rapat)?|hak\s+veto|veto\s*\/\s*stop|stop|ringkasan|keputusan)\s*[*_]{0,2}\s*:\s*[*_]{0,2}\s*/i,
          "",
        )
        // Strip leading markdown bullet symbols
        .replace(/^\s*[-*•]\s+/, ""),
    )
    .join("\n")
    // Strip markdown bold/italic emphasis markers and stray asterisks
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?;:]|$)/g, "$1$2")
    .replace(/\*/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

const INITIAL_SPEAKER_SYSTEM_PROMPT =
  "Analisis pesan terbaru Chairman/agenda rapat. Pilih MINIMAL 1 dan MAKSIMAL 2 peran yang PALING relevan untuk memberi pendapat awal dari daftar: ['ceo', 'cmo', 'cto', 'cfo', 'ciso', 'coo', 'secretary']. Jika Chairman meminta rangkuman/penilaian general, wajib sertakan 'ceo'. Jika Chairman meminta notulen, wajib sertakan 'secretary'. Kembalikan HANYA array JSON berisi 1-2 ID peran.";

const REBUTTAL_SPEAKER_SYSTEM_PROMPT =
  "Analisis pendapat terakhir di rapat. Pilih 1 atau MAKSIMAL 2 peran lain (selain pembicara terakhir dan selain 'moderator') yang paling relevan untuk menimpali, mengkritisi, atau melengkapi argumen tersebut dari sudut pandang bidangnya. Jika diskusi dirasa sudah cukup dan tidak ada sudut pandang baru yang penting, kembalikan array kosong []. Kembalikan HANYA array JSON.";

const SPEAKER_ARRAY_SCHEMA: Schema = {
  type: Type.ARRAY,
  items: {
    type: Type.STRING,
    enum: [...BOARD_SELECTABLE_ROLE_IDS],
  },
};

const boardRooms = new Map<string, BoardRoomRuntime>();

function noopEmit(_event: WsServerEvent): void {
  // no-op fallback emitter
}

function getAgendaRedisKey(roomId: string): string {
  return `${BOARD_AGENDA_REDIS_PREFIX}${roomId}`;
}

export function getOrCreateBoardRoom(
  roomId: string,
  emit?: (event: WsServerEvent) => void,
): BoardRoomRuntime {
  let room = boardRooms.get(roomId);
  if (!room) {
    room = {
      roomId,
      agenda: "",
      messages: [],
      isProcessing: false,
      currentRebuttalRound: 0,
      maxRebuttalRounds: DEFAULT_MAX_REBUTTAL_ROUNDS,
      activeSpeakers: [],
      abortController: null,
      activeWaveId: null,
      emit: emit ?? noopEmit,
    };
    boardRooms.set(roomId, room);
  } else if (emit) {
    room.emit = emit;
  }
  return room;
}

export function getBoardRoomRuntime(roomId: string): BoardRoomRuntime | undefined {
  return boardRooms.get(roomId);
}

export function removeBoardRoomRuntime(roomId: string): void {
  const existing = boardRooms.get(roomId);
  if (existing?.abortController) {
    existing.abortController.abort();
  }
  boardRooms.delete(roomId);
}

export function emitBoardState(room: BoardRoomRuntime): void {
  room.emit({
    type: "board.state",
    payload: {
      room_id: room.roomId,
      is_processing: room.isProcessing,
      current_rebuttal_round: room.currentRebuttalRound,
      max_rebuttal_rounds: room.maxRebuttalRounds,
      active_speakers: [...room.activeSpeakers],
      agenda: room.agenda,
    },
  });
}

export async function loadBoardAgenda(roomId: string): Promise<string> {
  const cached = boardRooms.get(roomId)?.agenda;
  if (cached !== undefined && cached.length > 0) {
    return cached;
  }
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    const stored = await redis.get(getAgendaRedisKey(roomId));
    return stored ?? cached ?? "";
  } catch {
    return cached ?? "";
  }
}

export async function setBoardAgenda(
  roomId: string,
  agenda: string,
): Promise<string> {
  const trimmed = agenda.trim().slice(0, 500);
  const room = getOrCreateBoardRoom(roomId);
  room.agenda = trimmed;

  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    await redis.set(getAgendaRedisKey(roomId), trimmed);
  } catch {
    // Keep in-memory state if Redis is temporarily unavailable
  }

  emitBoardState(room);
  return trimmed;
}

export async function hydrateBoardRoomFromDb(
  roomId: string,
  emit?: (event: WsServerEvent) => void,
): Promise<BoardRoomRuntime> {
  const room = getOrCreateBoardRoom(roomId, emit);
  if (room.messages.length === 0) {
    const [recentRows, savedAgenda] = await Promise.all([
      prisma.message.findMany({
        where: { roomId },
        orderBy: { createdAt: "desc" },
        take: 24,
        select: {
          id: true,
          roomId: true,
          senderType: true,
          senderId: true,
          canonicalText: true,
          createdAt: true,
        },
      }),
      loadBoardAgenda(roomId),
    ]);

    room.messages = recentRows.reverse().map((row) => ({
      id: row.id,
      roomId: row.roomId,
      senderId: row.senderType === "user" ? "chairman" : row.senderId,
      senderName:
        row.senderType === "user"
          ? "Chairman"
          : getBoardSpeakerName(row.senderId),
      content: row.canonicalText,
      timestamp: row.createdAt.getTime(),
      isStreaming: false,
    }));
    if (!room.agenda && savedAgenda) {
      room.agenda = savedAgenda;
    }
  }
  return room;
}

export function appendBoardMessage(roomId: string, message: BoardMessage): void {
  const room = getOrCreateBoardRoom(roomId);
  if (!room.messages.some((m) => m.id === message.id)) {
    room.messages.push(message);
    if (room.messages.length > 60) {
      room.messages = room.messages.slice(-60);
    }
  }
}

function extractJsonText(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith("```")) {
    return trimmed;
  }
  return trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

export function createGeminiSelectorClient(
  apiKey: string | undefined = env.GEMINI_API_KEY,
): BoardLlmSelectorClient | null {
  const trimmedKey = apiKey?.trim();
  if (!trimmedKey) {
    return null;
  }

  const ai = new GoogleGenAI({ apiKey: trimmedKey });

  return {
    async generateJsonArray({ systemInstruction, userPrompt, model, signal }) {
      const response = await ai.models.generateContent({
        model,
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: SPEAKER_ARRAY_SCHEMA,
          temperature: 0.2,
          maxOutputTokens: 64,
          abortSignal: signal,
        },
      });
      return response.text ?? "";
    },
  };
}

export function createGeminiStreamClient(
  apiKey: string | undefined = env.GEMINI_API_KEY,
): BoardLlmStreamClient | null {
  const trimmedKey = apiKey?.trim();
  if (!trimmedKey) {
    return null;
  }

  const ai = new GoogleGenAI({ apiKey: trimmedKey });

  return {
    async streamText({ systemInstruction, userPrompt, model, signal, onChunk }) {
      const stream = await ai.models.generateContentStream({
        model,
        contents: userPrompt,
        config: {
          systemInstruction,
          temperature: 0.65,
          abortSignal: signal,
        },
      });

      let fullText = "";
      for await (const chunk of stream) {
        if (signal.aborted) {
          break;
        }
        const delta = chunk.text ?? "";
        if (delta.length > 0) {
          fullText += delta;
          onChunk(delta);
        }
      }
      return fullText;
    },
  };
}

function formatHistoryForPrompt(
  history: readonly BoardMessage[],
  maxMessages = 14,
): string {
  const recent = history.slice(-maxMessages);
  if (recent.length === 0) {
    return "(Belum ada riwayat pesan)";
  }
  return recent
    .map((m) => `[${m.senderId}] ${m.senderName}: ${m.content.trim()}`)
    .join("\n");
}

export function normalizeSelectedSpeakers(
  parsed: unknown,
  mode: BoardSelectionMode,
  excludeLastSpeaker?: BoardRoleId,
): BoardAiRoleId[] {
  const fallback: BoardAiRoleId[] = mode === "initial" ? ["ceo"] : [];
  if (!Array.isArray(parsed)) {
    return fallback;
  }

  const unique: BoardSelectableRoleId[] = [];
  const seen = new Set<string>();

  for (const item of parsed) {
    if (typeof item !== "string") {
      continue;
    }
    const normalized = item.trim().toLowerCase();
    // Never auto-select moderator or chairman; exclude last speaker on rebuttal
    if (normalized === "moderator" || normalized === "chairman") {
      continue;
    }
    if (
      mode === "rebuttal" &&
      excludeLastSpeaker &&
      normalized === excludeLastSpeaker
    ) {
      continue;
    }
    if (!VALID_SELECTABLE_SET.has(normalized) || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    unique.push(normalized as BoardSelectableRoleId);
    if (unique.length >= 2) {
      break;
    }
  }

  if (unique.length === 0 && mode === "initial") {
    return ["ceo"];
  }

  return unique.slice(0, 2);
}

export type SelectRelevantSpeakersOptions = {
  client?: BoardLlmSelectorClient | null;
  model?: string;
  signal?: AbortSignal;
};

export async function selectRelevantSpeakers(
  agenda: string,
  history: BoardMessage[],
  mode: BoardSelectionMode,
  excludeLastSpeaker?: BoardRoleId,
  options: SelectRelevantSpeakersOptions = {},
): Promise<BoardAiRoleId[]> {
  const fallback: BoardAiRoleId[] = mode === "initial" ? ["ceo"] : [];
  const client =
    options.client !== undefined
      ? options.client
      : createGeminiSelectorClient();

  if (!client) {
    return fallback;
  }

  const model = options.model ?? env.GEMINI_MODEL;
  const systemInstruction =
    mode === "initial"
      ? INITIAL_SPEAKER_SYSTEM_PROMPT
      : REBUTTAL_SPEAKER_SYSTEM_PROMPT;

  const userPromptParts = [
    `Agenda Rapat: ${agenda.trim() || "(Tidak ditetapkan)"}`,
    "",
    "Riwayat Diskusi Terbaru:",
    formatHistoryForPrompt(history, 8),
  ];

  if (mode === "rebuttal" && excludeLastSpeaker) {
    userPromptParts.push(
      "",
      `Pembicara terakhir yang TIDAK boleh dipilih kembali: ${excludeLastSpeaker}`,
    );
  }

  let rawResponse: string;
  try {
    rawResponse = await client.generateJsonArray({
      systemInstruction,
      userPrompt: userPromptParts.join("\n"),
      model,
      signal: options.signal,
    });
  } catch {
    return fallback;
  }

  try {
    const parsed: unknown = JSON.parse(extractJsonText(rawResponse));
    return normalizeSelectedSpeakers(parsed, mode, excludeLastSpeaker);
  } catch {
    return fallback;
  }
}

export type BoardCycleDeps = {
  selectorClient?: BoardLlmSelectorClient | null;
  streamClient?: BoardLlmStreamClient | null;
  model?: string;
  persistMessage?: (msg: BoardMessage) => Promise<void>;
  selectSpeakersFn?: typeof selectRelevantSpeakers;
  sleepFn?: (ms: number, signal: AbortSignal) => Promise<void>;
};

async function defaultPersistBoardMessage(msg: BoardMessage): Promise<void> {
  const createdAt = new Date(msg.timestamp);
  const preview = msg.content.trim().slice(0, 280) || " ";

  await prisma.message.create({
    data: {
      id: msg.id,
      roomId: msg.roomId,
      senderType: "ai",
      senderId: msg.senderId,
      modality: "chat",
      displayBubbles: [preview] as Prisma.InputJsonValue,
      canonicalText: msg.content,
      reactions: [] as Prisma.InputJsonValue,
      createdAt,
    },
  });

  await prisma.room.update({
    where: { id: msg.roomId },
    data: { lastMessageAt: createdAt },
  });
}

async function generateSingleAiTurn(
  roomId: string,
  speakerId: BoardAiRoleId,
  internalDirective: string,
  signal: AbortSignal,
  deps: BoardCycleDeps = {},
  options: { preserveMarkdown?: boolean } = {},
): Promise<BoardMessage | null> {
  if (signal.aborted) {
    return null;
  }

  const preserveMarkdown = options.preserveMarkdown ?? false;
  const room = getOrCreateBoardRoom(roomId);
  const persona = getBoardPersona(speakerId);
  const waveId = room.activeWaveId ?? `board_${roomId}`;
  const messageId = randomUUID();
  const timestamp = Date.now();
  const createdAtIso = new Date(timestamp).toISOString();

  room.activeSpeakers = [speakerId];
  emitBoardState(room);
  room.emit({
    type: "ai.typing",
    payload: {
      wave_id: waveId,
      speaker_id: speakerId,
      is_typing: true,
    },
  });

  const streamClient =
    deps.streamClient !== undefined
      ? deps.streamClient
      : createGeminiStreamClient();
  const model = deps.model ?? env.GEMINI_MODEL;
  const persistMessage = deps.persistMessage ?? defaultPersistBoardMessage;

  const styleReminder = preserveMarkdown
    ? "Gunakan 'saya' untuk diri sendiri, sebut anggota lain dengan nama mereka, dan panggil user sebagai Chairman."
    : "Tulis seperti chat teks biasa yang singkat (1-2 kalimat, bahasa Indonesia sederhana & profesional), tanpa tanda * atau ** atau # dan tanpa label seperti Agenda/Hak Veto/Stop. Gunakan 'saya' untuk diri sendiri (jangan terlalu sering menyebut namamu sendiri), tetap sebut anggota lain dengan nama mereka, dan panggil user sebagai Chairman.";

  const userPrompt = [
    `Topik diskusi saat ini: ${room.agenda.trim() || "(Ikuti pesan terbaru Chairman)"}`,
    "",
    "Peserta rapat:",
    Object.values(BOARD_PERSONAS)
      .map((p) => `- ${p.name} (${p.id}): ${p.roleTitle}`)
      .join("\n"),
    "",
    "Riwayat obrolan:",
    formatHistoryForPrompt(room.messages, 14),
    "",
    `Arahan untuk ${persona.name}: ${internalDirective} ${styleReminder}`,
  ].join("\n");

  let accumulated = "";
  let streamingContent = "";
  try {
    if (!streamClient) {
      throw new Error("Gemini API key is not configured");
    }

    accumulated = await streamClient.streamText({
      systemInstruction: persona.systemPrompt,
      userPrompt,
      model,
      signal,
      onChunk: (delta) => {
        if (signal.aborted) {
          return;
        }
        streamingContent += delta;
        const previewContent = preserveMarkdown
          ? streamingContent
          : sanitizeBoardChatText(streamingContent);
        room.emit({
          type: "message.chunk",
          payload: {
            wave_id: waveId,
            message_id: messageId,
            speaker_id: speakerId,
            speaker_name: persona.name,
            delta: preserveMarkdown ? delta : delta.replace(/\*/g, ""),
            content: previewContent,
            is_done: false,
            created_at: createdAtIso,
          },
        });
      },
    });
  } catch (error) {
    if (signal.aborted) {
      room.emit({
        type: "ai.typing",
        payload: { wave_id: waveId, speaker_id: speakerId, is_typing: false },
      });
      return null;
    }
    console.error(`[board] ${speakerId} turn generation failed:`, error);
  } finally {
    room.emit({
      type: "ai.typing",
      payload: { wave_id: waveId, speaker_id: speakerId, is_typing: false },
    });
  }

  if (signal.aborted) {
    return null;
  }

  const finalText = preserveMarkdown
    ? accumulated.trim()
    : sanitizeBoardChatText(accumulated);
  if (!finalText) {
    return null;
  }

  const completedMessage: BoardMessage = {
    id: messageId,
    roomId,
    senderId: speakerId,
    senderName: persona.name,
    content: finalText,
    timestamp,
    isStreaming: false,
  };

  room.emit({
    type: "message.chunk",
    payload: {
      wave_id: waveId,
      message_id: messageId,
      speaker_id: speakerId,
      speaker_name: persona.name,
      delta: "",
      content: finalText,
      is_done: true,
      created_at: createdAtIso,
    },
  });

  appendBoardMessage(roomId, completedMessage);
  await persistMessage(completedMessage);

  return completedMessage;
}

export async function runBoardCycle(
  roomId: string,
  deps: BoardCycleDeps = {},
): Promise<void> {
  const room = getOrCreateBoardRoom(roomId);

  // If a previous cycle is running in THIS room only, abort it cleanly first
  if (room.abortController) {
    room.abortController.abort();
  }

  const controller = new AbortController();
  const { signal } = controller;
  const waveId = `board_${randomUUID()}`;
  const selectSpeakers = deps.selectSpeakersFn ?? selectRelevantSpeakers;
  const sleep = deps.sleepFn ?? abortableSleep;

  room.isProcessing = true;
  room.currentRebuttalRound = 0;
  room.abortController = controller;
  room.activeWaveId = waveId;
  room.activeSpeakers = [];
  emitBoardState(room);

  let lastSpeakerId: BoardRoleId | undefined;
  let emittedAnyTurn = false;

  try {
    // Brief natural reading pause before the first AI replies
    await sleep(BOARD_INITIAL_READ_DELAY_MS, signal);
    if (signal.aborted) {
      return;
    }

    // TAHAP 1 — Pendapat Awal (1–2 AI)
    const initialSpeakers = await selectSpeakers(
      room.agenda,
      room.messages,
      "initial",
      undefined,
      {
        client: deps.selectorClient,
        model: deps.model,
        signal,
      },
    );

    for (const speakerId of initialSpeakers) {
      if (signal.aborted) {
        break;
      }
      if (speakerId === "moderator") {
        continue;
      }
      if (emittedAnyTurn) {
        await sleep(BOARD_INTER_SPEAKER_DELAY_MS, signal);
        if (signal.aborted) {
          break;
        }
      }
      const turn = await generateSingleAiTurn(
        roomId,
        speakerId,
        "Sampaikan pendapat awalmu secara singkat dan langsung ke inti.",
        signal,
        deps,
      );
      if (turn) {
        lastSpeakerId = speakerId;
        emittedAnyTurn = true;
      }
    }

    // TAHAP 2 — Timpalan Otomatis (Maksimal 2 Putaran)
    while (room.currentRebuttalRound < room.maxRebuttalRounds) {
      if (signal.aborted) {
        break;
      }

      const rebuttalSpeakers = await selectSpeakers(
        room.agenda,
        room.messages,
        "rebuttal",
        lastSpeakerId,
        {
          client: deps.selectorClient,
          model: deps.model,
          signal,
        },
      );

      if (signal.aborted || rebuttalSpeakers.length === 0) {
        break;
      }

      for (const speakerId of rebuttalSpeakers) {
        if (signal.aborted) {
          break;
        }
        if (speakerId === "moderator") {
          continue;
        }
        if (emittedAnyTurn) {
          await sleep(BOARD_INTER_SPEAKER_DELAY_MS, signal);
          if (signal.aborted) {
            break;
          }
        }
        const turn = await generateSingleAiTurn(
          roomId,
          speakerId,
          "Tanggapi atau lengkapi pendapat sebelumnya secara singkat dari sudut pandangmu.",
          signal,
          deps,
        );
        if (turn) {
          lastSpeakerId = speakerId;
          emittedAnyTurn = true;
        }
      }

      room.currentRebuttalRound += 1;
      emitBoardState(room);
    }

    // TAHAP 3 — Intervensi Moderator (Jonathan)
    if (!signal.aborted) {
      if (emittedAnyTurn) {
        await sleep(BOARD_PRE_MODERATOR_DELAY_MS, signal);
      }
      if (!signal.aborted) {
        await generateSingleAiTurn(
          roomId,
          "moderator",
          "Diskusi singkat untuk poin ini sudah cukup. Simpulkan dengan kalimat biasa yang singkat tanpa header, lalu tanyakan keputusan atau arahan berikutnya kepada Chairman.",
          signal,
          deps,
        );
      }
    }
  } finally {
    if (room.abortController === controller) {
      room.isProcessing = false;
      room.abortController = null;
      room.activeSpeakers = [];
      emitBoardState(room);
    }
  }
}

export function isChairmanConcludingMessage(text: string): boolean {
  const cleaned = text.trim();
  if (!cleaned) {
    return false;
  }
  if (
    /^(?:stop|cukup|sudahi|veto|batal|tutup(?:\s+rapat)?|selesai|oke\s+fix|deal)[.!\s]*$/i.test(
      cleaned,
    )
  ) {
    return true;
  }
  return /\b(?:saya\s+putuskan|chairman\s+putuskan|keputusan\s+akhir|sudahi\s+pembahasan|hentikan\s+diskusi|cukup\s+sampai\s+sini|tutup\s+rapat|saya\s+veto)\b/i.test(
    cleaned,
  );
}

export function stopBoardCycle(roomId: string): boolean {
  const room = boardRooms.get(roomId);
  if (!room || !room.abortController) {
    return false;
  }
  const waveId = room.activeWaveId;
  room.abortController.abort();
  room.isProcessing = false;
  room.abortController = null;
  room.activeSpeakers = [];
  if (waveId) {
    room.emit({
      type: "turn.cancelled",
      payload: {
        wave_id: waveId,
        reason: "user_interrupted",
      },
    });
  }
  emitBoardState(room);
  return true;
}

export async function generateBoardMinutes(
  roomId: string,
  deps: BoardCycleDeps = {},
): Promise<{ messageId: string; markdown: string; createdAt: string }> {
  const room = await hydrateBoardRoomFromDb(roomId);
  const controller = new AbortController();
  const prevProcessing = room.isProcessing;
  room.isProcessing = true;
  room.activeSpeakers = ["secretary"];
  emitBoardState(room);

  try {
    const minutesDirective = [
      "Susun notulen rapat dalam format Markdown yang sangat rapi berbentuk poin-poin singkat (bullet list `- `), bukan paragraf panjang.",
      "Gunakan struktur bagian persis berikut:",
      "# Notulen Rapat",
      "## Daftar Agenda",
      "## Poin Diskusi",
      "## Opsi & Rekomendasi",
      "## Keputusan",
      "## Tindak Lanjut",
      "Di setiap bagian, tulis poin-poin ringkas dengan awalan `- ` (sebutkan nama rekan yang menyampaikan poin jika relevan). Jangan mengarang fakta di luar riwayat diskusi.",
    ].join("\n");

    const msg = await generateSingleAiTurn(
      roomId,
      "secretary",
      minutesDirective,
      controller.signal,
      deps,
      { preserveMarkdown: true },
    );

    if (msg) {
      return {
        messageId: msg.id,
        markdown: msg.content,
        createdAt: new Date(msg.timestamp).toISOString(),
      };
    }

    // Fallback deterministic Markdown minutes if LLM key/stream is unavailable
    const fallbackLines = [
      "# Notulen Rapat",
      "",
      "## Daftar Agenda",
      `- ${room.agenda.trim() || "Belum ditetapkan"}`,
      "",
      "## Poin Diskusi",
      ...(room.messages.length > 0
        ? room.messages.map((m) => `- ${m.senderName}: ${m.content.trim()}`)
        : ["- Belum ada poin diskusi."]),
      "",
      "## Keputusan",
      "- Menunggu keputusan akhir Chairman.",
    ];
    const fallbackMarkdown = fallbackLines.join("\n");
    const fallbackMsg: BoardMessage = {
      id: randomUUID(),
      roomId,
      senderId: "secretary",
      senderName: BOARD_PERSONAS.secretary.name,
      content: fallbackMarkdown,
      timestamp: Date.now(),
      isStreaming: false,
    };
    const persistMessage = deps.persistMessage ?? defaultPersistBoardMessage;
    appendBoardMessage(roomId, fallbackMsg);
    await persistMessage(fallbackMsg);
    room.emit({
      type: "message.chunk",
      payload: {
        wave_id: room.activeWaveId ?? `board_${roomId}`,
        message_id: fallbackMsg.id,
        speaker_id: "secretary",
        speaker_name: BOARD_PERSONAS.secretary.name,
        delta: "",
        content: fallbackMarkdown,
        is_done: true,
        created_at: new Date(fallbackMsg.timestamp).toISOString(),
      },
    });
    return {
      messageId: fallbackMsg.id,
      markdown: fallbackMarkdown,
      createdAt: new Date(fallbackMsg.timestamp).toISOString(),
    };
  } finally {
    room.isProcessing = prevProcessing && Boolean(room.abortController);
    room.activeSpeakers = [];
    emitBoardState(room);
  }
}
