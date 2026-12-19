import { z } from "zod";
import { redis as defaultRedis } from "../../lib/redis.js";
import { findNearestAdm4 } from "./adm4-lookup.js";

export const WEATHER_CACHE_TTL_SEC = 2700; // 45 minutes
export const BMKG_FETCH_TIMEOUT_MS = 2500;
export const BMKG_API_BASE_URL =
  "https://api.bmkg.go.id/publik/prakiraan-cuaca";
export const BMKG_USER_AGENT =
  "NideaiGroupChat/1.0 (https://nideai.app; weather-context)";

export function weatherCacheKey(adm4: string): string {
  return `weather:bmkg:${adm4}`;
}

export const WeatherSlotSummarySchema = z.object({
  weather_desc: z.string().min(1),
  temp_c: z.number(),
  humidity: z.number(),
  local_datetime: z.string().optional(),
});
export type WeatherSlotSummary = z.infer<typeof WeatherSlotSummarySchema>;

export const WeatherSummarySchema = z.object({
  adm4: z.string().min(1),
  location_name: z.string().min(1),
  current: WeatherSlotSummarySchema,
  next: WeatherSlotSummarySchema.nullable(),
  fetched_at: z.string().datetime(),
});
export type WeatherSummary = z.infer<typeof WeatherSummarySchema>;

type RawBmkgSlot = {
  datetime?: unknown;
  local_datetime?: unknown;
  weather_desc?: unknown;
  t?: unknown;
  hu?: unknown;
};

type ParsedBmkgSlot = {
  timestampMs: number;
  summary: WeatherSlotSummary;
};

function parseSlotTimestampMs(slot: RawBmkgSlot): number | null {
  if (typeof slot.datetime === "string") {
    const ms = Date.parse(slot.datetime);
    if (Number.isFinite(ms)) {
      return ms;
    }
  }

  if (typeof slot.local_datetime === "string") {
    // Format: "YYYY-MM-DD HH:mm:ss" -> treat as ISO-like fallback
    const isoLike = slot.local_datetime.trim().replace(" ", "T");
    const ms = Date.parse(isoLike);
    if (Number.isFinite(ms)) {
      return ms;
    }
  }

  return null;
}

function parseBmkgForecast(
  payload: unknown,
  adm4: string,
  fallbackLocationName: string,
  now: Date,
): WeatherSummary | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const record = payload as {
    lokasi?: { kecamatan?: unknown; kotkab?: unknown; desa?: unknown };
    data?: unknown;
  };

  if (!Array.isArray(record.data)) {
    return null;
  }

  const slots: ParsedBmkgSlot[] = [];

  for (const dataEntry of record.data) {
    if (!dataEntry || typeof dataEntry !== "object") continue;
    const cuacaGroups = (dataEntry as { cuaca?: unknown }).cuaca;
    if (!Array.isArray(cuacaGroups)) continue;

    for (const group of cuacaGroups) {
      if (!Array.isArray(group)) continue;
      for (const item of group) {
        if (!item || typeof item !== "object") continue;
        const slot = item as RawBmkgSlot;

        const weatherDesc =
          typeof slot.weather_desc === "string" ? slot.weather_desc.trim() : "";
        const tempC = typeof slot.t === "number" ? slot.t : Number(slot.t);
        const humidity = typeof slot.hu === "number" ? slot.hu : Number(slot.hu);
        const timestampMs = parseSlotTimestampMs(slot);

        if (
          !weatherDesc ||
          !Number.isFinite(tempC) ||
          !Number.isFinite(humidity) ||
          timestampMs === null
        ) {
          continue;
        }

        slots.push({
          timestampMs,
          summary: {
            weather_desc: weatherDesc,
            temp_c: tempC,
            humidity,
            ...(typeof slot.local_datetime === "string"
              ? { local_datetime: slot.local_datetime }
              : {}),
          },
        });
      }
    }
  }

  if (slots.length === 0) {
    return null;
  }

  slots.sort((a, b) => a.timestampMs - b.timestampMs);

  const nowMs = now.getTime();
  let closestIdx = 0;
  let minDiff = Math.abs(slots[0]!.timestampMs - nowMs);

  for (let i = 1; i < slots.length; i += 1) {
    const diff = Math.abs(slots[i]!.timestampMs - nowMs);
    if (diff < minDiff) {
      minDiff = diff;
      closestIdx = i;
    }
  }

  const currentSlot = slots[closestIdx]!;
  const nextSlot =
    slots.find((s, idx) => idx > closestIdx && s.timestampMs > currentSlot.timestampMs) ??
    null;

  const kec =
    typeof record.lokasi?.kecamatan === "string"
      ? record.lokasi.kecamatan.trim()
      : "";
  const kotkab =
    typeof record.lokasi?.kotkab === "string"
      ? record.lokasi.kotkab.trim()
      : "";
  const locationName =
    kec && kotkab ? `${kec}, ${kotkab}` : kotkab || kec || fallbackLocationName;

  return {
    adm4,
    location_name: locationName,
    current: currentSlot.summary,
    next: nextSlot ? nextSlot.summary : null,
    fetched_at: now.toISOString(),
  };
}

