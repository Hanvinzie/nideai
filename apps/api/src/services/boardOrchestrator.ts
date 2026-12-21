import { randomUUID } from "node:crypto";
import { GoogleGenAI, Type, type Schema } from "@google/genai";
import { Prisma } from "@prisma/client";
import type {
  BoardAiRoleId,
  BoardMeetingPhase,
  BoardMinutesArchiveItem,
  BoardRoleId,
  BoardSelectableRoleId,
  BoardTimerAction,
  BoardVoteCard,
  BoardVoteEntry,
  BoardVoteStance,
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
import type { MultimodalPartInput } from "../modules/attachments/attachment.service.js";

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
  agendas: string[];
  phase: BoardMeetingPhase;
  timerStartedAt: number | null;
  timerElapsedMs: number;
  timerRunning: boolean;
  messages: BoardMessage[];
  isProcessing: boolean;
  currentRebuttalRound: number;
  maxRebuttalRounds: number;
  activeSpeakers: BoardRoleId[];
  abortController: AbortController | null;
  activeWaveId: string | null;
  emit: (event: WsServerEvent) => void;
}

export interface BoardPersistedMeta {
  agenda: string;
  agendas: string[];
  phase: BoardMeetingPhase;
  timerStartedAt: number | null;
  timerElapsedMs: number;
  timerRunning: boolean;
}

export interface BoardAgendaPlannerClient {
  planAgendas(params: {
    systemInstruction: string;
    userPrompt: string;
    model: string;
    signal?: AbortSignal;
  }): Promise<string>;
}

export interface BoardVoteClient {
  castVotes(params: {
    systemInstruction: string;
    userPrompt: string;
    model: string;
    signal?: AbortSignal;
  }): Promise<string>;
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
    attachment?: MultimodalPartInput | null;
    onChunk: (delta: string) => void;
  }): Promise<string>;
}

export const BOARD_MEETING_ROOM_TITLE = "Board Meeting";
export const DEFAULT_MAX_REBUTTAL_ROUNDS = 2;
export const BOARD_INITIAL_READ_DELAY_MS = 1200;
export const BOARD_INTER_SPEAKER_DELAY_MS = 2800;
export const BOARD_PRE_MODERATOR_DELAY_MS = 2400;
const BOARD_AGENDA_REDIS_PREFIX = "board:agenda:";
const BOARD_META_REDIS_PREFIX = "board:meta:";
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

function getMetaRedisKey(roomId: string): string {
  return `${BOARD_META_REDIS_PREFIX}${roomId}`;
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
      agendas: [],
      phase: "planning",
      timerStartedAt: null,
      timerElapsedMs: 0,
      timerRunning: false,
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
      agendas: [...room.agendas],
      phase: room.phase,
      timer_started_at: room.timerStartedAt,
      timer_elapsed_ms: room.timerElapsedMs,
      timer_running: room.timerRunning,
    },
  });
}

export async function saveBoardMeta(room: BoardRoomRuntime): Promise<void> {
  const payload: BoardPersistedMeta = {
    agenda: room.agenda,
    agendas: [...room.agendas],
    phase: room.phase,
    timerStartedAt: room.timerStartedAt,
    timerElapsedMs: room.timerElapsedMs,
    timerRunning: room.timerRunning,
  };
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    await redis.set(getMetaRedisKey(room.roomId), JSON.stringify(payload));
  } catch {
    // Keep in-memory state if Redis is unavailable
  }
}

export async function loadBoardMeta(
  roomId: string,
): Promise<BoardPersistedMeta | null> {
  const cached = boardRooms.get(roomId);
  if (cached && (cached.agendas.length > 0 || cached.phase !== "planning" || cached.timerElapsedMs > 0)) {
    return {
      agenda: cached.agenda,
      agendas: [...cached.agendas],
      phase: cached.phase,
      timerStartedAt: cached.timerStartedAt,
      timerElapsedMs: cached.timerElapsedMs,
      timerRunning: cached.timerRunning,
    };
  }
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    const raw = await redis.get(getMetaRedisKey(roomId));
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<BoardPersistedMeta>;
    return {
      agenda: typeof parsed.agenda === "string" ? parsed.agenda : "",
      agendas: Array.isArray(parsed.agendas)
        ? parsed.agendas.filter((item): item is string => typeof item === "string")
        : [],
      phase:
        parsed.phase === "planning" ||
        parsed.phase === "in_progress" ||
        parsed.phase === "paused" ||
        parsed.phase === "ended"
          ? parsed.phase
          : "planning",
      timerStartedAt:
        typeof parsed.timerStartedAt === "number" ? parsed.timerStartedAt : null,
      timerElapsedMs:
        typeof parsed.timerElapsedMs === "number" && parsed.timerElapsedMs >= 0
          ? parsed.timerElapsedMs
          : 0,
      timerRunning: Boolean(parsed.timerRunning),
    };
  } catch {
    return null;
  }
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
  emit?: (event: WsServerEvent) => void,
): Promise<string> {
  const trimmed = agenda.trim().slice(0, 500);
  const room = getOrCreateBoardRoom(roomId, emit);
  room.agenda = trimmed;
  if (trimmed && room.agendas.length === 0) {
    room.agendas = [trimmed.slice(0, 200)];
  }

  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    await redis.set(getAgendaRedisKey(roomId), trimmed);
  } catch {
    // Keep in-memory state if Redis is temporarily unavailable
  }
  await saveBoardMeta(room);

  emitBoardState(room);
  return trimmed;
}

