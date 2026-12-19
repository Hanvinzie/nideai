import type { PersonaId, TopicAffinity } from "@app/shared-contracts";
import { PERSONAS, type PersonaProfile } from "../../config/personas.js";
import { detectLocalIntent } from "../places/places.service.js";

export type TopicCategory = keyof TopicAffinity;

export const DIRECT_TARGET_BONUS = 0.5;
export const SCORE_JITTER_AMPLITUDE = 0.12;
export const RECENCY_COOLDOWN_PENALTY = 0.14;
export const RECENCY_LOOKBACK_TURNS = 2;
export const MAX_COOLDOWN_TURNS = 2;
export const WAVE_SEPI_THRESHOLD = 0.18;
export const WAVE_NORMAL_THRESHOLD = 0.75;
export const LATE_NIGHT_SEPI_THRESHOLD = 0.55;
export const LATE_NIGHT_DONI_COOLDOWN_FACTOR = 0.25;
export const PERSONA_ACTIVITY_BOOST: Readonly<Partial<Record<PersonaId, number>>> = {
  ai_doni: 0.05,
};
export const LATE_NIGHT_ACTIVITY_OFFSETS: Readonly<Partial<Record<PersonaId, number>>> = {
  ai_doni: 0.45,
  ai_raka: -0.1,
  ai_nadia: -0.1,
  ai_sari: -0.6,
  ai_bima: -0.6,
};

export type WaveMode = "sepi" | "normal" | "ramai";

export type WaveDynamics = {
  waveMode: WaveMode;
  targetSpeakCount: number;
  maxReactCount: number;
  isDirectTargetOverride: boolean;
};

const CAREER_FINANCE_PATTERNS: readonly RegExp[] = [
  /\b(karier|karir|kerja|kerjaan|kantor|resign|interview|wawancara|lamaran|cv|portofolio|promosi|naik jabatan|rekan kerja|atasan|bos|startup|freelance|bisnis|usaha|side hustle)\b/i,
  /\b(gaji|duit|uang|finansial|keuangan|nabung|tabungan|investasi|saham|reksadana|crypto|kripto|kpr|cicilan|utang|hutang|pinjol|budget|pengeluaran|pajak|dana darurat)\b/i,
];

const HEAVY_TOPIC_PATTERNS: readonly RegExp[] = [
  /\b(politik|pemilu|pemerintah|kebijakan|hukum|demokrasi|filosofi|filsafat|etika|moral|eksistensial|makna hidup|agama|sains|teori|logika|paradoks|psikologi|sosiologi|ekonomi makro|perang|krisis|masa depan ai)\b/i,
  /\b(dilema|prinsip hidup|debat|opini serius|konsekuensi|keputusan besar|pindah negara|nikah atau|kuliah s2)\b/i,
];

const CURHAT_PATTERNS: readonly RegExp[] = [
  /\b(curhat|capek|cape|lelah|stres|stress|burnout|overthinking|sedih|galau|nangis|kecewa|patah hati|putus|pacar|mantan|gebetan|pasangan|keluarga|orang tua|ortu|kesepian|cemas|takut|insecure|hampa|down|berat banget)\b/i,
  /\b(ngerasa|capek hati|ga kuat|gak kuat|bingung harus gimana|lagi drop|butuh temen cerita)\b/i,
];

export type CandidateScore = {
  persona: PersonaProfile;
  persona_id: PersonaId;
  affinity: number;
  jitter: number;
  direct_bonus: number;
  cooldown_penalty: number;
  late_night_offset: number;
  mentioned: boolean;
  replied_to: boolean;
  score: number;
};

export type TopicScoringResult = {
  topic: TopicCategory;
  candidates: CandidateScore[];
};

export type RecentSpeakerHistoryMessage = {
  sender_type: "user" | "ai" | "system";
  sender_id: string;
};

export type ScoreCandidatesInput = {
  text: string;
  replyToSenderId?: string | null;
  recentSpeakers?: readonly string[] | Readonly<Partial<Record<string, number>>>;
  isLateNight?: boolean;
  personas?: readonly PersonaProfile[];
  randomFn?: () => number;
};

