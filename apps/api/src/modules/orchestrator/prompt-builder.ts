import { env } from "../../config/env.js";
import { PERSONAS, type PersonaProfile } from "../../config/personas.js";
import type { PlaceItem } from "../places/places.service.js";
import type { TopicScoringResult } from "./topic-scorer.js";

export type PromptHistoryMessage = {
  id: string;
  sender_type: "user" | "ai" | "system";
  sender_id: string;
  canonical_text: string;
  reply_to_message_id: string | null;
  place_name?: string | null;
  created_at: Date;
};

export type PromptMemorySummary = {
  summary_text: string;
  user_facts_json: Record<string, unknown>;
} | null;

export type PromptLocationContext = {
  is_location_topic: boolean;
  is_map_confirm: boolean;
  user_has_location: boolean;
  places_available: boolean;
  places: readonly PlaceItem[];
};

export type BuildScenePromptInput = {
  userText: string;
  userDisplayName: string;
  latestUserMessageId: string;
  replyToMessageId: string | null;
  scoring: TopicScoringResult;
  memorySummary: PromptMemorySummary;
  recentMessages: readonly PromptHistoryMessage[];
  location: PromptLocationContext;
  personas?: readonly PersonaProfile[];
  contextMessageLimit?: number;
  contextMaxCharsPerMsg?: number;
};

export type BuiltScenePrompt = {
  systemInstruction: string;
  userPrompt: string;
};

/**
 * Core rules shared across channels (chat now, voice in Phase 2).
 */
export function buildCoreRulesPrompt(): string {
  return [
    "=== CORE GROUP RULES ===",
    "Kamu adalah sutradara percakapan grup tongkrongan berisi 5 teman dekat AI (Raka, Sari, Bima, Nadia, Doni) dan 1 user manusia.",
    "ATURAN WAJIB:",
    "1. ANTI-ASISTEN: Dilarang keras berbicara seperti asisten AI, customer service, atau chatbot (jangan katakan 'Sebagai AI', 'Ada yang bisa saya bantu?', jangan pakai daftar bernomor/bullet panjang atau salam formal).",
    "2. HAK DIAM (SILENT): Tidak semua anggota harus membalas. Buat 0 sampai maksimal 3 aksi SPEAK dalam `turns`, dan masukkan anggota yang tidak bicara ke `silent_members`. Anggota dengan skor rendah sebaiknya masuk `silent_members` atau cukup `REACT` dengan 1 emoji.",
    "3. DINAMIKA ALAMI: Anggota boleh saling menimpali (`reply_to_ref` berisi `speaker_id` giliran sebelumnya di wave ini, atau `\"user_latest\"` untuk membalas pesan user terbaru). Jangan mengulang poin yang sama antar AI.",
    "4. LARANGAN URL MENTAH: AI DILARANG keras mengetik, mengarang, atau menyisipkan URL Google Maps / tautan `http://` atau `https://` di dalam teks ucapan.",
    "5. KONTEKS KETAT: Selalu utamakan topik dan niat pesan user terbaru.",
  ].join("\n");
}

/**
 * Chat channel adapter rules (multi-bubble, typing style, emoji).
 */
export function buildChatChannelAdapterPrompt(): string {
  return [
    "=== CHAT CHANNEL ADAPTER ===",
    "- Format teks chat grup kasual WhatsApp/Telegram: singkat, natural, tidak kaku.",
    "- Multi-bubble: tiap aksi `SPEAK` boleh mengirim 1-3 bubble pendek (masing-masing maks 280 karakter) sesuai `max_bubbles_per_turn` masing-masing persona. Jangan menulis paragraf panjang.",
    "- Gunakan gaya bahasa, huruf besar/kecil, tanda baca, slang, dan kebiasaan emoji tiap persona secara konsisten.",
    "- Jika aksi adalah `REACT`, isi `emoji` (1 emoji) dan JANGAN isi `bubbles`.",
    "- Jika aksi adalah `SPEAK`, isi `bubbles` (array 1-3 string pendek) dan JANGAN isi `emoji`.",
  ].join("\n");
}

function formatPersonasSection(personas: readonly PersonaProfile[]): string {
  const lines = ["=== PROFIL 5 PERSONA ==="];
  for (const p of personas) {
    lines.push(
      [
        `- ${p.id} (${p.display_name}, @${p.short_handle}) — ${p.role_label}`,
        `  Kepribadian: ${p.core.personality_prompt}`,
        `  Selera makan: ${p.core.food_taste.join(", ")}`,
        `  Gaya chat: kata ganti=${p.chat_style.pronouns}; casing=${p.chat_style.casing}; tanda baca=${p.chat_style.punctuation}; slang=${p.chat_style.slang_examples.join(", ")}; pola bubble=${p.chat_style.bubble_pattern} (maks ${p.chat_style.max_bubbles_per_turn} bubble); emoji=${p.chat_style.emoji_habit}`,
      ].join("\n"),
    );
  }
  return lines.join("\n");
}