export async function setBoardAgendas(
  roomId: string,
  agendas: readonly string[],
  emit?: (event: WsServerEvent) => void,
): Promise<{ agenda: string; agendas: string[] }> {
  const cleaned = agendas
    .map((item) => item.trim().slice(0, 200))
    .filter((item) => item.length > 0)
    .slice(0, 8);
  const room = await hydrateBoardRoomFromDb(roomId, emit);
  room.agendas = cleaned;
  room.agenda = cleaned.join("; ").slice(0, 500);

  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    await redis.set(getAgendaRedisKey(roomId), room.agenda);
  } catch {
    // Keep in-memory state if Redis is unavailable
  }
  await saveBoardMeta(room);
  emitBoardState(room);

  return {
    agenda: room.agenda,
    agendas: [...room.agendas],
  };
}

export async function controlBoardTimer(
  roomId: string,
  action: BoardTimerAction,
  options: {
    emit?: (event: WsServerEvent) => void;
    nowFn?: () => number;
    saveMetaFn?: (room: BoardRoomRuntime) => Promise<void>;
  } = {},
): Promise<{
  phase: BoardMeetingPhase;
  timerStartedAt: number | null;
  timerElapsedMs: number;
  timerRunning: boolean;
}> {
  const room = await hydrateBoardRoomFromDb(roomId, options.emit);
  const nowMs = (options.nowFn ?? Date.now)();
  const persistMeta = options.saveMetaFn ?? saveBoardMeta;

  switch (action) {
    case "start": {
      if (room.phase === "planning" || room.phase === "ended") {
        if (room.agendas.length === 0 && room.agenda.trim()) {
          room.agendas = [room.agenda.trim().slice(0, 200)];
        }
        room.phase = "in_progress";
        room.timerElapsedMs = 0;
        room.timerStartedAt = nowMs;
        room.timerRunning = true;
      } else if (room.phase === "paused") {
        room.phase = "in_progress";
        room.timerStartedAt = nowMs;
        room.timerRunning = true;
      }
      break;
    }
    case "pause": {
      room.timerElapsedMs = getMeetingElapsedMs(room, nowMs);
      room.timerStartedAt = null;
      room.timerRunning = false;
      if (room.phase === "in_progress") {
        room.phase = "paused";
      }
      break;
    }
    case "resume": {
      room.phase = "in_progress";
      room.timerStartedAt = nowMs;
      room.timerRunning = true;
      break;
    }
    case "reset": {
      room.timerElapsedMs = 0;
      room.timerStartedAt = room.phase === "in_progress" ? nowMs : null;
      room.timerRunning = room.phase === "in_progress";
      break;
    }
    case "end": {
      stopBoardCycle(roomId);
      room.timerElapsedMs = getMeetingElapsedMs(room, nowMs);
      room.timerStartedAt = null;
      room.timerRunning = false;
      room.phase = "ended";
      break;
    }
  }

  await persistMeta(room);
  emitBoardState(room);

  return {
    phase: room.phase,
    timerStartedAt: room.timerStartedAt,
    timerElapsedMs: room.timerElapsedMs,
    timerRunning: room.timerRunning,
  };
}