export function formatWeatherContext(weather: WeatherSummary | null): string | null {
  if (!weather) {
    return null;
  }

  const currentPart = `${weather.current.weather_desc}, ${weather.current.temp_c}°C, kelembapan ${weather.current.humidity}%`;
  const nextPart = weather.next
    ? `; prakiraan berikutnya (~3 jam lagi): ${weather.next.weather_desc}, ${weather.next.temp_c}°C, kelembapan ${weather.next.humidity}%`
    : "";

  return `Prakiraan cuaca sekitar user (${weather.location_name}, sumber BMKG): ${currentPart}${nextPart}.`;
}

export type BmkgRedisClient = {
  get: (key: string) => Promise<string | null>;
  set: (
    key: string,
    value: string,
    mode: "EX",
    ttlSeconds: number,
  ) => Promise<unknown>;
  status?: string;
  connect?: () => Promise<void>;
};

export type BmkgWeatherServiceDeps = {
  redis: BmkgRedisClient;
  fetchImpl: typeof fetch;
  now: () => Date;
  timeoutMs?: number;
};

export function createBmkgWeatherService(
  deps: BmkgWeatherServiceDeps = {
    redis: defaultRedis,
    fetchImpl: fetch,
    now: () => new Date(),
    timeoutMs: BMKG_FETCH_TIMEOUT_MS,
  },
) {
  const timeoutMs = deps.timeoutMs ?? BMKG_FETCH_TIMEOUT_MS;

  async function ensureRedisConnected(): Promise<void> {
    if (deps.redis.status === "wait" && typeof deps.redis.connect === "function") {
      await deps.redis.connect();
    }
  }

  async function getWeatherForUserLocation(
    lat: number,
    lng: number,
  ): Promise<WeatherSummary | null> {
    const area = findNearestAdm4(lat, lng);
    if (!area) {
      return null;
    }

    const cacheKey = weatherCacheKey(area.adm4);

    try {
      await ensureRedisConnected();
      const cachedRaw = await deps.redis.get(cacheKey);
      if (cachedRaw) {
        const parsedCache = WeatherSummarySchema.safeParse(JSON.parse(cachedRaw));
        if (parsedCache.success) {
          return parsedCache.data;
        }
      }
    } catch (error) {
      console.warn("[weather] Redis cache read failed:", error);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    try {
      const url = `${BMKG_API_BASE_URL}?adm4=${encodeURIComponent(area.adm4)}`;
      const response = await deps.fetchImpl(url, {
        method: "GET",
        headers: {
          "User-Agent": BMKG_USER_AGENT,
          Accept: "application/json",
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        console.warn(
          `[weather] BMKG request failed with status ${response.status} for adm4=${area.adm4}`,
        );
        return null;
      }

      const json: unknown = await response.json();
      const summary = parseBmkgForecast(json, area.adm4, area.name, deps.now());
      if (!summary) {
        console.warn(`[weather] Unexpected BMKG payload format for adm4=${area.adm4}`);
        return null;
      }

      try {
        await ensureRedisConnected();
        await deps.redis.set(
          cacheKey,
          JSON.stringify(summary),
          "EX",
          WEATHER_CACHE_TTL_SEC,
        );
      } catch (error) {
        console.warn("[weather] Redis cache write failed:", error);
      }

      return summary;
    } catch (error) {
      console.warn(`[weather] BMKG fetch failed for adm4=${area.adm4}:`, error);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    getWeatherForUserLocation,
  };
}

export const bmkgWeatherService = createBmkgWeatherService();

export async function getWeatherForUserLocation(
  lat: number,
  lng: number,
): Promise<WeatherSummary | null> {
  return bmkgWeatherService.getWeatherForUserLocation(lat, lng);
}