export type RollWaveDynamicsInput = {
  topic?: TopicCategory;
  directTargetCount?: number;
  candidates?: readonly Pick<CandidateScore, "mentioned" | "replied_to">[];
  isLateNight?: boolean;
  randomFn?: () => number;
};

export function classifyTopic(text: string): TopicCategory {
  const normalized = text.trim();
  if (!normalized) {
    return "receh_santai";
  }

  if (detectLocalIntent(normalized)) {
    return "kuliner_lokal";
  }

  if (CAREER_FINANCE_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return "karier_finansial";
  }

  if (HEAVY_TOPIC_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return "topik_berat";
  }

  if (CURHAT_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return "curhat";
  }

  return "receh_santai";
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function isPersonaMentioned(
  text: string,
  persona: Pick<PersonaProfile, "short_handle" | "display_name">,
): boolean {
  const handle = escapeRegExp(persona.short_handle);
  const displayName = escapeRegExp(persona.display_name);
  const pattern = new RegExp(
    `(?:^|[^\\p{L}\\p{N}_])(?:@${handle}|${handle}|${displayName})(?=$|[^\\p{L}\\p{N}_])`,
    "iu",
  );
  return pattern.test(text);
}

function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function extractRecentSpeakerCounts(
  messages: readonly RecentSpeakerHistoryMessage[],
  lookbackTurns: number = RECENCY_LOOKBACK_TURNS,
): Partial<Record<PersonaId, number>> {
  const safeLookback = Math.max(0, lookbackTurns);
  const counts: Record<string, number> = {};
  if (safeLookback === 0 || messages.length === 0) {
    return counts;
  }

  let wavesSeen = 0;
  let currentWaveSpeakers = new Set<string>();

  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!msg) continue;

    if (msg.sender_type === "ai") {
      currentWaveSpeakers.add(msg.sender_id);
    } else if (msg.sender_type === "user" && currentWaveSpeakers.size > 0) {
      for (const speakerId of currentWaveSpeakers) {
        counts[speakerId] = (counts[speakerId] ?? 0) + 1;
      }
      currentWaveSpeakers = new Set<string>();
      wavesSeen += 1;
      if (wavesSeen >= safeLookback) {
        break;
      }
    }
  }

  if (wavesSeen < safeLookback && currentWaveSpeakers.size > 0) {
    for (const speakerId of currentWaveSpeakers) {
      counts[speakerId] = (counts[speakerId] ?? 0) + 1;
    }
  }

  return counts;
}

function normalizeRecentSpeakerCounts(
  recentSpeakers: ScoreCandidatesInput["recentSpeakers"],
): Map<string, number> {
  const map = new Map<string, number>();
  if (!recentSpeakers) {
    return map;
  }

  if (Array.isArray(recentSpeakers)) {
    for (const speakerId of recentSpeakers) {
      map.set(speakerId, (map.get(speakerId) ?? 0) + 1);
    }
    return map;
  }

  for (const [speakerId, count] of Object.entries(recentSpeakers)) {
    if (typeof count === "number" && count > 0) {
      map.set(speakerId, count);
    }
  }
  return map;
}

