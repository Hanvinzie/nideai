import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findNearestAdm4 } from "./adm4-lookup.js";
import {
  formatUserTimeContext,
  getDaySegment,
  getUserTimeContext,
  isLateNightHour,
  resolveValidTimezone,
} from "./time-context.js";

// Populate minimal valid env before importing modules that initialize Redis/env
process.env.APP_ENV = "development";
process.env.AUTH_MODE = "dev_bypass";
process.env.ALLOW_GUEST_UPGRADE = "true";
process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/test";
process.env.DIRECT_URL = "postgresql://user:pass@localhost:5432/test";
process.env.REDIS_URL = "redis://localhost:6379";
process.env.JWT_SECRET = "test-secret-key-with-at-least-32-characters-long";
process.env.CORS_ALLOWED_ORIGINS = "http://localhost:3000";
process.env.GEMINI_API_KEY = "";
process.env.GOOGLE_PLACES_API_KEY = "";

const {
  WEATHER_CACHE_TTL_SEC,
  createBmkgWeatherService,
  weatherCacheKey,
} = await import("./bmkg.service.js");

describe("weather/time-context", () => {
  it("formats WIB, WITA, and WIT accurately with Indonesian day segments", () => {
    // 2026-12-20 00:00:00 UTC -> WIB 07:00 (pagi), WITA 08:00 (pagi), WIT 09:00 (pagi)
    const sample = new Date("2026-12-20T00:00:00Z");

    const wib = formatUserTimeContext("Asia/Jakarta", sample);
    assert.match(wib, /07:00 WIB \(pagi\)/);

    const wita = formatUserTimeContext("Asia/Makassar", sample);
    assert.match(wita, /08:00 WITA \(pagi\)/);

    const wit = formatUserTimeContext("Asia/Jayapura", sample);
    assert.match(wit, /09:00 WIT \(pagi\)/);
  });

  it("maps all hour boundaries to correct Indonesian day segments", () => {
    assert.equal(getDaySegment(0), "dini hari");
    assert.equal(getDaySegment(4), "dini hari");
    assert.equal(getDaySegment(5), "pagi");
    assert.equal(getDaySegment(10), "pagi");
    assert.equal(getDaySegment(11), "siang");
    assert.equal(getDaySegment(14), "siang");
    assert.equal(getDaySegment(15), "sore");
    assert.equal(getDaySegment(17), "sore");
    assert.equal(getDaySegment(18), "malam");
    assert.equal(getDaySegment(23), "malam");
  });

  it("falls back safely to Asia/Jakarta for invalid timezones", () => {
    assert.equal(resolveValidTimezone("Invalid/Zone"), "Asia/Jakarta");
    assert.equal(resolveValidTimezone(""), "Asia/Jakarta");
    assert.equal(resolveValidTimezone(null), "Asia/Jakarta");
    const formatted = formatUserTimeContext(
      "Not/A_Timezone",
      new Date("2026-12-20T12:30:00Z"),
    );
    assert.match(formatted, /19:30 WIB \(malam\)/);
  });

  it("detects isLateNight accurately (23:00-04:59 true, 05:00-22:59 false) and omits dramatic labels in compactFormatted", () => {
    for (const h of [23, 0, 1, 2, 3, 4]) {
      assert.equal(isLateNightHour(h), true, `hour ${h} should be late night`);
    }
    for (let h = 5; h <= 22; h += 1) {
      assert.equal(isLateNightHour(h), false, `hour ${h} should not be late night`);
    }

    // 2026-12-19 18:47 UTC -> 2026-12-20 01:47 WIB (late night)
    const lateCtx = getUserTimeContext("Asia/Jakarta", new Date("2026-12-19T18:47:00Z"));
    assert.equal(lateCtx.hour, 1);
    assert.equal(lateCtx.isLateNight, true);
    assert.match(lateCtx.compactFormatted, /01:47 WIB/);
    assert.doesNotMatch(lateCtx.compactFormatted, /dini hari/i);

    // 2026-12-19 22:00 UTC -> 2026-12-20 05:00 WIB (not late night)
    const morningCtx = getUserTimeContext("Asia/Jakarta", new Date("2026-12-19T22:00:00Z"));
    assert.equal(morningCtx.hour, 5);
    assert.equal(morningCtx.isLateNight, false);
  });
});

describe("weather/adm4-lookup", () => {
  it("matches Jakarta Timur coordinates to a Jakarta Timur ADM4 entry", () => {
    const entry = findNearestAdm4(-6.3227, 106.8732);
    assert.ok(entry);
    assert.ok(entry.adm4.startsWith("31.75."));
    assert.match(entry.name, /Jakarta Timur/);
  });

  it("returns null for coordinates outside Indonesia coverage (> 60 km)", () => {
    // Tokyo, Japan
    assert.equal(findNearestAdm4(35.6762, 139.6503), null);
    // Singapore (~890 km from Jakarta, > 60 km from Batam/others? Wait: check London)
    assert.equal(findNearestAdm4(51.5072, -0.1276), null);
  });
});