export async function hydrateBoardRoomFromDb(
  roomId: string,
  emit?: (event: WsServerEvent) => void,
): Promise<BoardRoomRuntime> {
  const room = getOrCreateBoardRoom(roomId, emit);
  if (room.messages.length === 0) {
    const [recentRows, savedAgenda, savedMeta] = await Promise.all([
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
      loadBoardMeta(roomId),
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
    if (savedMeta) {
      room.phase = savedMeta.phase;
      room.agendas = savedMeta.agendas;
      room.timerStartedAt = savedMeta.timerStartedAt;
      room.timerElapsedMs = savedMeta.timerElapsedMs;
      room.timerRunning = savedMeta.timerRunning;
      if (!room.agenda && savedMeta.agenda) {
        room.agenda = savedMeta.agenda;
      }
    }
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
    async streamText({
      systemInstruction,
      userPrompt,
      model,
      signal,
      attachment,
      onChunk,
    }) {
      const contents = attachment
        ? [
            {
              inlineData: {
                mimeType: attachment.mimeType,
                data: attachment.base64,
              },
            },
            {
              text: `${userPrompt}\n\n[Chairman melampirkan ${attachment.kind === "image" ? "gambar" : "dokumen"}: "${attachment.fileName}". Analisis isi lampiran ini secara konkret sesuai bidangmu.]`,
            },
          ]
        : userPrompt;

      const stream = await ai.models.generateContentStream({
        model,
        contents,
        config: {
          systemInstruction,
          temperature: 0.78,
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
  agendaPlannerClient?: BoardAgendaPlannerClient | null;
  voteClient?: BoardVoteClient | null;
  attachment?: MultimodalPartInput | null;
  model?: string;
  persistMessage?: (
    msg: BoardMessage,
    metadata?: Record<string, unknown>,
  ) => Promise<void>;
  saveMetaFn?: (room: BoardRoomRuntime) => Promise<void>;
  selectSpeakersFn?: typeof selectRelevantSpeakers;
  sleepFn?: (ms: number, signal: AbortSignal) => Promise<void>;
  nowFn?: () => number;
  emit?: (event: WsServerEvent) => void;
};

const AGENDA_PLANNER_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    agendas: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: ["agendas"],
};

export function createGeminiAgendaPlannerClient(
  apiKey: string | undefined = env.GEMINI_API_KEY,
): BoardAgendaPlannerClient | null {
  const trimmedKey = apiKey?.trim();
  if (!trimmedKey) {
    return null;
  }
  const ai = new GoogleGenAI({ apiKey: trimmedKey });
  return {
    async planAgendas({ systemInstruction, userPrompt, model, signal }) {
      const response = await ai.models.generateContent({
        model,
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: AGENDA_PLANNER_SCHEMA,
          temperature: 0.35,
          maxOutputTokens: 256,
          abortSignal: signal,
        },
      });
      return response.text ?? "";
    },
  };
}

export type ModeratorTimerCommand = "pause" | "resume" | "reset" | "end";

export function getMeetingElapsedMs(
  room: Pick<BoardRoomRuntime, "timerElapsedMs" | "timerRunning" | "timerStartedAt">,
  nowMs: number = Date.now(),
): number {
  const base = Math.max(0, room.timerElapsedMs);
  if (room.timerRunning && room.timerStartedAt !== null) {
    return base + Math.max(0, nowMs - room.timerStartedAt);
  }
  return base;
}

export function formatDurationIndonesian(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours} jam`);
  if (minutes > 0) parts.push(`${minutes} menit`);
  if (seconds > 0 || parts.length === 0) parts.push(`${seconds} detik`);
  return parts.join(" ");
}

export function detectModeratorTimerCommand(
  text: string,
): ModeratorTimerCommand | null {
  const cleaned = text.trim();
  if (!cleaned) return null;

  if (
    /\b(?:reset|ulang(?:i)?|nolkan)\s*(?:timer|waktu)(?:\s*rapat)?\b/i.test(
      cleaned,
    )
  ) {
    return "reset";
  }

  if (
    /\b(?:pause|jeda)\s*(?:timer|waktu|rapat|diskusi)?\b/i.test(cleaned) ||
    /\bistirahat\s+(?:dulu|sebentar)\b/i.test(cleaned)
  ) {
    return "pause";
  }

  if (
    /\b(?:resume|lanjut(?:kan)?)\s*(?:timer|waktu|rapat|diskusi)\b/i.test(
      cleaned,
    ) ||
    /^(?:@?(?:jonathan|moderator)[,\s]*)?(?:resume|lanjut(?:kan)?\s*timer|lanjut\s*rapat)[.!\s]*$/i.test(
      cleaned,
    )
  ) {
    return "resume";
  }

  if (
    /\b(?:tutup\s+rapat|selesai(?:kan)?\s+rapat|akhiri\s+rapat|rapat\s+selesai|sudahi\s+rapat)\b/i.test(
      cleaned,
    ) ||
    /^(?:@?(?:jonathan|moderator)[,\s]*)?(?:selesai|rapat\s+cukup|tutup\s+rapatnya)[.!\s]*$/i.test(
      cleaned,
    )
  ) {
    return "end";
  }

  return null;
}

const BOARD_MENTION_ALIASES: ReadonlyArray<{
  roleId: BoardAiRoleId;
  aliases: readonly string[];
}> = [
  { roleId: "moderator", aliases: ["jonathan", "moderator"] },
  { roleId: "ceo", aliases: ["alexander", "alex", "ceo"] },
  { roleId: "cmo", aliases: ["victoria", "cmo"] },
  { roleId: "cto", aliases: ["sebastian", "cto"] },
  { roleId: "cfo", aliases: ["margaret", "cfo"] },
  { roleId: "ciso", aliases: ["dominic", "ciso"] },
  { roleId: "coo", aliases: ["elizabeth", "coo"] },
  { roleId: "secretary", aliases: ["samantha", "secretary", "sekretaris"] },
];

export function extractBoardMentions(text: string): BoardAiRoleId[] {
  const matches: Array<{ index: number; roleId: BoardAiRoleId }> = [];
  const regex = /(?:^|[^\p{L}\p{N}_])@([a-zA-Z0-9_-]+)/gu;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const token = (match[1] ?? "").toLowerCase();
    for (const entry of BOARD_MENTION_ALIASES) {
      if (entry.aliases.includes(token)) {
        matches.push({ index: match.index, roleId: entry.roleId });
        break;
      }
    }
  }

  matches.sort((a, b) => a.index - b.index);
  const unique: BoardAiRoleId[] = [];
  for (const item of matches) {
    if (!unique.includes(item.roleId)) {
      unique.push(item.roleId);
    }
    if (unique.length >= 3) {
      break;
    }
  }
  return unique;
}

export function detectMeetingStartCommand(text: string): boolean {
  const cleaned = text.trim();
  if (!cleaned) return false;
  return /^(?:(?:oke|ok|ya|sip|gas|lanjut|siap|sudah\s+cukup|cukup)[,\s]*)?(?:mulai(?:\s+rapat(?:\s+sekarang)?|\s+sekarang|\s+diskusi)?|start(?:\s+meeting)?|buka\s+rapat)[.!\s]*$/i.test(
    cleaned,
  ) || /\b(?:mulai\s+rapatnya|mulai\s+rapat\s+sekarang|langsung\s+mulai\s+rapat|kita\s+mulai\s+rapat|start\s+the\s+meeting)\b/i.test(
    cleaned,
  );
}

function applyDeterministicAgendaFallback(
  currentAgendas: readonly string[],
  userText: string,
): string[] {
  const next = [...currentAgendas];
  const trimmed = userText.trim();
  if (!trimmed) return next;

  // Handle removal by index (e.g. "hapus agenda 2", "kurangi nomor 1")
  const removeIdxMatch = trimmed.match(
    /\b(?:hapus|kurangi|buang|hilangkan|skip|coret)\s+(?:agenda\s+)?(?:nomor\s+|no\.?\s*)?(\d+)\b/i,
  );
  if (removeIdxMatch && removeIdxMatch[1]) {
    const idx = Number.parseInt(removeIdxMatch[1], 10) - 1;
    if (idx >= 0 && idx < next.length) {
      next.splice(idx, 1);
      return next;
    }
  }

  // Handle explicit add command (e.g. "tambah agenda garansi")
  const addMatch = trimmed.match(
    /^\s*(?:tambah(?:kan)?|masuk(?:kan)?)\s+(?:agenda\s+)?(.+)$/i,
  );
  if (addMatch && addMatch[1]) {
    const item = addMatch[1].trim().slice(0, 180);
    if (item && !next.some((a) => a.toLowerCase() === item.toLowerCase())) {
      next.push(item);
    }
    return next.slice(0, 8);
  }

  // Initial topic: add Chairman's topic + 1 practical suggestion if list was empty
  const cleanTopic = trimmed.slice(0, 180);
  if (next.length === 0) {
    next.push(cleanTopic);
    next.push("Perbandingan opsi dan pertimbangan biaya");
    return next;
  }

  if (!next.some((a) => a.toLowerCase() === cleanTopic.toLowerCase())) {
    next.push(cleanTopic);
  }
  return next.slice(0, 8);
}

export async function planAgendasWithModerator(
  currentAgendas: readonly string[],
  userText: string,
  signal: AbortSignal,
  deps: BoardCycleDeps = {},
): Promise<string[]> {
  const plannerClient =
    deps.agendaPlannerClient !== undefined
      ? deps.agendaPlannerClient
      : createGeminiAgendaPlannerClient();

  if (!plannerClient) {
    return applyDeterministicAgendaFallback(currentAgendas, userText);
  }

  const systemInstruction = [
    "Kamu membantu Jonathan (Moderator) menyusun daftar agenda rapat sebelum rapat dimulai.",
    "Aturan:",
    "- Jika daftar agenda masih kosong, buat 2 sampai 4 poin agenda singkat & relevan berdasarkan topik Chairman (gabungkan usulan Chairman + 1-2 saran tambahan yang masuk akal dari Moderator).",
    "- Jika Chairman meminta menambah poin, tambahkan poin baru ke daftar yang ada.",
    "- Jika Chairman meminta menghapus/mengurangi poin (berdasarkan nomor atau isi), hapus poin tersebut dari daftar.",
    "- Jika Chairman mengubah/memperjelas poin, perbarui poin terkait.",
    "- Kembalikan HANYA JSON: { \"agendas\": [\"...\"] } dengan maksimal 8 poin singkat (tanpa nomor di depan string).",
  ].join("\n");

  const userPrompt = [
    "Daftar agenda saat ini:",
    currentAgendas.length > 0
      ? currentAgendas.map((a, idx) => `${idx + 1}. ${a}`).join("\n")
      : "(Kosong)",
    "",
    `Pesan terbaru Chairman: ${userText}`,
  ].join("\n");

  try {
    const raw = await plannerClient.planAgendas({
      systemInstruction,
      userPrompt,
      model: deps.model ?? env.GEMINI_MODEL,
      signal,
    });
    const parsed = JSON.parse(extractJsonText(raw)) as { agendas?: unknown };
    if (Array.isArray(parsed.agendas)) {
      const cleaned = parsed.agendas
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.replace(/^\s*\d+[.)]\s*/, "").trim().slice(0, 180))
        .filter((item) => item.length > 0)
        .slice(0, 8);
      if (cleaned.length > 0 || /\b(?:hapus|kurangi|buang|kosongkan)\b/i.test(userText)) {
        return cleaned;
      }
    }
  } catch {
    // fallback below
  }

  return applyDeterministicAgendaFallback(currentAgendas, userText);
}

function formatAgendaList(agendas: readonly string[]): string {
  if (agendas.length === 0) {
    return "(Belum ada agenda)";
  }
  return agendas.map((item, idx) => `${idx + 1}. ${item}`).join("\n");
}

async function defaultPersistBoardMessage(
  msg: BoardMessage,
  metadata?: Record<string, unknown>,
): Promise<void> {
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
      ...(metadata ? { metadata: metadata as Prisma.InputJsonValue } : {}),
      createdAt,
    },
  });

  await prisma.room.update({
    where: { id: msg.roomId },
    data: { lastMessageAt: createdAt },
  });
}

function buildAntiEchoSection(priorCycleTurns: readonly BoardMessage[]): string | null {
  if (priorCycleTurns.length === 0) {
    return null;
  }
  const items = priorCycleTurns
    .map((m) => `- ${m.senderName}: ${m.content.trim()}`)
    .join("\n");
  return [
    "Pendapat yang sudah disampaikan di putaran ini (JANGAN diulang atau asal disetujui):",
    items,
    "Wajib beri nilai tambah berbeda: ajukan merek/opsi alternatif lain yang belum disebut ATAU kritisi kelemahan/risiko opsi di atas dari sudut pandang bidangmu.",
  ].join("\n");
}

async function generateSingleAiTurn(
  roomId: string,
  speakerId: BoardAiRoleId,
  internalDirective: string,
  signal: AbortSignal,
  deps: BoardCycleDeps = {},
  options: {
    preserveMarkdown?: boolean;
    priorCycleTurns?: readonly BoardMessage[];
    metadata?: Record<string, unknown>;
  } = {},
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

  const agendaContext =
    room.agendas.length > 0
      ? `Daftar agenda rapat (${room.agendas.length} poin):\n${formatAgendaList(room.agendas)}`
      : `Topik diskusi saat ini: ${room.agenda.trim() || "(Ikuti pesan terbaru Chairman)"}`;

  const antiEchoSection =
    !preserveMarkdown && speakerId !== "moderator"
      ? buildAntiEchoSection(options.priorCycleTurns ?? [])
      : null;

  const userPrompt = [
    agendaContext,
    "",
    "Peserta rapat:",
    Object.values(BOARD_PERSONAS)
      .map((p) => `- ${p.name} (${p.id}): ${p.roleTitle}`)
      .join("\n"),
    "",
    "Riwayat obrolan:",
    formatHistoryForPrompt(room.messages, 14),
    ...(antiEchoSection ? ["", antiEchoSection] : []),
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
      attachment: deps.attachment,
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
  await persistMessage(completedMessage, options.metadata);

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
  const now = deps.nowFn ?? Date.now;
  const persistMeta = deps.saveMetaFn ?? saveBoardMeta;

  room.isProcessing = true;
  room.currentRebuttalRound = 0;
  room.abortController = controller;
  room.activeWaveId = waveId;
  room.activeSpeakers = [];
  emitBoardState(room);

  let lastSpeakerId: BoardRoleId | undefined;
  let emittedAnyTurn = false;
  const priorCycleTurns: BoardMessage[] = [];
  const latestChairmanMessage = [...room.messages]
    .reverse()
    .find((m) => m.senderId === "chairman");
  const latestChairmanText = latestChairmanMessage?.content ?? "";

  try {
    // Brief natural reading pause before the first AI replies
    await sleep(BOARD_INITIAL_READ_DELAY_MS, signal);
    if (signal.aborted) {
      return;
    }

    // KONTROL TIMER & PENUTUPAN RAPAT VIA CHAT KE MODERATOR
    const timerCommand = detectModeratorTimerCommand(latestChairmanText);
    if (timerCommand) {
      const currentNow = now();
      if (timerCommand === "pause") {
        room.timerElapsedMs = getMeetingElapsedMs(room, currentNow);
        room.timerStartedAt = null;
        room.timerRunning = false;
        if (room.phase === "in_progress") {
          room.phase = "paused";
        }
        await persistMeta(room);
        emitBoardState(room);
        const durationStr = formatDurationIndonesian(room.timerElapsedMs);
        await generateSingleAiTurn(
          roomId,
          "moderator",
          `Konfirmasi singkat ke Chairman bahwa timer rapat sudah dijeda di ${durationStr}. Sampaikan bahwa rapat siap dilanjutkan kapan pun Chairman memberi aba-aba.`,
          signal,
          deps,
        );
        return;
      }

      if (timerCommand === "resume") {
        room.phase = "in_progress";
        room.timerStartedAt = currentNow;
        room.timerRunning = true;
        await persistMeta(room);
        emitBoardState(room);
        const durationStr = formatDurationIndonesian(room.timerElapsedMs);
        await generateSingleAiTurn(
          roomId,
          "moderator",
          `Konfirmasi singkat ke Chairman bahwa timer rapat dilanjutkan kembali dari ${durationStr} dan diskusi bisa diteruskan.`,
          signal,
          deps,
        );
        return;
      }

      if (timerCommand === "reset") {
        room.timerElapsedMs = 0;
        room.timerStartedAt = room.phase === "in_progress" ? currentNow : null;
        room.timerRunning = room.phase === "in_progress";
        await persistMeta(room);
        emitBoardState(room);
        await generateSingleAiTurn(
          roomId,
          "moderator",
          "Konfirmasi singkat ke Chairman bahwa timer rapat sudah di-reset ke 0 detik.",
          signal,
          deps,
        );
        return;
      }

      if (timerCommand === "end") {
        const totalMs = getMeetingElapsedMs(room, currentNow);
        room.timerElapsedMs = totalMs;
        room.timerStartedAt = null;
        room.timerRunning = false;
        room.phase = "ended";
        await persistMeta(room);
        emitBoardState(room);
        const durationStr = formatDurationIndonesian(totalMs);
        await generateSingleAiTurn(
          roomId,
          "moderator",
          `Tutup rapat secara sopan dan ringkas. Wajib sebutkan bahwa total lama waktu diskusi rapat ini adalah ${durationStr}, lalu sampaikan bahwa notulen bisa langsung diekspor bila Chairman membutuhkannya.`,
          signal,
          deps,
        );
        return;
      }
    }

    // Jika rapat sedang di-pause dan Chairman langsung mengirim pesan bahasan baru, otomatis resume timer
    if (room.phase === "paused") {
      room.phase = "in_progress";
      room.timerStartedAt = now();
      room.timerRunning = true;
      await persistMeta(room);
      emitBoardState(room);
    }

    // FASE PRA-RAPAT — Penyusunan Agenda oleh Moderator (Jonathan) sebelum rapat dimulai
    if (room.phase === "planning" || room.phase === "ended") {
      const wantsToStart = detectMeetingStartCommand(latestChairmanText);

      if (!wantsToStart) {
        if (room.phase === "ended") {
          room.phase = "planning";
          room.agendas = [];
          room.timerStartedAt = null;
          room.timerElapsedMs = 0;
          room.timerRunning = false;
        }

        room.agendas = await planAgendasWithModerator(
          room.agendas,
          latestChairmanText,
          signal,
          deps,
        );
        room.agenda = room.agendas.join("; ").slice(0, 500);
        await persistMeta(room);
        emitBoardState(room);

        if (signal.aborted) {
          return;
        }

        const agendaReadout =
          room.agendas.length > 0
            ? `Sebutkan jumlah agenda saat ini (${room.agendas.length} poin) dan bacakan daftarnya secara rapi:\n${formatAgendaList(room.agendas)}\nTawarkan ke Chairman apakah ada poin yang ingin ditambah atau dikurangi, atau ketik 'mulai rapat' untuk memulai.`
            : "Daftar agenda saat ini masih kosong. Tanyakan kepada Chairman topik apa yang ingin dibahas dan berikan 1-2 saran singkat agar agenda bisa disusun sebelum rapat dimulai.";

        await generateSingleAiTurn(
          roomId,
          "moderator",
          agendaReadout,
          signal,
          deps,
        );
        return;
      }

      // Chairman explicitly requested to start the meeting!
      if (room.agendas.length === 0 && room.agenda.trim()) {
        room.agendas = [room.agenda.trim()];
      } else if (room.agendas.length === 0) {
        room.agendas = ["Pembahasan topik utama Chairman"];
      }
      room.agenda = room.agendas.join("; ").slice(0, 500);
      room.phase = "in_progress";
      room.timerStartedAt = now();
      room.timerElapsedMs = 0;
      room.timerRunning = true;
      await persistMeta(room);
      emitBoardState(room);

      const startTurn = await generateSingleAiTurn(
        roomId,
        "moderator",
        `Umumkan secara resmi dan singkat bahwa rapat dimulai sekarang dan timer diskusi mulai berjalan. Sebutkan kita akan membahas ${room.agendas.length} agenda (dimulai dari agenda pertama: "${room.agendas[0]}"), lalu persilakan tim memberi masukan awal.`,
        signal,
        deps,
      );
      if (startTurn) {
        emittedAnyTurn = true;
      }
      if (signal.aborted) {
        return;
      }
    }

    // TAHAP 1 — Pendapat Awal (Prioritaskan @mention jika Chairman memanggil anggota tertentu)
    const mentionedSpeakers = extractBoardMentions(latestChairmanText);
    const initialSpeakers =
      mentionedSpeakers.length > 0
        ? mentionedSpeakers
        : await selectSpeakers(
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

    const onlyModeratorMentioned =
      mentionedSpeakers.length === 1 && mentionedSpeakers[0] === "moderator";

    for (const speakerId of initialSpeakers) {
      if (signal.aborted) {
        break;
      }
      if (speakerId === "moderator" && !mentionedSpeakers.includes("moderator")) {
        continue;
      }
      if (emittedAnyTurn) {
        await sleep(BOARD_INTER_SPEAKER_DELAY_MS, signal);
        if (signal.aborted) {
          break;
        }
      }
      const directive = mentionedSpeakers.includes(speakerId)
        ? "Chairman memanggilmu secara langsung dengan @mention. Jawab langsung pertanyaan atau arahan Chairman secara singkat dan jelas sesuai bidangmu."
        : "Sampaikan pendapat awalmu secara singkat dan langsung ke inti.";
      const turn = await generateSingleAiTurn(
        roomId,
        speakerId,
        directive,
        signal,
        deps,
        { priorCycleTurns },
      );
      if (turn) {
        lastSpeakerId = speakerId;
        emittedAnyTurn = true;
        if (speakerId !== "moderator") {
          priorCycleTurns.push(turn);
        }
      }
    }

    if (onlyModeratorMentioned) {
      return;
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
          "Tanggapi pendapat sebelumnya dengan sudut pandang berbeda: tawarkan opsi/merek alternatif lain yang belum disebut atau kritisi kelemahan opsi sebelumnya dari bidangmu.",
          signal,
          deps,
          { priorCycleTurns },
        );
        if (turn) {
          lastSpeakerId = speakerId;
          emittedAnyTurn = true;
          priorCycleTurns.push(turn);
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
): Promise<{
  messageId: string;
  markdown: string;
  agenda: string;
  createdAt: string;
}> {
  const room = await hydrateBoardRoomFromDb(roomId, deps.emit);
  const controller = new AbortController();
  const prevProcessing = room.isProcessing;
  room.isProcessing = true;
  room.activeSpeakers = ["secretary"];
  emitBoardState(room);

  try {
    const durationLabel = formatDurationIndonesian(getMeetingElapsedMs(room));
    const minutesAgenda =
      room.agendas.length > 0
        ? room.agendas.join("; ").slice(0, 500)
        : room.agenda.trim().slice(0, 500);
    const minutesMetadata: Record<string, unknown> = {
      kind: "board_minutes",
      agenda: minutesAgenda,
      duration_label: durationLabel,
    };

    const minutesDirective = [
      "Susun notulen rapat dalam format Markdown yang sangat rapi berbentuk poin-poin singkat (bullet list `- `), bukan paragraf panjang.",
      "Gunakan struktur bagian persis berikut:",
      "# Notulen Rapat",
      "## Daftar Agenda",
      "## Poin Diskusi",
      "## Opsi & Rekomendasi",
      "## Keputusan",
      "## Durasi Rapat",
      "## Tindak Lanjut",
      `Pada bagian ## Durasi Rapat, cantumkan: - Total durasi diskusi: ${durationLabel}.`,
      "Di setiap bagian, tulis poin-poin ringkas dengan awalan `- ` (sebutkan nama rekan yang menyampaikan poin jika relevan). Jangan mengarang fakta di luar riwayat diskusi.",
    ].join("\n");

    const msg = await generateSingleAiTurn(
      roomId,
      "secretary",
      minutesDirective,
      controller.signal,
      deps,
      { preserveMarkdown: true, metadata: minutesMetadata },
    );

    if (msg) {
      return {
        messageId: msg.id,
        markdown: msg.content,
        agenda: minutesAgenda,
        createdAt: new Date(msg.timestamp).toISOString(),
      };
    }

    // Fallback deterministic Markdown minutes if LLM key/stream is unavailable
    const fallbackAgendaLines =
      room.agendas.length > 0
        ? room.agendas.map((item) => `- ${item}`)
        : [`- ${room.agenda.trim() || "Belum ditetapkan"}`];
    const fallbackLines = [
      "# Notulen Rapat",
      "",
      "## Daftar Agenda",
      ...fallbackAgendaLines,
      "",
      "## Poin Diskusi",
      ...(room.messages.length > 0
        ? room.messages.map((m) => `- ${m.senderName}: ${m.content.trim()}`)
        : ["- Belum ada poin diskusi."]),
      "",
      "## Keputusan",
      "- Menunggu keputusan akhir Chairman.",
      "",
      "## Durasi Rapat",
      `- Total durasi diskusi: ${durationLabel}`,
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
    await persistMessage(fallbackMsg, minutesMetadata);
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
      agenda: minutesAgenda,
      createdAt: new Date(fallbackMsg.timestamp).toISOString(),
    };
  } finally {
    room.isProcessing = prevProcessing && Boolean(room.abortController);
    room.activeSpeakers = [];
    emitBoardState(room);
  }
}

export async function listBoardMinutes(
  roomId: string,
): Promise<BoardMinutesArchiveItem[]> {
  const rows = await prisma.message.findMany({
    where: {
      roomId,
      senderType: "ai",
      senderId: "secretary",
    },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: {
      id: true,
      canonicalText: true,
      metadata: true,
      createdAt: true,
    },
  });

  const items: BoardMinutesArchiveItem[] = [];
  for (const row of rows) {
    const meta =
      row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : null;
    const isTaggedMinutes = meta?.kind === "board_minutes";
    const looksLikeMinutes = /^\s*#\s*Notulen\s+Rapat/i.test(row.canonicalText);
    if (!isTaggedMinutes && !looksLikeMinutes) {
      continue;
    }
    const agenda =
      typeof meta?.agenda === "string" ? meta.agenda.slice(0, 500) : "";
    items.push({
      message_id: row.id,
      markdown: row.canonicalText,
      agenda,
      created_at: row.createdAt.toISOString(),
    });
  }
  return items;
}

const VOTING_BOARD_ROLES: readonly BoardSelectableRoleId[] = [
  "ceo",
  "cfo",
  "cto",
  "cmo",
  "coo",
  "ciso",
];

const BOARD_VOTE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    topic: { type: Type.STRING },
    summary: { type: Type.STRING },
    votes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          role_id: {
            type: Type.STRING,
            enum: [...VOTING_BOARD_ROLES],
          },
          stance: {
            type: Type.STRING,
            enum: ["approve", "conditional", "reject"],
          },
          reason: { type: Type.STRING },
        },
        required: ["role_id", "stance", "reason"],
      },
    },
  },
  required: ["topic", "summary", "votes"],
};

