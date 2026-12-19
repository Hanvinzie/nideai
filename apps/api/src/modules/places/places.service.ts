import type { Redis } from "ioredis";
import { z } from "zod";
import {
  PlaceCardSchema,
  type PlaceCard,
  type ReferencedPlaceId,
} from "@app/shared-contracts";
import { env } from "../../config/env.js";
import { redis as defaultRedis } from "../../lib/redis.js";
import { resolveValidTimezone } from "../weather/time-context.js";

export const USER_LOCATION_TTL_SEC = 6 * 60 * 60; // 6 hours
export const PLACES_GEO_CACHE_TTL_SEC = 7 * 24 * 60 * 60; // 7 days
export const SESSION_PLACES_TTL_SEC = 2 * 60 * 60; // 2 hours
export const LOCATION_MOVE_THRESHOLD_METERS = 500;
export const PLACES_SEARCH_RADIUS_METERS = 2500;
export const GOOGLE_PLACES_FIELD_MASK =
  "places.id,places.displayName,places.shortFormattedAddress,places.primaryType,places.googleMapsUri";

const GEOHASH_BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz";
const EARTH_RADIUS_METERS = 6_371_000;
const SESSION_PLACE_KEYS: readonly ReferencedPlaceId[] = [
  "p1",
  "p2",
  "p3",
  "p4",
  "p5",
];

export const UserLocationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  geohash6: z.string().length(6),
  areaHint: z.string().nullable().optional(),
  timezone: z.string().nullable().optional(),
  updatedAt: z.string().datetime(),
});
export type UserLocation = z.infer<typeof UserLocationSchema>;

export const PlaceItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  short_address: z.string().min(1),
  category: z.string().min(1),
  maps_url: z.string().url(),
});
export type PlaceItem = z.infer<typeof PlaceItemSchema>;

export type SyncLocationResult = {
  synced: true;
  updated: boolean;
  distance_meters: number | null;
  geohash6: string;
  updated_at: string;
};

export type ResolveNearbyPlacesResult = {
  places_available: boolean;
  places: PlaceItem[];
};

const GooglePlacesResponseSchema = z.object({
  places: z
    .array(
      z.object({
        id: z.string().min(1),
        displayName: z
          .object({
            text: z.string().min(1),
          })
          .optional(),
        shortFormattedAddress: z.string().min(1).optional(),
        primaryType: z.string().min(1).optional(),
        googleMapsUri: z.string().url().optional(),
      }),
    )
    .optional(),
});

const LOCAL_INTENT_PATTERNS: readonly RegExp[] = [
  /\b(makan|kuliner|jajan|sarapan|makan siang|makan malam|ngopi|kopi|nongkrong|hangout|cafe|kafe|resto|restoran|warung|warteg|sate|bakso|bakmi|mie|ramen|nasgor|nasi goreng|seblak|padang|martabak|pecel lele|geprek|dimsum|bubur|soto)\b/i,
  /\b(deket sini|dekat sini|sekitar sini|disekitar|di sekitar|terdekat|area sini|daerah sini|nearby|near me)\b/i,
  /\b(rekomendasi|rekomen|saranin|tempat makan|spot makan|makan apa|makan dimana|makan di mana|nongkrong dimana|nongkrong di mana)\b/i,
];

const LOCAL_STRONG_FOOD_OR_PLACE_PATTERNS: readonly RegExp[] = [
  /\b(deket sini|dekat sini|sekitar sini|terdekat|area sini|daerah sini|nearby|near me)\b/i,
  /\b(tempat makan|spot makan|makan apa|makan dimana|makan di mana|rekomendasi.*makan|rekomen.*makan|cafe|kafe|resto|restoran|warung|ngopi|nongkrong)\b/i,
  /\b(sate|bakso|bakmi|ramen|nasgor|nasi goreng|seblak|nasi padang|martabak|pecel lele|ayam geprek|dimsum|bubur|soto)\b/i,
];

