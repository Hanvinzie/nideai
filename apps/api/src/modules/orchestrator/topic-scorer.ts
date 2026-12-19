import type { PersonaId, TopicAffinity } from "@app/shared-contracts";
import { PERSONAS, type PersonaProfile } from "../../config/personas.js";
import { detectLocalIntent } from "../places/places.service.js";

export type TopicCategory = keyof TopicAffinity;

export const DIRECT_TARGET_BONUS = 0.5;
export const SCORE_JITTER_AMPLITUDE = 0.12;
export const PERSONA_ACTIVITY_BOOST: Readonly<Partial<Record<PersonaId, number>>> = {
  ai_doni: 0.05,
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
  mentioned: boolean;
  replied_to: boolean;
  score: number;
};

export type TopicScoringResult = {
  topic: TopicCategory;
  candidates: CandidateScore[];
};

export type ScoreCandidatesInput = {
  text: string;
  replyToSenderId?: string | null;
  personas?: readonly PersonaProfile[];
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

export function scoreCandidates(
  input: ScoreCandidatesInput,
): TopicScoringResult {
  const personas = input.personas ?? PERSONAS;
  const randomFn = input.randomFn ?? Math.random;
  const topic = classifyTopic(input.text);

  const candidates: CandidateScore[] = personas.map((persona) => {
    const affinity = persona.core.topic_affinity[topic];
    const activityBoost = PERSONA_ACTIVITY_BOOST[persona.id] ?? 0;
    const unit = Math.min(1, Math.max(0, randomFn()));
    const jitter = (unit * 2 - 1) * SCORE_JITTER_AMPLITUDE;
    const mentioned = isPersonaMentioned(input.text, persona);
    const repliedTo = input.replyToSenderId === persona.id;
    const directBonus = mentioned || repliedTo ? DIRECT_TARGET_BONUS : 0;
    const score = Number((affinity + activityBoost + jitter + directBonus).toFixed(4));

    return {
      persona,
      persona_id: persona.id,
      affinity,
      jitter: Number(jitter.toFixed(4)),
      direct_bonus: directBonus,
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