export function createGeminiVoteClient(
  apiKey: string | undefined = env.GEMINI_API_KEY,
): BoardVoteClient | null {
  const trimmedKey = apiKey?.trim();
  if (!trimmedKey) {
    return null;
  }
  const ai = new GoogleGenAI({ apiKey: trimmedKey });
  return {
    async castVotes({ systemInstruction, userPrompt, model, signal }) {
      const response = await ai.models.generateContent({
        model,
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: BOARD_VOTE_SCHEMA,
          temperature: 0.45,
          maxOutputTokens: 768,
          abortSignal: signal,
        },
      });
      return response.text ?? "";
    },
  };
}

function buildDeterministicFallbackVotes(
  topic: string,
  createdAtIso: string,
): BoardVoteCard {
  const fallbackEntries: BoardVoteEntry[] = [
    {
      role_id: "ceo",
      speaker_name: getBoardSpeakerName("ceo"),
      stance: "approve",
      reason: "Arah ini selaras dengan prioritas jangka panjang; keputusan akhir tetap di tangan Chairman.",
    },
    {
      role_id: "cfo",
      speaker_name: getBoardSpeakerName("cfo"),
      stance: "conditional",
      reason: "Layak dijalankan asal batas anggaran dan biaya tersembunyi dikunci sejak awal.",
    },
    {
      role_id: "cto",
      speaker_name: getBoardSpeakerName("cto"),
      stance: "approve",
      reason: "Secara teknis realistis dieksekusi dengan spesifikasi dan keandalan yang memadai.",
    },
    {
      role_id: "cmo",
      speaker_name: getBoardSpeakerName("cmo"),
      stance: "approve",
      reason: "Memberi nilai guna dan pengalaman yang kuat dibandingkan opsi lain.",
    },
    {
      role_id: "coo",
      speaker_name: getBoardSpeakerName("coo"),
      stance: "conditional",
      reason: "Implementasi operasional mudah asal jadwal dan alur perawatan disiapkan rapi.",
    },
    {
      role_id: "ciso",
      speaker_name: getBoardSpeakerName("ciso"),
      stance: "conditional",
      reason: "Pastikan mitigasi risiko, privasi, dan rencana cadangan sudah disepakati.",
    },
  ];
  return {
    topic: topic.slice(0, 300),
    summary:
      "Mayoritas direksi cenderung mendukung dengan beberapa catatan mitigasi anggaran, operasional, dan risiko.",
    counts: { approve: 3, conditional: 3, reject: 0 },
    votes: fallbackEntries,
    created_at: createdAtIso,
  };
}