const MAP_CONFIRM_PATTERNS: readonly RegExp[] = [
  /\b(boleh|mau|gas|gaskeun|oke|ok|yuk|iya|ya|coba|dong|sip)\b.*\b(link|alamat|maps|lokasi|share|kirim|detail|pin|rute|arah)\b/i,
  /\b(kirim|share|mana|minta|kasih)\b.*\b(link|alamat|maps|lokasi|pin|rute|detailnya|alamatnya|linknya)\b/i,
  /^(boleh|mau|iya|ya|gas|gaskeun|kirim dong|boleh dong|mau dong|mana linknya|linknya dong|alamatnya dong)[!.?,\s]*$/i,
];

export function encodeGeohash(lat: number, lng: number, precision = 6): string {
  let idx = 0;
  let bit = 0;
  let evenBit = true;
  let geohash = "";

  let latMin = -90;
  let latMax = 90;
  let lngMin = -180;
  let lngMax = 180;

  while (geohash.length < precision) {
    if (evenBit) {
      const lngMid = (lngMin + lngMax) / 2;
      if (lng >= lngMid) {
        idx = idx * 2 + 1;
        lngMin = lngMid;
      } else {
        idx = idx * 2;
        lngMax = lngMid;
      }
    } else {
      const latMid = (latMin + latMax) / 2;
      if (lat >= latMid) {
        idx = idx * 2 + 1;
        latMin = latMid;
      } else {
        idx = idx * 2;
        latMax = latMid;
      }
    }
    evenBit = !evenBit;

    if (++bit === 5) {
      geohash += GEOHASH_BASE32[idx] ?? "0";
      bit = 0;
      idx = 0;
    }
  }

  return geohash;
}

export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

export function normalizePlaceCategory(query: string): string {
  const lower = query.toLowerCase();
  if (/\b(kopi|ngopi|cafe|kafe|coffee|matcha)\b/.test(lower)) return "coffee";
  if (/\b(sate|taichan)\b/.test(lower)) return "satay";
  if (/\b(bakso)\b/.test(lower)) return "bakso";
  if (/\b(bakmi|mie|ramen|noodle)\b/.test(lower)) return "noodle";
  if (/\b(nasi goreng|nasgor)\b/.test(lower)) return "fried_rice";
  if (/\b(padang)\b/.test(lower)) return "padang";
  if (/\b(seblak|pedas|geprek|penyetan|pecel lele)\b/.test(lower)) return "spicy";
  if (/\b(bubur|soto)\b/.test(lower)) return "soup";
  if (/\b(dimsum|dessert|martabak|jajan)\b/.test(lower)) return "snack";
  return "food_general";
}

export function detectLocalIntent(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) {
    return false;
  }
  const hasStrongSignal = LOCAL_STRONG_FOOD_OR_PLACE_PATTERNS.some((pattern) =>
    pattern.test(trimmed),
  );
  if (hasStrongSignal) {
    return true;
  }
  let matchedGroups = 0;
  for (const pattern of LOCAL_INTENT_PATTERNS) {
    if (pattern.test(trimmed)) {
      matchedGroups += 1;
    }
  }
  return matchedGroups >= 2;
}

