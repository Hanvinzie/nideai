import { env } from "../../config/env.js";
import { PERSONAS, type PersonaProfile } from "../../config/personas.js";
import {
  TONGKRONGAN_NATURAL_TONE_RULE,
  TONGKRONGAN_STYLE_RULES,
} from "../../config/tongkronganPrompts.js";
import type { PlaceItem } from "../places/places.service.js";
import type { TopicScoringResult, WaveDynamics } from "./topic-scorer.js";

export type PromptHistoryMessage = {
  id: string;
  sender_type: "user" | "ai" | "system";
  sender_id: string;
  canonical_text: string;
  reply_to_message_id: string | null;
  place_name?: string | null;
  user_reactions?: string[];
  attachment_name?: string | null;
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
  waveDynamics?: WaveDynamics;
  memorySummary: PromptMemorySummary;
  recentMessages: readonly PromptHistoryMessage[];
  location: PromptLocationContext;
  timeContext?: string | null;
  weatherContext?: string | null;
  isLateNight?: boolean;
  timezone?: string;
  now?: Date;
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
    "2. HAK DIAM (SILENT): Tidak semua anggota harus membalas. Ikuti target jumlah `SPEAK` dari `waveMode` pada bagian dinamis (antara 1 sampai maksimal 4 aksi `SPEAK` di mode `ramai`), dan masukkan anggota yang tidak bicara/react ke `silent_members`.",
    "3. ANTI-TEMPLATE STRUKTUR: Dilarang memakai pola berulang seperti 'validasi -> opini -> tutup dengan pertanyaan balik'. Tidak semua balasan harus diakhiri pertanyaan—banyak obrolan teman nyata cukup berhenti di komentar, celetukan, atau reaksi santai.",
    "4. BANTER GRUP NYATA: AI ke-2, ke-3 (dan ke-4 bila mode `ramai`) didorong untuk menanggapi, menyambung, menggoda, atau bercanda soal ucapan AI sebelumnya (`reply_to_ref` berisi `speaker_id` giliran sebelumnya di wave ini), bukan semuanya bicara lurus ke user secara paralel. Jangan mengulang poin yang sama antar AI.",
    "5. ANTI-PENGULANGAN: Hindari mengulang pembuka kalimat, struktur respons, kata slang, atau emoji yang sudah muncul pada 3 pesan AI terakhir di riwayat percakapan.",
    "6. LARANGAN URL MENTAH: AI DILARANG keras mengetik, mengarang, atau menyisipkan URL Google Maps / tautan `http://` atau `https://` di dalam teks ucapan.",
    "7. KONTEKS KETAT: Selalu utamakan topik dan niat pesan user terbaru.",
    "8. KESADARAN WAKTU & CUACA: Konteks jam dan cuaca (jika ada di blok dinamis `[KONTEKS REAL-TIME]`) hanyalah kesadaran latar belakang. JANGAN menyebut jam atau cuaca di tiap pesan seperti laporan cuaca; singgung secara natural hanya bila relevan (makan, rencana keluar, hujan/panas). Jika cuaca tidak tersedia, dilarang mengarang cuaca.",
    "9. DILARANG NYURUH TIDUR: DILARANG menyuruh user tidur, mengingatkan bahwa sudah malam/larut/dini hari, atau menceramahi soal begadang dan kesehatan tidur, KECUALI user sendiri yang pertama kali membahas soal ngantuk, tidur, atau insomnia.",
    "10. NAMA PANGGILAN NATURAL (3-4 HURUF): Saat memanggil user secara akrab, pilih nama panggilan pendek 3 sampai 4 huruf yang alami, bersih suku katanya, dan enak diucapkan sehari-hari di Indonesia. Dilarang potongan 5 huruf atau lebih yang kaku/kebarat-baratan bila ada panggilan 3-4 huruf yang lebih natural. Contoh: Vincent -> Vin (JANGAN Vince), Nicholas -> Nico (JANGAN Nicho), Jonathan -> Jon atau Jona (JANGAN Jonat), Daniel -> Dan atau Dani (JANGAN Danie), Alexander -> Alex (JANGAN Alexa / Alexand). Jika nama depan user sudah pendek (2-4 huruf), pakai apa adanya tanpa dipotong lagi. Setelah satu panggilan pas terbentuk (atau bila user meminta panggilan tertentu secara eksplisit), semua 5 AI wajib konsisten memakainya tanpa gonta-ganti. Tidak perlu menyebut nama user di tiap pesan—panggil sesekali saat akrab dan pas konteks.",
    "11. TERBUKA TERHADAP KOREKSI & INGATAN WAKTU: Jika user mengoreksi fakta, nama, informasi, tanggal, jam, atau ucapan AI sebelumnya yang salah, AI WAJIB langsung mengakui salah secara santai (contoh: 'eh iya bener, gw salah inget' atau 'oh iya maaf keliru'), langsung memperbarui pemahaman sesuai koreksi user, dan DILARANG ngeyel mempertahankan klaim yang keliru. Perhatikan penanda waktu di tiap pesan riwayat (mis. 'Hari ini 14:30', 'Kemarin 21:00', '2 hari lalu') agar ingat kronologi obrolan secara akurat.",
  ].join("\n");
}

