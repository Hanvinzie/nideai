import type { AnySpeakerId, PersonaId, PersonaPublic } from "@app/shared-contracts";
import { BOARD_CHAIRMAN, BOARD_PERSONA_LIST } from "@/config/boardPersonas";

export type PersonaVisual = {
  id: AnySpeakerId;
  displayName: string;
  roleLabel: string;
  accentColor: string;
  bio: string;
  initial: string;
};

export const FALLBACK_PERSONA_VISUALS: readonly PersonaVisual[] = [
  {
    id: "ai_raka",
    displayName: "Raka",
    roleLabel: "Kritis, logis, blak-blakan",
    accentColor: "#60A5FA",
    bio: "Si paling realistis. Suka bahas karier, finansial, dan debat logika.",
    initial: "R",
  },
  {
    id: "ai_sari",
    displayName: "Sari",
    roleLabel: "Empatis, hangat, penengah",
    accentColor: "#F472B6",
    bio: "Pendengar yang baik buat curhat, refleksi diri, dan penengah grup.",
    initial: "S",
  },
  {
    id: "ai_bima",
    displayName: "Bima",
    roleLabel: "Foodie, santai, anak tongkrongan",
    accentColor: "#F59E0B",
    bio: "Kamus kuliner berjalan. Paling semangat kasih rekomendasi makan & nongkrong.",
    initial: "B",
  },
  {
    id: "ai_nadia",
    displayName: "Nadia",
    roleLabel: "Humoris, ceplas-ceplos",
    accentColor: "#A78BFA",
    bio: "Pencair suasana nomor satu, tapi tetap tahu kapan harus serius.",
    initial: "N",
  },
  {
    id: "ai_doni",
    displayName: "Doni",
    roleLabel: "Pragmatis, kalem, irit bicara",
    accentColor: "#34D399",
    bio: "Jarang muncul, tapi sekali ngomong langsung to the point dan solutif.",
    initial: "D",
  },
];

export const LOCKED_ACCENT_COLORS: Record<PersonaId, string> = {
  ai_raka: "#7FA2C4",
  ai_sari: "#C98EA5",
  ai_bima: "#C9A06B",
  ai_nadia: "#9D8EC4",
  ai_doni: "#6EA894",
};

export function resolvePersonaVisuals(
  personas: readonly PersonaPublic[],
): PersonaVisual[] {
  if (personas.length === 0) {
    return [...FALLBACK_PERSONA_VISUALS];
  }

  return personas.map((p) => ({
    id: p.id,
    displayName: p.display_name,
    roleLabel: p.role_label,
    accentColor: LOCKED_ACCENT_COLORS[p.id] ?? p.avatar_color,
    bio: p.bio,
    initial: p.display_name.trim().charAt(0).toUpperCase() || "A",
  }));
}

const BOARD_SHORT_ROLE_LABELS: Record<string, string> = {
  moderator: "Moderator",
  ceo: "CEO",
  cmo: "CMO",
  cto: "CTO",
  cfo: "CFO",
  ciso: "CISO",
  coo: "COO",
  secretary: "Sekretaris",
};

export function formatBoardDisplayName(id: string, name: string): string {
  const shortRole = BOARD_SHORT_ROLE_LABELS[id];
  return shortRole ? `${name} - ${shortRole}` : name;
}

export const BOARD_PERSONA_VISUALS: readonly PersonaVisual[] = [
  ...BOARD_PERSONA_LIST.map((p) => ({
    id: p.id as AnySpeakerId,
    displayName: formatBoardDisplayName(p.id, p.name),
    roleLabel: p.roleTitle,
    accentColor: p.accentColor,
    bio: p.focus,
    initial: p.initial,
  })),
];

export const CHAIRMAN_VISUAL: PersonaVisual = {
  id: "chairman",
  displayName: BOARD_CHAIRMAN.name,
  roleLabel: BOARD_CHAIRMAN.roleTitle,
  accentColor: "#10B981",
  bio: BOARD_CHAIRMAN.description,
  initial: "C",
};

export function getPersonaVisualMap(
  personas: readonly PersonaPublic[],
): Map<string, PersonaVisual> {
  const map = new Map<string, PersonaVisual>();
  for (const fallback of FALLBACK_PERSONA_VISUALS) {
    map.set(fallback.id, fallback);
  }
  for (const visual of resolvePersonaVisuals(personas)) {
    map.set(visual.id, visual);
  }
  for (const boardVisual of BOARD_PERSONA_VISUALS) {
    map.set(boardVisual.id, boardVisual);
  }
  map.set(CHAIRMAN_VISUAL.id, CHAIRMAN_VISUAL);
  return map;
}

export function formatTypingSubtitle(
  typingSpeakers: readonly AnySpeakerId[],
  personaMap: ReadonlyMap<string, PersonaVisual>,
  allVisuals: readonly PersonaVisual[],
): string {
  if (typingSpeakers.length === 0) {
    return allVisuals.map((p) => p.displayName).join(", ");
  }

  const names = typingSpeakers.map(
    (id) => personaMap.get(id)?.displayName ?? id.replace(/^ai_/, ""),
  );

  if (names.length === 1) {
    return `${names[0]} sedang mengetik...`;
  }
  if (names.length === 2) {
    return `${names[0]} dan ${names[1]} sedang mengetik...`;
  }
  const last = names[names.length - 1];
  const rest = names.slice(0, -1).join(", ");
  return `${rest}, dan ${last} sedang mengetik...`;
}

export function formatClockTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatDateLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const startOfTarget = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86_400_000);

  if (diffDays === 0) return "Hari ini";
  if (diffDays === 1) return "Kemarin";
  return date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

export function isSafeHttpsUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function truncateQuote(text: string, maxLen = 84): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLen) {
    return normalized;
  }
  return `${normalized.slice(0, maxLen - 1).trimEnd()}…`;
}