export function detectMapConfirmIntent(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) {
    return false;
  }
  return MAP_CONFIRM_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function stripUrls(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\bwww\.\S+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildMapsSearchCard(query: string, areaHint?: string): PlaceCard {
  const cleanQuery = stripUrls(query).slice(0, 60).trim();
  if (!cleanQuery) {
    throw new Error("Search query must not be empty or contain only URLs");
  }

  const cleanAreaHint = areaHint ? stripUrls(areaHint).slice(0, 80).trim() : "";
  const combinedQuery = cleanAreaHint
    ? `${cleanQuery} ${cleanAreaHint}`
    : cleanQuery;

  const params = new URLSearchParams({
    api: "1",
    query: combinedQuery,
  });

  return PlaceCardSchema.parse({
    place_id: "search",
    name: `Cari ${cleanQuery}`,
    short_address: cleanAreaHint || "Sekitar lokasimu",
    category: "Pencarian Google Maps",
    maps_url: `https://www.google.com/maps/search/?${params.toString()}`,
  });
}

function formatPrimaryType(primaryType: string | undefined): string {
  if (!primaryType) {
    return "Restaurant";
  }
  return primaryType
    .split("_")
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function userLocKey(userId: string): string {
  return `user:loc:${userId}`;
}

function placesGeoKey(geohash6: string, category: string): string {
  return `places:geo:${geohash6}:${category}`;
}

function sessionPlacesKey(roomId: string): string {
  return `session:places:${roomId}`;
}

export type PlacesServiceDeps = {
  redis: Pick<Redis, "get" | "set" | "del">;
  googlePlacesApiKey: string;
  fetchImpl: typeof fetch;
  now: () => Date;
};

export function createPlacesService(
  deps: PlacesServiceDeps = {
    redis: defaultRedis,
    googlePlacesApiKey: env.GOOGLE_PLACES_API_KEY,
    fetchImpl: fetch,
    now: () => new Date(),
  },
) {
  async function getUserLocation(userId: string): Promise<UserLocation | null> {
    const raw = await deps.redis.get(userLocKey(userId));
    if (!raw) {
      return null;
    }
    try {
      const parsed = UserLocationSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  async function syncUserLocation(
    userId: string,
    coords: { lat: number; lng: number; timezone?: string },
  ): Promise<SyncLocationResult> {
    const existing = await getUserLocation(userId);
    const nowIso = deps.now().toISOString();
    const nextTimezone = coords.timezone
      ? resolveValidTimezone(coords.timezone)
      : existing?.timezone ?? null;

    if (existing) {
      const distanceMeters = calculateDistanceMeters(
        existing.lat,
        existing.lng,
        coords.lat,
        coords.lng,
      );
      const timezoneChanged =
        Boolean(coords.timezone) && nextTimezone !== existing.timezone;

      if (distanceMeters <= LOCATION_MOVE_THRESHOLD_METERS && !timezoneChanged) {
        return {
          synced: true,
          updated: false,
          distance_meters: Math.round(distanceMeters),
          geohash6: existing.geohash6,
          updated_at: existing.updatedAt,
        };
      }

      if (distanceMeters <= LOCATION_MOVE_THRESHOLD_METERS && timezoneChanged) {
        const refreshed: UserLocation = {
          ...existing,
          timezone: nextTimezone,
        };
        await deps.redis.set(
          userLocKey(userId),
          JSON.stringify(refreshed),
          "EX",
          USER_LOCATION_TTL_SEC,
        );
        return {
          synced: true,
          updated: false,
          distance_meters: Math.round(distanceMeters),
          geohash6: existing.geohash6,
          updated_at: existing.updatedAt,
        };
      }

      const geohash6 = encodeGeohash(coords.lat, coords.lng, 6);
      const next: UserLocation = {
        lat: coords.lat,
        lng: coords.lng,
        geohash6,
        areaHint: null,
        timezone: nextTimezone,
        updatedAt: nowIso,
      };
      await deps.redis.set(
        userLocKey(userId),
        JSON.stringify(next),
        "EX",
        USER_LOCATION_TTL_SEC,
      );
      return {
        synced: true,
        updated: true,
        distance_meters: Math.round(distanceMeters),
        geohash6,
        updated_at: nowIso,
      };
    }

    const geohash6 = encodeGeohash(coords.lat, coords.lng, 6);
    const next: UserLocation = {
      lat: coords.lat,
      lng: coords.lng,
      geohash6,
      areaHint: null,
      timezone: nextTimezone,
      updatedAt: nowIso,
    };
    await deps.redis.set(
      userLocKey(userId),
      JSON.stringify(next),
      "EX",
      USER_LOCATION_TTL_SEC,
    );
    return {
      synced: true,
      updated: true,
      distance_meters: null,
      geohash6,
      updated_at: nowIso,
    };
  }

  async function deleteUserLocation(userId: string): Promise<void> {
    await deps.redis.del(userLocKey(userId));
  }

  async function saveSessionPlaces(
    roomId: string,
    places: PlaceItem[],
  ): Promise<Record<string, PlaceItem>> {
    const mapping: Record<string, PlaceItem> = {};
    places.slice(0, SESSION_PLACE_KEYS.length).forEach((place, index) => {
      const key = SESSION_PLACE_KEYS[index];
      if (key) {
        mapping[key] = place;
      }
    });
    await deps.redis.set(
      sessionPlacesKey(roomId),
      JSON.stringify(mapping),
      "EX",
      SESSION_PLACES_TTL_SEC,
    );
    return mapping;
  }

  async function resolveNearbyPlacesForRoom(
    userId: string,
    roomId: string,
    query: string,
  ): Promise<ResolveNearbyPlacesResult> {
    const apiKey = deps.googlePlacesApiKey.trim();
    if (!apiKey) {
      return {
        places_available: false,
        places: [],
      };
    }

    const location = await getUserLocation(userId);
    if (!location) {
      return {
        places_available: false,
        places: [],
      };
    }

    const category = normalizePlaceCategory(query);
    const cacheKey = placesGeoKey(location.geohash6, category);

    const cachedRaw = await deps.redis.get(cacheKey);
    if (cachedRaw) {
      try {
        const parsed = z.array(PlaceItemSchema).safeParse(JSON.parse(cachedRaw));
        if (parsed.success && parsed.data.length > 0) {
          await saveSessionPlaces(roomId, parsed.data);
          return {
            places_available: true,
            places: parsed.data,
          };
        }
      } catch {
        // Ignore malformed cache entry and refresh from API.
      }
    }

    const response = await deps.fetchImpl(
      "https://places.googleapis.com/v1/places:searchText",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": GOOGLE_PLACES_FIELD_MASK,
        },
        body: JSON.stringify({
          textQuery: stripUrls(query) || "tempat makan enak",
          maxResultCount: 5,
          languageCode: "id",
          locationBias: {
            circle: {
              center: {
                latitude: location.lat,
                longitude: location.lng,
              },
              radius: PLACES_SEARCH_RADIUS_METERS,
            },
          },
        }),
      },
    );

    if (!response.ok) {
      return {
        places_available: false,
        places: [],
      };
    }

    const json = await response.json();
    const parsed = GooglePlacesResponseSchema.safeParse(json);
    if (!parsed.success || !parsed.data.places || parsed.data.places.length === 0) {
      return {
        places_available: false,
        places: [],
      };
    }

    const places: PlaceItem[] = [];
    for (const rawPlace of parsed.data.places) {
      const name = rawPlace.displayName?.text?.trim();
      const shortAddress = rawPlace.shortFormattedAddress?.trim();
      const mapsUrl = rawPlace.googleMapsUri?.trim();
      if (!name || !shortAddress || !mapsUrl) {
        continue;
      }
      places.push({
        id: rawPlace.id,
        name,
        short_address: shortAddress,
        category: formatPrimaryType(rawPlace.primaryType),
        maps_url: mapsUrl,
      });
    }

    if (places.length === 0) {
      return {
        places_available: false,
        places: [],
      };
    }

    await deps.redis.set(
      cacheKey,
      JSON.stringify(places),
      "EX",
      PLACES_GEO_CACHE_TTL_SEC,
    );
    await saveSessionPlaces(roomId, places);

    return {
      places_available: true,
      places,
    };
  }

  async function getSessionPlaceById(
    roomId: string,
    placeId: ReferencedPlaceId,
  ): Promise<PlaceCard | null> {
    const raw = await deps.redis.get(sessionPlacesKey(roomId));
    if (!raw) {
      return null;
    }
    try {
      const parsed = z
        .record(z.string(), PlaceItemSchema)
        .safeParse(JSON.parse(raw));
      if (!parsed.success) {
        return null;
      }
      const item = parsed.data[placeId];
      if (!item) {
        return null;
      }
      return PlaceCardSchema.parse({
        place_id: placeId,
        name: item.name,
        short_address: item.short_address,
        category: item.category,
        maps_url: item.maps_url,
      });
    } catch {
      return null;
    }
  }

  return {
    getUserLocation,
    syncUserLocation,
    deleteUserLocation,
    resolveNearbyPlacesForRoom,
    getSessionPlaceById,
  };
}

export const placesService = createPlacesService();

export async function getUserLocation(userId: string): Promise<UserLocation | null> {
  return placesService.getUserLocation(userId);
}

export async function resolveNearbyPlacesForRoom(
  userId: string,
  roomId: string,
  query: string,
): Promise<ResolveNearbyPlacesResult> {
  return placesService.resolveNearbyPlacesForRoom(userId, roomId, query);
}

export async function getSessionPlaceById(
  roomId: string,
  placeId: ReferencedPlaceId,
): Promise<PlaceCard | null> {
  return placesService.getSessionPlaceById(roomId, placeId);
}