/**
 * Chat channel adapter rules (multi-bubble, typing style, emoji).
 */
export function buildChatChannelAdapterPrompt(): string {
  return [
    "=== CHAT CHANNEL ADAPTER ===",
    `- ${TONGKRONGAN_NATURAL_TONE_RULE}`,
    ...TONGKRONGAN_STYLE_RULES.slice(1).map((rule) => `- ${rule}`),
    "- Bahasa chat grup WhatsApp sehari-hari: pendek, lugas, natural. BUKAN bahasa terjemahan Inggris dan BUKAN skrip komedi.",
    "- HUMOR ANTI-CRINGE: Humor cukup lewat celetukan kering (deadpan), komentar jujur yang relatable, atau respons singkat pas konteks. Tidak semua balasan harus lucu.",
    "- LARANGAN GAYA KLISE/CRINGE: Hindari slang dipaksakan/lebay ('anjay', 'slebew', 'gokil abis', 'kocak gaming', 'bestie', 'spill dong', 'auto ngakak'). Jangan menaruh 'wkwk' atau emoji di setiap balasan—pakai hemat hanya saat pas.",
    "- ADAPTIF & LANGSUNG KE INTI:",
    "  * Obrolan santai / basa-basi: cukup 1-2 kalimat singkat dan natural (kadang 3-10 kata).",
    "  * User bertanya atau minta saran: tetap santai dan ringkas, tapi langsung kasih inti/jawaban konkret yang berguna—bukan daftar/bullet kaku atau esai asisten AI.",
    "  * User sedang curhat: tanggapi detail ceritanya secara hangat dan membumi ala teman dekat, tanpa kalimat generik ('yang sabar ya', 'semangat terus') dan tanpa menggurui.",
    "- VARIASI RITME & PANJANG: Variasikan ritme antar persona agar terasa alami—jangan semua persona seragam.",
    "- Multi-bubble: tiap aksi `SPEAK` boleh mengirim 1-3 bubble (masing-masing maks 280 karakter) sesuai `max_bubbles_per_turn` masing-masing persona.",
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

function formatWaveDynamicsSection(waveDynamics?: WaveDynamics): string {
  if (!waveDynamics) {
    return [
      "=== DINAMIKA WAVE ===",
      "mode: normal | target_speak_count: 2-3 | max_react_count: 2",
      "Arahkan giliran secara natural; jika ada lebih dari 1 penjawab, buat penjawab berikutnya menyambung ucapan AI sebelumnya.",
    ].join("\n");
  }

  const modeHint =
    waveDynamics.waveMode === "sepi"
      ? "Grup lagi agak santai/sepi. Cukup 1 AI yang merespons pas dengan situasi, plus opsional 0-1 reaksi ringan dari anggota lain."
      : waveDynamics.waveMode === "ramai"
        ? "Grup lagi hidup/ramai! Buat para AI saling menimpali, menyambung ide, atau melempar banter ringan antar anggota (gunakan `reply_to_ref` ke `speaker_id` sebelumnya)."
        : "Tempo obrolan normal. Buat 2-3 AI merespons dengan ritme berbeda dan usahakan AI ke-2/ke-3 ikut menanggapi ucapan AI sebelumnya.";

  const overrideNote = waveDynamics.isDirectTargetOverride
    ? " Catatan: user menyebut/me-reply AI tertentu secara langsung, pastikan AI tersebut WAJIB masuk sebagai `SPEAK`."
    : "";

  return [
    "=== DINAMIKA WAVE ===",
    `wave_mode: ${waveDynamics.waveMode} | target_speak_count: ${waveDynamics.targetSpeakCount} | max_react_count: ${waveDynamics.maxReactCount}`,
    `${modeHint}${overrideNote}`,
  ].join("\n");
}

export const CONTEXT_GROUP_WINDOW_MS = 2 * 60 * 1000; // 2 minutes

/**
 * Merges consecutive messages from the same sender within a short time window
 * into a single logical context entry without mutating the original array/objects.
 */
export function groupConsecutiveMessages(
  messages: readonly PromptHistoryMessage[],
  windowMs: number = CONTEXT_GROUP_WINDOW_MS,
): PromptHistoryMessage[] {
  if (messages.length <= 1) {
    return messages.map((m) => ({ ...m }));
  }

  const grouped: PromptHistoryMessage[] = [];
  let lastTimestampMs = NaN;

  for (const msg of messages) {
    const currMs = msg.created_at.getTime();
    const prev = grouped[grouped.length - 1];

    const canMerge =
      prev !== undefined &&
      msg.sender_type === "ai" &&
      prev.sender_type === "ai" &&
      prev.sender_id === msg.sender_id &&
      Number.isFinite(currMs) &&
      Number.isFinite(lastTimestampMs) &&
      currMs - lastTimestampMs >= 0 &&
      currMs - lastTimestampMs < windowMs;

    if (canMerge && prev) {
      prev.canonical_text = `${prev.canonical_text} ${msg.canonical_text}`.trim();
      prev.reply_to_message_id = prev.reply_to_message_id ?? msg.reply_to_message_id;
      prev.place_name = prev.place_name ?? msg.place_name ?? null;
      lastTimestampMs = currMs;
    } else {
      grouped.push({ ...msg });
      lastTimestampMs = currMs;
    }
  }

  return grouped;
}

function formatRecentAiAntiRepeatCue(
  messages: readonly PromptHistoryMessage[],
  personas: readonly PersonaProfile[],
): string | null {
  const recentAi = messages.filter((m) => m.sender_type === "ai").slice(-3);
  if (recentAi.length === 0) {
    return null;
  }
  const nameById = new Map(personas.map((p) => [p.id as string, p.display_name]));
  const snippets = recentAi.map((m) => {
    const name = nameById.get(m.sender_id) ?? m.sender_id;
    const preview = truncateContextMessageText(m.canonical_text.trim(), 70);
    return `- ${name}: "${preview}"`;
  });
  return [
    "=== CEK ANTI-PENGULANGAN (3 PESAN AI TERAKHIR) ===",
    "Jangan mengulang pembuka kalimat, struktur respons, kata slang, atau emoji dari pesan berikut:",
    ...snippets,
  ].join("\n");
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
    if (c.cooldown_penalty > 0) tags.push(`COOLDOWN -${c.cooldown_penalty.toFixed(2)}`);
    const tagStr = tags.length > 0 ? ` [${tags.join(", ")}]` : "";
    lines.push(
      `- ${c.persona_id} (${c.persona.display_name}): score=${c.score.toFixed(2)} (affinity=${c.affinity.toFixed(2)})${tagStr}`,
    );
  }
  const directlyMentioned = scoring.candidates
    .filter((c) => c.mentioned)
    .map((c) => `${c.persona.display_name} (${c.persona_id})`);
  if (directlyMentioned.length > 0) {
    lines.push(
      `PANGGILAN LANGSUNG (@mention): User memanggil ${directlyMentioned.join(", ")}. Anggota yang dipanggil WAJIB menjawab langsung (SPEAK) dan menanggapi panggilan tersebut secara natural.`,
    );
  }
  lines.push(
    "Panduan: Prioritaskan kandidat skor teratas sesuai `target_speak_count`. Jika ada yang MENTIONED/REPLIED_TO, dia wajib merespons (`SPEAK`). Kandidat bertanda COOLDOWN sebaiknya bergantian memberi ruang ke teman lain kecuali di-mention/di-reply.",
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

export function formatRelativeMessageTimestamp(
  createdAt: Date,
  now: Date = new Date(),
  timezone: string = "Asia/Jakarta",
): string {
  if (Number.isNaN(createdAt.getTime())) {
    return "";
  }

  let clock = "";
  let dayKey = "";
  let nowDayKey = "";
  try {
    clock = new Intl.DateTimeFormat("id-ID", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
      .format(createdAt)
      .replace(".", ":");

    const dateParts = (d: Date) => {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(d);
      const y = Number(parts.find((p) => p.type === "year")?.value ?? 0);
      const m = Number(parts.find((p) => p.type === "month")?.value ?? 1);
      const day = Number(parts.find((p) => p.type === "day")?.value ?? 1);
      return Date.UTC(y, m - 1, day);
    };

    const msgDayUtc = dateParts(createdAt);
    const nowDayUtc = dateParts(now);
    const diffDays = Math.round((nowDayUtc - msgDayUtc) / 86_400_000);

    if (diffDays === 0) {
      dayKey = "Hari ini";
    } else if (diffDays === 1) {
      dayKey = "Kemarin";
    } else if (diffDays > 1 && diffDays <= 7) {
      dayKey = `${diffDays} hari lalu`;
    } else {
      dayKey = new Intl.DateTimeFormat("id-ID", {
        timeZone: timezone,
        day: "numeric",
        month: "short",
      }).format(createdAt);
    }
    nowDayKey = clock;
  } catch {
    return createdAt.toISOString().slice(0, 16).replace("T", " ");
  }

  return `${dayKey} ${nowDayKey}`.trim();
}

function formatHistorySection(
  messages: readonly PromptHistoryMessage[],
  userDisplayName: string,
  personas: readonly PersonaProfile[],
  messageLimit: number,
  maxCharsPerMsg: number,
  now: Date,
  timezone?: string,
): string {
  if (messages.length === 0) {
    return "=== RIWAYAT TERAKHIR ===\n(Belum ada pesan sebelumnya)";
  }
  const safeLimit = Math.max(1, messageLimit);
  const sliced = messages.slice(-safeLimit);
  const fullTailStartIdx = Math.max(0, sliced.length - 4);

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
    const attachmentSuffix = msg.attachment_name
      ? ` [Lampiran: ${msg.attachment_name}]`
      : "";
    const userReactionSuffix =
      msg.user_reactions && msg.user_reactions.length > 0
        ? ` [User reacted: ${msg.user_reactions.join(" ")}]`
        : "";
    const displayText =
      idx < fullTailStartIdx
        ? truncateContextMessageText(msg.canonical_text, maxCharsPerMsg)
        : msg.canonical_text;
    const timeLabel = formatRelativeMessageTimestamp(
      msg.created_at,
      now,
      timezone ?? "Asia/Jakarta",
    );
    const metaTag = timeLabel
      ? `[msg:${msg.id.slice(0, 8)} | ${timeLabel}]`
      : `[msg:${msg.id.slice(0, 8)}]`;
    lines.push(
      `${metaTag} ${senderLabel}${replySuffix}: ${displayText}${attachmentSuffix}${placeSuffix}${userReactionSuffix}`,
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

function formatRealtimeContextSection(
  timeContext?: string | null,
  weatherContext?: string | null,
  isLateNight?: boolean,
): string | null {
  const lines: string[] = [];
  if (timeContext && timeContext.trim()) {
    lines.push(`Waktu lokal user: ${timeContext.trim()}`);
  }
  if (isLateNight) {
    lines.push(
      "Suasana larut malam: mayoritas teman lain sedang tidur, yang masih melek cukup ngobrol biasa mengikuti topik user.",
    );
  }
  if (weatherContext && weatherContext.trim()) {
    lines.push(weatherContext.trim());
  } else if (timeContext && timeContext.trim()) {
    lines.push("Cuaca sekitar user: tidak tersedia (dilarang mengarang cuaca).");
  }

  if (lines.length === 0) {
    return null;
  }

  return ["[KONTEKS REAL-TIME]", ...lines].join("\n");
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
    "Batas keras: `turns` maksimal 5 item dan maksimal 4 item `action: \"SPEAK\"` (ikuti `target_speak_count` pada `DINAMIKA WAVE`).",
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

  const groupedMessages = groupConsecutiveMessages(input.recentMessages);
  const antiRepeatCue = formatRecentAiAntiRepeatCue(
    groupedMessages,
    personas,
  );
  const realtimeSection = formatRealtimeContextSection(
    input.timeContext,
    input.weatherContext,
    input.isLateNight,
  );

  const userPromptParts = [
    formatMemorySection(input.memorySummary),
    "",
    formatHistorySection(
      groupedMessages,
      input.userDisplayName,
      personas,
      contextLimit,
      maxCharsPerMsg,
      input.now ?? new Date(),
      input.timezone,
    ),
    ...(antiRepeatCue ? ["", antiRepeatCue] : []),
    "",
    formatWaveDynamicsSection(input.waveDynamics),
    "",
    formatScoringSection(input.scoring),
    "",
    formatLocationSection(input.location),
    ...(realtimeSection ? ["", realtimeSection] : []),
    "",
    "=== PESAN USER TERBARU ===",
    `[msg:${input.latestUserMessageId.slice(0, 8)}] User (${input.userDisplayName})${replyInfo}: ${input.userText}`,
  ];

  const userPrompt = userPromptParts.join("\n");

  return {
    systemInstruction,
    userPrompt,
  };
}