export function rollWaveDynamics(
  input: RollWaveDynamicsInput = {},
): WaveDynamics {
  const randomFn = input.randomFn ?? Math.random;
  const modeRoll = clampUnit(randomFn());
  const countRoll = clampUnit(randomFn());

  const inferredTargets = input.candidates
    ? input.candidates.filter((c) => c.mentioned || c.replied_to).length
    : 0;
  const directTargetCount = input.directTargetCount ?? inferredTargets;
  const isDirectTargetOverride = directTargetCount > 0;

  let waveMode: WaveMode;
  let targetSpeakCount: number;
  let maxReactCount: number;

  if (input.isLateNight) {
    if (directTargetCount >= 3) {
      waveMode = "ramai";
      targetSpeakCount = Math.min(directTargetCount, 4);
      maxReactCount = targetSpeakCount >= 4 ? 1 : 2;
    } else if (directTargetCount === 2) {
      waveMode = "normal";
      targetSpeakCount = 2;
      maxReactCount = 1;
    } else if (modeRoll < LATE_NIGHT_SEPI_THRESHOLD) {
      waveMode = "sepi";
      targetSpeakCount = 1;
      maxReactCount = 1;
    } else {
      waveMode = "normal";
      targetSpeakCount = 2;
      maxReactCount = 1;
    }

    return {
      waveMode,
      targetSpeakCount,
      maxReactCount,
      isDirectTargetOverride,
    };
  }

  if (modeRoll < WAVE_SEPI_THRESHOLD) {
    waveMode = "sepi";
    targetSpeakCount = 1;
    maxReactCount = 1;
  } else if (modeRoll < WAVE_NORMAL_THRESHOLD) {
    waveMode = "normal";
    targetSpeakCount = countRoll < 0.5 ? 2 : 3;
    maxReactCount = 2;
  } else {
    waveMode = "ramai";
    const isBanterTopic =
      input.topic === "receh_santai" || input.topic === "kuliner_lokal";
    targetSpeakCount = isBanterTopic
      ? countRoll < 0.5
        ? 4
        : 3
      : countRoll < 0.15
        ? 4
        : 3;
    maxReactCount = targetSpeakCount >= 4 ? 1 : 2;
  }

  if (directTargetCount >= 2) {
    targetSpeakCount = Math.max(
      targetSpeakCount,
      Math.min(directTargetCount, 4),
    );
    if (waveMode === "sepi") {
      waveMode = "normal";
      maxReactCount = 2;
    }
  }

  return {
    waveMode,
    targetSpeakCount,
    maxReactCount,
    isDirectTargetOverride,
  };
}

export function scoreCandidates(
  input: ScoreCandidatesInput,
): TopicScoringResult {
  const personas = input.personas ?? PERSONAS;
  const randomFn = input.randomFn ?? Math.random;
  const topic = classifyTopic(input.text);
  const recentCounts = normalizeRecentSpeakerCounts(input.recentSpeakers);

  const candidates: CandidateScore[] = personas.map((persona) => {
    const affinity = persona.core.topic_affinity[topic];
    const activityBoost = PERSONA_ACTIVITY_BOOST[persona.id] ?? 0;
    const unit = clampUnit(randomFn());
    const jitter = (unit * 2 - 1) * SCORE_JITTER_AMPLITUDE;
    const mentioned = isPersonaMentioned(input.text, persona);
    const repliedTo = input.replyToSenderId === persona.id;
    const directBonus = mentioned || repliedTo ? DIRECT_TARGET_BONUS : 0;
    const recentTurnCount = Math.min(
      MAX_COOLDOWN_TURNS,
      recentCounts.get(persona.id) ?? 0,
    );
    const cooldownFactor =
      input.isLateNight && persona.id === "ai_doni"
        ? LATE_NIGHT_DONI_COOLDOWN_FACTOR
        : 1;
    const cooldownPenalty =
      directBonus > 0
        ? 0
        : Number(
            (recentTurnCount * RECENCY_COOLDOWN_PENALTY * cooldownFactor).toFixed(4),
          );
    const rawLateNightOffset = input.isLateNight
      ? (LATE_NIGHT_ACTIVITY_OFFSETS[persona.id] ?? 0)
      : 0;
    const lateNightOffset =
      directBonus > 0 && rawLateNightOffset < 0 ? 0 : rawLateNightOffset;
    const score = Number(
      (
        affinity +
        activityBoost +
        lateNightOffset +
        jitter +
        directBonus -
        cooldownPenalty
      ).toFixed(4),
    );

    return {
      persona,
      persona_id: persona.id,
      affinity,
      jitter: Number(jitter.toFixed(4)),
      direct_bonus: directBonus,
      cooldown_penalty: cooldownPenalty,
      late_night_offset: lateNightOffset,
      mentioned,
      replied_to: repliedTo,
      score,
    };
  });

  candidates.sort((a, b) => b.score - a.score);

  return {
    topic,
    candidates,
  };
}