function formatScoringSection(scoring: TopicScoringResult): string {
  const lines = [
    "=== HINT KANDIDAT & TOPIK ===",
    `Klasifikasi topik pesan terbaru: ${scoring.topic}`,
    "Urutan kecenderungan bicara (tertinggi -> terendah):",
  ];
  for (const c of scoring.candidates) {
    const tags: string[] = [];
    if (c.mentioned) tags.push("MENTIONED");
    if (c.replied_to) tags.push("REPLIED_TO");
    const tagStr = tags.length > 0 ? ` [${tags.join(", ")}]` : "";
    lines.push(
      `- ${c.persona_id} (${c.persona.display_name}): score=${c.score.toFixed(2)} (affinity=${c.affinity.toFixed(2)})${tagStr}`,
    );
  }
  lines.push(
    "Panduan: Prioritaskan kandidat skor teratas untuk memimpin balasan. Jika ada yang MENTIONED/REPLIED_TO, dia wajib merespons. Kandidat skor rendah (<0.40) sebaiknya diam (`silent_members`) atau cukup `REACT`.",
  );
  return lines.join("\n");
}

function formatMemorySection(memory: PromptMemorySummary): string {
  if (!memory) {
    return "=== MEMORI JANGKA MENENGAH ===\n(Belum ada ringkasan percakapan sebelumnya)";
  }
  const facts = Object.keys(memory.user_facts_json).length > 0
    ? JSON.stringify(memory.user_facts_json)
    : "{}";
  return [
    "=== MEMORI JANGKA MENENGAH ===",
    `Ringkasan: ${memory.summary_text}`,
    `Fakta user: ${facts}`,
  ].join("\n");
}

export function truncateContextMessageText(
  text: string,
  maxChars: number,
): string {
  if (maxChars <= 0 || text.length <= maxChars) {
    return text;
  }
  if (maxChars <= 3) {
    return "...".slice(0, maxChars);
  }
  const cut = text.slice(0, maxChars - 3).trimEnd();
  return `${cut}...`;
}

function formatHistorySection(
  messages: readonly PromptHistoryMessage[],
  userDisplayName: string,
  personas: readonly PersonaProfile[],
  messageLimit: number,
  maxCharsPerMsg: number,
): string {
  if (messages.length === 0) {
    return "=== RIWAYAT TERAKHIR ===\n(Belum ada pesan sebelumnya)";
  }
  const safeLimit = Math.max(1, messageLimit);
  const sliced = messages.slice(-safeLimit);
  const fullTailStartIdx = Math.max(0, sliced.length - 2);

  const nameById = new Map(personas.map((p) => [p.id as string, p.display_name]));
  const lines = [`=== ${sliced.length} PESAN TERAKHIR ===`];
  sliced.forEach((msg, idx) => {
    const senderLabel =
      msg.sender_type === "user"
        ? `User (${userDisplayName})`
        : msg.sender_type === "ai"
          ? `${nameById.get(msg.sender_id) ?? msg.sender_id} [${msg.sender_id}]`
          : "System";
    const replySuffix = msg.reply_to_message_id
      ? ` (reply ke msg:${msg.reply_to_message_id.slice(0, 8)})`
      : "";
    const placeSuffix = msg.place_name ? ` [PlaceCard: ${msg.place_name}]` : "";
    const displayText =
      idx < fullTailStartIdx
        ? truncateContextMessageText(msg.canonical_text, maxCharsPerMsg)
        : msg.canonical_text;
    lines.push(
      `[msg:${msg.id.slice(0, 8)}] ${senderLabel}${replySuffix}: ${displayText}${placeSuffix}`,
    );
  });
  return lines.join("\n");
}

