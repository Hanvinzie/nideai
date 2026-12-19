export const DEFAULT_TIMEZONE = "Asia/Jakarta";

export type DaySegment = "dini hari" | "pagi" | "siang" | "sore" | "malam";

export type UserTimeContext = {
  formatted: string;
  compactFormatted: string;
  timezone: string;
  tzAbbr: string;
  hour: number;
  minute: number;
  daySegment: DaySegment;
  isLateNight: boolean;
};

export function isLateNightHour(hour: number): boolean {
  const safeHour = ((Math.floor(hour) % 24) + 24) % 24;
  return safeHour >= 23 || safeHour < 5;
}

const KNOWN_ID_TIMEZONE_ABBR: Readonly<Record<string, string>> = {
  "Asia/Jakarta": "WIB",
  "Asia/Pontianak": "WIB",
  "Asia/Makassar": "WITA",
  "Asia/Ujung_Pandang": "WITA",
  "Asia/Bali": "WITA",
  "Asia/Denpasar": "WITA",
  "Asia/Jayapura": "WIT",
};

const GMT_OFFSET_TO_ID_ABBR: Readonly<Record<string, string>> = {
  "GMT+7": "WIB",
  "GMT+07:00": "WIB",
  "UTC+7": "WIB",
  "GMT+8": "WITA",
  "GMT+08:00": "WITA",
  "UTC+8": "WITA",
  "GMT+9": "WIT",
  "GMT+09:00": "WIT",
  "UTC+9": "WIT",
};

/**
 * Validates an IANA timezone string safely and falls back to Asia/Jakarta.
 */
export function resolveValidTimezone(timezone?: string | null): string {
  const candidate = timezone?.trim();
  if (!candidate) {
    return DEFAULT_TIMEZONE;
  }

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function getDaySegment(hour: number): DaySegment {
  const safeHour = ((Math.floor(hour) % 24) + 24) % 24;
  if (safeHour <= 4) return "dini hari";
  if (safeHour <= 10) return "pagi";
  if (safeHour <= 14) return "siang";
  if (safeHour <= 17) return "sore";
  return "malam";
}

export function formatTimezoneAbbr(validTimezone: string, now: Date): string {
  const direct = KNOWN_ID_TIMEZONE_ABBR[validTimezone];
  if (direct) {
    return direct;
  }

  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: validTimezone,
      timeZoneName: "short",
    }).formatToParts(now);
    const shortName = parts.find((p) => p.type === "timeZoneName")?.value;
    if (!shortName) {
      return validTimezone;
    }
    return GMT_OFFSET_TO_ID_ABBR[shortName] ?? shortName;
  } catch {
    return "WIB";
  }
}

/**
 * Extracts structured local time info including numeric hour (0-23) and isLateNight.
 */
export function getUserTimeContext(
  timezone?: string | null,
  now: Date = new Date(),
): UserTimeContext {
  const validTimezone = resolveValidTimezone(timezone);
  const formatter = new Intl.DateTimeFormat("id-ID", {
    timeZone: validTimezone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

  const compactMonthFormatter = new Intl.DateTimeFormat("id-ID", {
    timeZone: validTimezone,
    month: "short",
  });

  const parts = formatter.formatToParts(now);
  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";

  const weekday = getPart("weekday");
  const day = getPart("day");
  const monthLong = getPart("month");
  const monthShort = compactMonthFormatter.format(now).replace(/\.$/, "");
  const year = getPart("year");
  const hourStr = getPart("hour").padStart(2, "0");
  const minuteStr = getPart("minute").padStart(2, "0");
  const parsedHour = Number.parseInt(hourStr, 10);
  const parsedMinute = Number.parseInt(minuteStr, 10);
  const hour = Number.isFinite(parsedHour) ? parsedHour % 24 : 0;
  const minute = Number.isFinite(parsedMinute) ? parsedMinute : 0;
  const daySegment = getDaySegment(hour);
  const tzAbbr = formatTimezoneAbbr(validTimezone, now);
  const isLateNight = isLateNightHour(hour);

  return {
    formatted: `${weekday}, ${day} ${monthLong} ${year} pukul ${hourStr}:${minuteStr} ${tzAbbr} (${daySegment})`,
    compactFormatted: `${weekday}, ${day} ${monthShort} ${year}, ${hourStr}:${minuteStr} ${tzAbbr}`,
    timezone: validTimezone,
    tzAbbr,
    hour,
    minute,
    daySegment,
    isLateNight,
  };
}

/**
 * Formats an accurate Indonesian time context string for the user's timezone.
 * Example: "Minggu, 20 Desember 2026 pukul 00:35 WIB (dini hari)"
 */
export function formatUserTimeContext(
  timezone?: string | null,
  now: Date = new Date(),
): string {
  return getUserTimeContext(timezone, now).formatted;
}
