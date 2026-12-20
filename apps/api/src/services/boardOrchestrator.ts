import { GoogleGenAI, Type, type Schema } from "@google/genai";
import type {
  BoardAiRoleId,
  BoardRoleId,
  BoardSelectableRoleId,
} from "@app/shared-contracts";
import { BOARD_SELECTABLE_ROLE_IDS } from "../config/boardPersonas.js";
import { env } from "../config/env.js";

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

export interface BoardLlmSelectorClient {
  generateJsonArray(params: {
    systemInstruction: string;
    userPrompt: string;
    model: string;
  }): Promise<string>;
}

const VALID_SELECTABLE_SET = new Set<string>(BOARD_SELECTABLE_ROLE_IDS);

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
    async generateJsonArray({ systemInstruction, userPrompt, model }) {
      const response = await ai.models.generateContent({
        model,
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: SPEAKER_ARRAY_SCHEMA,
          temperature: 0.2,
          maxOutputTokens: 64,
        },
      });
      return response.text ?? "";
    },
  };
}

function formatHistoryForSelection(
  history: readonly BoardMessage[],
  maxMessages = 8,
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
    if (mode === "rebuttal" && excludeLastSpeaker && normalized === excludeLastSpeaker) {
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
    formatHistoryForSelection(history),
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