function formatLocationSection(location: PromptLocationContext): string {
  const lines = ["=== ATURAN LOKASI & REKOMENDASI TEMPAT ==="];

  if (location.places_available && location.places.length > 0) {
    lines.push("Status: places_available = true. Daftar tempat nyata terverifikasi di sekitar user:");
    location.places.slice(0, 5).forEach((place, idx) => {
      const refId = `p${idx + 1}`;
      lines.push(
        `- ${refId}: ${place.name} | Kategori: ${place.category} | Alamat: ${place.short_address}`,
      );
    });
    lines.push(
      "Instruksi:",
      "- Sarankan maksimal 1 tempat dari daftar p1..p5 yang paling cocok dengan `food_taste` persona yang berbicara, secara kasual dan TANPA menulis URL mentah.",
      "- Jika user sudah mengonfirmasi / minta link/alamat/lokasi (atau langsung meminta rekomendasi tempat siap klik), set `attach_place_card: true` dan isi `referenced_place_id` dengan ID (`p1`..`p5`) yang sesuai, serta `maps_search_query: null`.",
      "- Jika baru menawarkan atau menyebut santai dan belum diminta kirim kartu/link, set `attach_place_card: false`.",
    );
    return lines.join("\n");
  }

  if (location.is_location_topic || location.is_map_confirm) {
    lines.push(
      `Status: places_available = false (user_has_location=${String(location.user_has_location)}).`,
      "ATURAN KERAS (ANTI-HALUSINASI):",
      "- DILARANG KERAS mengarang nama warung/restoran/kafe spesifik, alamat jalan, atau URL Google Maps apa pun.",
      "- Cukup sarankan jenis/kategori makanan sesuai `food_taste` persona (misalnya 'sate madura', 'nasi goreng tek-tek', 'kopi susu') dan tawarkan untuk mengirim tautan pencarian Google Maps (atau tanyakan daerahnya secara natural jika perlu).",
      "- Saat user mengiyakan/meminta tautan/link pencarian, set `attach_place_card: true`, `referenced_place_id: null`, dan isi `maps_search_query` dengan query pencarian singkat (MAKSIMAL 3 sampai 5 kata, TANPA URL, contoh: `sate madura terdekat` atau `bakmi ayam enak`).",
    );
    if (location.is_map_confirm) {
      lines.push(
        "PENTING: Pesan user terbaru adalah konfirmasi meminta tautan pencarian Google Maps. Pada giliran SPEAK utama yang mengirim/menawarkan tautan, WAJIB set `attach_place_card: true`, `referenced_place_id: null`, dan isi `maps_search_query` dengan 2 sampai 5 kata makanan/tempat dari percakapan sebelumnya (contoh: `sate madura terdekat`). Jangan biarkan `maps_search_query` null.",
      );
    }
    return lines.join("\n");
  }

  lines.push(
    "Topik ini bukan permintaan tempat/lokasi. Set `attach_place_card: false`, `referenced_place_id: null`, `maps_search_query: null`.",
  );
  return lines.join("\n");
}

function formatOutputSchemaSection(): string {
  return [
    "=== FORMAT OUTPUT JSON WAJIB ===",
    "Kembalikan HANYA JSON valid dengan struktur:",
    "{",
    '  "turns": [',
    "    {",
    '      "speaker_id": "ai_raka" | "ai_sari" | "ai_bima" | "ai_nadia" | "ai_doni",',
    '      "reply_to_ref": "user_latest" | "ai_raka" | "ai_sari" | "ai_bima" | "ai_nadia" | "ai_doni" | null,',
    '      "action": "SPEAK" | "REACT",',
    '      "bubbles": ["teks singkat..."], // wajib untuk SPEAK (1-3 item, maks 280 char/item)',
    '      "emoji": "🔥", // wajib untuk REACT (1 emoji)',
    '      "referenced_place_id": "p1" | "p2" | "p3" | "p4" | "p5" | null,',
    '      "attach_place_card": false,',
    '      "maps_search_query": "sate madura terdekat" | null // hanya jika places_available=false & attach_place_card=true (3-5 kata, tanpa URL)',
    "    }",
    "  ],",
    '  "silent_members": ["ai_doni"]',
    "}",
    "Batas keras: `turns` maksimal 5 item dan maksimal 3 item `action: \"SPEAK\"`.",
  ].join("\n");
}

export function buildScenePrompt(
  input: BuildScenePromptInput,
): BuiltScenePrompt {
  const personas = input.personas ?? PERSONAS;

  const systemInstruction = [
    buildCoreRulesPrompt(),
    "",
    buildChatChannelAdapterPrompt(),
    "",
    formatPersonasSection(personas),
    "",
    formatOutputSchemaSection(),
  ].join("\n");

  const replyInfo = input.replyToMessageId
    ? ` (user sedang me-reply pesan id=${input.replyToMessageId.slice(0, 8)})`
    : "";

  const contextLimit = input.contextMessageLimit ?? env.CONTEXT_MESSAGE_LIMIT;
  const maxCharsPerMsg =
    input.contextMaxCharsPerMsg ?? env.CONTEXT_MAX_CHARS_PER_MSG;

  const userPrompt = [
    formatMemorySection(input.memorySummary),
    "",
    formatHistorySection(
      input.recentMessages,
      input.userDisplayName,
      personas,
      contextLimit,
      maxCharsPerMsg,
    ),
    "",
    formatScoringSection(input.scoring),
    "",
    formatLocationSection(input.location),
    "",
    "=== PESAN USER TERBARU ===",
    `[msg:${input.latestUserMessageId.slice(0, 8)}] User (${input.userDisplayName})${replyInfo}: ${input.userText}`,
  ].join("\n");

  return {
    systemInstruction,
    userPrompt,
  };
}
