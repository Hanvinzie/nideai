import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlacesServiceDeps } from "./places.service.js";

// Populate minimal valid env before importing modules that parse env at load time
process.env.APP_ENV = "development";
process.env.AUTH_MODE = "guest";
process.env.ALLOW_GUEST_UPGRADE = "true";
process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/test";
process.env.DIRECT_URL = "postgresql://user:pass@localhost:5432/test";
process.env.REDIS_URL = "redis://localhost:6379";
process.env.JWT_SECRET = "test-secret-key-with-at-least-32-characters-long";
process.env.CORS_ALLOWED_ORIGINS = "http://localhost:3000";
process.env.GOOGLE_PLACES_API_KEY = "";

const {
  USER_LOCATION_TTL_SEC,
  buildMapsSearchCard,
  createPlacesService,
  detectLocalIntent,
} = await import("./places.service.js");

function createFakeRedis() {
  const store = new Map<string, string>();
  const ttls = new Map<string, number>();

  return {
    store,
    ttls,
    redis: {
      async get(key: string) {
        return store.get(key) ?? null;
      },
      async set(key: string, value: string, mode?: string, ttl?: number) {
        store.set(key, value);
        if (mode === "EX" && typeof ttl === "number") {
          ttls.set(key, ttl);
        }
        return "OK" as const;
      },
      async del(...keys: string[]) {
        let deleted = 0;
        for (const key of keys) {
          if (store.delete(key)) {
            deleted += 1;
          }
        }
        return deleted;
      },
    } as unknown as PlacesServiceDeps["redis"],
  };
}

describe("detectLocalIntent", () => {
  it("detects Indonesian culinary and nearby queries", () => {
    assert.equal(detectLocalIntent("makan apa ya yang enak deket sini?"), true);
    assert.equal(detectLocalIntent("rekomen sate enak dong"), true);
    assert.equal(detectLocalIntent("cari kopi sekitar sini"), true);
  });

  it("ignores non-local general chat", () => {
    assert.equal(detectLocalIntent("gw capek banget kerja hari ini"), false);
    assert.equal(detectLocalIntent("menurut lu pindah kerja worth it ga?"), false);
    assert.equal(detectLocalIntent("wkwk kocak banget"), false);
  });
});

describe("syncUserLocation 500m distance filter", () => {
  it("stores initial location, skips updates <= 500m, and updates > 500m", async () => {
    const fake = createFakeRedis();
    let tick = 0;
    const service = createPlacesService({
      redis: fake.redis,
      googlePlacesApiKey: "",
      fetchImpl: (async () => {
        throw new Error("fetch should not be called");
      }) as typeof fetch,
      now: () => new Date(1_700_000_000_000 + tick++ * 60_000),
    });

    const first = await service.syncUserLocation("user-1", {
      lat: -6.2088,
      lng: 106.8456,
    });
    assert.equal(first.updated, true);
    assert.equal(first.distance_meters, null);
    assert.equal(first.geohash6.length, 6);
    assert.equal(fake.ttls.get("user:loc:user-1"), USER_LOCATION_TTL_SEC);

    // ~111m north (<= 500m) -> should NOT update
    const smallMove = await service.syncUserLocation("user-1", {
      lat: -6.2078,
      lng: 106.8456,
    });
    assert.equal(smallMove.updated, false);
    assert.ok(smallMove.distance_meters !== null && smallMove.distance_meters <= 500);
    assert.equal(smallMove.updated_at, first.updated_at);

    // ~1.1km north (> 500m) -> should update
    const bigMove = await service.syncUserLocation("user-1", {
      lat: -6.1988,
      lng: 106.8456,
    });
    assert.equal(bigMove.updated, true);
    assert.ok(bigMove.distance_meters !== null && bigMove.distance_meters > 500);
    assert.notEqual(bigMove.updated_at, first.updated_at);
  });
});

describe("resolveNearbyPlacesForRoom", () => {
  it("returns places_available: false without calling fetch when API key is empty", async () => {
    const fake = createFakeRedis();
    let fetchCalls = 0;

    const service = createPlacesService({
      redis: fake.redis,
      googlePlacesApiKey: "",
      fetchImpl: (async () => {
        fetchCalls += 1;
        throw new Error("Google Places API must not be called when key is empty");
      }) as typeof fetch,
      now: () => new Date("2026-12-19T12:00:00.000Z"),
    });

    await service.syncUserLocation("user-1", {
      lat: -6.2088,
      lng: 106.8456,
    });

    const result = await service.resolveNearbyPlacesForRoom(
      "user-1",
      "room-1",
      "sate enak",
    );

    assert.deepEqual(result, { places_available: false, places: [] });
    assert.equal(fetchCalls, 0);
  });
});

describe("buildMapsSearchCard", () => {
  it("encodes query and area hint into an official Google Maps search URL", () => {
    const card = buildMapsSearchCard("sate ayam & taichan", "Kemang, Jakarta Selatan");

    assert.equal(card.place_id, "search");
    assert.equal(card.name, "Cari sate ayam & taichan");
    assert.equal(card.short_address, "Kemang, Jakarta Selatan");
    assert.equal(card.category, "Pencarian Google Maps");

    const parsed = new URL(card.maps_url);
    assert.equal(parsed.origin, "https://www.google.com");
    assert.equal(parsed.pathname, "/maps/search/");
    assert.equal(parsed.searchParams.get("api"), "1");
    assert.equal(
      parsed.searchParams.get("query"),
      "sate ayam & taichan Kemang, Jakarta Selatan",
    );
  });

  it("strips rogue URLs inside query and rejects URL-only queries", () => {
    const cleaned = buildMapsSearchCard("bakso urat https://evil.example/phish");
    assert.equal(cleaned.name, "Cari bakso urat");
    assert.equal(cleaned.short_address, "Sekitar lokasimu");
    assert.ok(!cleaned.maps_url.includes("evil.example"));

    assert.throws(
      () => buildMapsSearchCard("https://evil.example/only-url"),
      /must not be empty or contain only URLs/i,
    );
  });
});