export async function runBoardVote(
  roomId: string,
  requestedTopic?: string,
  deps: BoardCycleDeps = {},
): Promise<{
  messageId: string;
  voteCard: BoardVoteCard;
  createdAt: string;
}> {
  const room = await hydrateBoardRoomFromDb(roomId, deps.emit);
  const controller = new AbortController();
  const prevProcessing = room.isProcessing;
  room.isProcessing = true;
  room.activeSpeakers = ["moderator", ...VOTING_BOARD_ROLES];
  emitBoardState(room);

  const nowMs = (deps.nowFn ?? Date.now)();
  const createdAtIso = new Date(nowMs).toISOString();

  try {
    const latestChairmanMsg = [...room.messages]
      .reverse()
      .find((m) => m.senderId === "chairman");
    const resolvedTopic = (
      requestedTopic?.trim() ||
      room.agendas[0] ||
      room.agenda.trim() ||
      latestChairmanMsg?.content.trim() ||
      "Keputusan rapat saat ini"
    ).slice(0, 300);

    const voteClient =
      deps.voteClient !== undefined
        ? deps.voteClient
        : createGeminiVoteClient();

    let voteCard: BoardVoteCard | null = null;

    if (voteClient) {
      const systemInstruction = [
        "Kamu memfasilitasi pemungutan suara (voting) resmi Direksi untuk Chairman.",
        "Berikan suara dari SEMUA 6 peran berikut sesuai karakter & bidang kritis masing-masing:",
        "- ceo (Alexander): visioner, sintesis objektif, tanpa hak veto.",
        "- cfo (Margaret): ketat soal budget, ROI, biaya tersembunyi.",
        "- cto (Sebastian): teknis, spesifikasi, daya tahan, skeptis hype.",
        "- cmo (Victoria): nilai guna, estetika, pengalaman pengguna/pasar.",
        "- coo (Elizabeth): praktis, eksekusi harian, logistik, perawatan.",
        "- ciso (Dominic): keamanan, privasi, risiko kegagalan.",
        "Pilihan stance WAJIB salah satu dari: 'approve' (Setuju), 'conditional' (Bersyarat), 'reject' (Tidak Setuju).",
        "Pastikan setiap alasan sangat ringkas (1 kalimat padat, maksimal 160 karakter, bahasa Indonesia profesional tanpa markdown).",
        "Jangan seragamkan semua suara secara membabi buta; cerminkan perdebatan nyata dari riwayat obrolan.",
        "Kembalikan HANYA JSON sesuai schema.",
      ].join("\n");

      const userPrompt = [
        `Topik voting: ${resolvedTopic}`,
        room.agendas.length > 0
          ? `Agenda rapat:\n${formatAgendaList(room.agendas)}`
          : "",
        "",
        "Riwayat obrolan terbaru:",
        formatHistoryForPrompt(room.messages, 16),
      ]
        .filter(Boolean)
        .join("\n");

      try {
        const raw = await voteClient.castVotes({
          systemInstruction,
          userPrompt,
          model: deps.model ?? env.GEMINI_MODEL,
          signal: controller.signal,
        });
        const parsed = JSON.parse(extractJsonText(raw)) as {
          topic?: unknown;
          summary?: unknown;
          votes?: unknown;
        };

        if (Array.isArray(parsed.votes)) {
          const seen = new Set<string>();
          const normalizedVotes: BoardVoteEntry[] = [];
          for (const item of parsed.votes) {
            if (!item || typeof item !== "object") continue;
            const rec = item as Record<string, unknown>;
            const roleId = typeof rec.role_id === "string" ? rec.role_id : "";
            const stance = rec.stance;
            const reason =
              typeof rec.reason === "string"
                ? sanitizeBoardChatText(rec.reason).slice(0, 260)
                : "";
            if (
              !VOTING_BOARD_ROLES.includes(roleId as BoardSelectableRoleId) ||
              seen.has(roleId) ||
              (stance !== "approve" &&
                stance !== "conditional" &&
                stance !== "reject") ||
              !reason
            ) {
              continue;
            }
            seen.add(roleId);
            normalizedVotes.push({
              role_id: roleId as BoardSelectableRoleId,
              speaker_name: getBoardSpeakerName(roleId as BoardSelectableRoleId),
              stance: stance as BoardVoteStance,
              reason,
            });
          }

          if (normalizedVotes.length >= 3) {
            const counts = { approve: 0, conditional: 0, reject: 0 };
            for (const v of normalizedVotes) {
              counts[v.stance] += 1;
            }
            const topicText =
              typeof parsed.topic === "string" && parsed.topic.trim()
                ? sanitizeBoardChatText(parsed.topic).slice(0, 300)
                : resolvedTopic;
            const summaryText =
              typeof parsed.summary === "string" && parsed.summary.trim()
                ? sanitizeBoardChatText(parsed.summary).slice(0, 380)
                : `Hasil voting: ${counts.approve} setuju, ${counts.conditional} bersyarat, ${counts.reject} tidak setuju.`;
            voteCard = {
              topic: topicText,
              summary: summaryText,
              counts,
              votes: normalizedVotes,
              created_at: createdAtIso,
            };
          }
        }
      } catch (error) {
        console.error("[board] vote generation failed, using fallback:", error);
      }
    }

    if (!voteCard) {
      voteCard = buildDeterministicFallbackVotes(resolvedTopic, createdAtIso);
    }

    const messageId = randomUUID();
    const canonicalText = `Hasil Voting Direksi (${voteCard.topic}): ${voteCard.counts.approve} Setuju, ${voteCard.counts.conditional} Bersyarat, ${voteCard.counts.reject} Tidak Setuju. ${voteCard.summary}`;

    const voteMessage: BoardMessage = {
      id: messageId,
      roomId,
      senderId: "moderator",
      senderName: BOARD_PERSONAS.moderator.name,
      content: canonicalText,
      timestamp: nowMs,
      isStreaming: false,
    };

    const persistMessage = deps.persistMessage ?? defaultPersistBoardMessage;
    appendBoardMessage(roomId, voteMessage);
    await persistMessage(voteMessage, {
      kind: "board_vote",
      vote_card: voteCard,
    });

    room.emit({
      type: "board.vote",
      payload: {
        room_id: roomId,
        message_id: messageId,
        speaker_id: "moderator",
        speaker_name: BOARD_PERSONAS.moderator.name,
        text: canonicalText,
        vote_card: voteCard,
        created_at: createdAtIso,
      },
    });

    return {
      messageId,
      voteCard,
      createdAt: createdAtIso,
    };
  } finally {
    room.isProcessing = prevProcessing && Boolean(room.abortController);
    room.activeSpeakers = [];
    emitBoardState(room);
  }
}