describe("weather/bmkg.service", () => {
  it("returns cached Redis weather without calling fetch on cache hit", async () => {
    let fetchCalls = 0;
    const area = findNearestAdm4(-6.3227, 106.8732)!;
    const cachedSummary = {
      adm4: area.adm4,
      location_name: "Ciracas, Kota Adm. Jakarta Timur",
      current: {
        weather_desc: "Berawan",
        temp_c: 27,
        humidity: 82,
        local_datetime: "2026-12-20 00:00:00",
      },
      next: {
        weather_desc: "Hujan Ringan",
        temp_c: 26,
        humidity: 86,
        local_datetime: "2026-12-20 03:00:00",
      },
      fetched_at: "2026-12-19T17:00:00.000Z",
    };

    const service = createBmkgWeatherService({
      redis: {
        async get(key) {
          assert.equal(key, weatherCacheKey(area.adm4));
          return JSON.stringify(cachedSummary);
        },
        async set() {
          throw new Error("should not write cache on hit");
        },
      },
      fetchImpl: (async () => {
        fetchCalls += 1;
        throw new Error("fetch should not be called on cache hit");
      }) as typeof fetch,
      now: () => new Date("2026-12-19T17:00:00.000Z"),
    });

    const result = await service.getWeatherForUserLocation(-6.3227, 106.8732);
    assert.equal(fetchCalls, 0);
    assert.deepEqual(result, cachedSummary);
  });

  it("fetches BMKG on cache miss and stores compact summary with 2700s TTL", async () => {
    let writtenKey: string | null = null;
    let writtenTtl: number | null = null;
    let writtenValue: string | null = null;
    const now = new Date("2026-12-19T17:30:00.000Z");

    const bmkgPayload = {
      lokasi: {
        kecamatan: "Ciracas",
        kotkab: "Kota Adm. Jakarta Timur",
      },
      data: [
        {
          cuaca: [
            [
              {
                datetime: "2026-12-19T17:00:00Z",
                local_datetime: "2026-12-20 00:00:00",
                weather_desc: "Cerah Berawan",
                t: 26,
                hu: 85,
              },
              {
                datetime: "2026-12-19T20:00:00Z",
                local_datetime: "2026-12-20 03:00:00",
                weather_desc: "Hujan Ringan",
                t: 25,
                hu: 90,
              },
            ],
          ],
        },
      ],
    };

    const service = createBmkgWeatherService({
      redis: {
        async get() {
          return null;
        },
        async set(key, value, mode, ttl) {
          writtenKey = key;
          writtenValue = value;
          assert.equal(mode, "EX");
          writtenTtl = typeof ttl === "number" ? ttl : null;
          return "OK";
        },
      },
      fetchImpl: (async (_url, init) => {
        const headers = init?.headers as Record<string, string> | undefined;
        assert.ok(headers?.["User-Agent"]);
        return new Response(JSON.stringify(bmkgPayload), { status: 200 });
      }) as typeof fetch,
      now: () => now,
    });

    const result = await service.getWeatherForUserLocation(-6.3227, 106.8732);
    assert.ok(result);
    assert.equal(result.current.weather_desc, "Cerah Berawan");
    assert.equal(result.current.temp_c, 26);
    assert.equal(result.next?.weather_desc, "Hujan Ringan");
    assert.ok(writtenKey);
    assert.ok(writtenValue);
    assert.equal(writtenTtl, WEATHER_CACHE_TTL_SEC);
  });

  it("returns null safely on BMKG timeout or fetch error", async () => {
    const origWarn = console.warn;
    console.warn = () => undefined;

    try {
      const timeoutService = createBmkgWeatherService({
        redis: {
          async get() {
            return null;
          },
          async set() {
            return "OK";
          },
        },
        fetchImpl: (async (_url, init) => {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("Aborted", "AbortError"));
            });
          });
        }) as typeof fetch,
        now: () => new Date("2026-12-19T17:30:00.000Z"),
        timeoutMs: 20,
      });

      const timeoutResult = await timeoutService.getWeatherForUserLocation(
        -6.3227,
        106.8732,
      );
      assert.equal(timeoutResult, null);

      const errorService = createBmkgWeatherService({
        redis: {
          async get() {
            return null;
          },
          async set() {
            return "OK";
          },
        },
        fetchImpl: (async () => {
          return new Response("upstream error", { status: 503 });
        }) as typeof fetch,
        now: () => new Date("2026-12-19T17:30:00.000Z"),
      });

      const errorResult = await errorService.getWeatherForUserLocation(
        -6.3227,
        106.8732,
      );
      assert.equal(errorResult, null);
    } finally {
      console.warn = origWarn;
    }
  });
});
