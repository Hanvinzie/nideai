import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlaceCard, SceneOutput } from "@app/shared-contracts";

// Populate minimal valid env before importing modules that parse env at load time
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

const { buildMapsSearchCard } = await import("../places/places.service.js");
const { PERSONA_ACTIVITY_BOOST } = await import("./topic-scorer.js");
const {
  DIRECT_TARGET_BONUS,
  MAX_SPEAK_TURNS_PER_WAVE,
  SCORE_JITTER_AMPLITUDE,
  buildScenePrompt,
  classifyTopic,
  createSceneGenerator,
  enforceSceneConstraints,
  resolveTurnPlaceCard,
  scoreCandidates,
} = await import("./index.js");

describe("orchestrator/topic-scorer", () => {
  it("classifies topics and ranks high-affinity personas on top", () => {
    assert.equal(classifyTopic("laper nih makan sate enak dimana ya"), "kuliner_lokal");
    assert.equal(classifyTopic("gw bingung mau resign atau nego gaji"), "karier_finansial");
    assert.equal(classifyTopic("dilema etika dan filosofi masa depan ai"), "topik_berat");
    assert.equal(classifyTopic("capek banget hari ini lagi overthinking"), "curhat");
    assert.equal(classifyTopic("wkwk ngakak liat kucing oren"), "receh_santai");

    const culinaryResult = scoreCandidates({
      text: "laper nih pengen makan sate deket sini",
      randomFn: () => 0.5, // zero jitter
    });
    assert.equal(culinaryResult.topic, "kuliner_lokal");
    assert.equal(culinaryResult.candidates[0]?.persona_id, "ai_bima");
  });

  it("applies +0.50 mention boost when AI name or @handle is mentioned", () => {
    const result = scoreCandidates({
      text: "@doni menurut lu wkwk gimana",
      randomFn: () => 0.5, // zero jitter
    });

    const doni = result.candidates.find((c) => c.persona_id === "ai_doni");
    assert.ok(doni);
    assert.equal(doni.mentioned, true);
    assert.equal(doni.replied_to, false);
    assert.equal(doni.direct_bonus, DIRECT_TARGET_BONUS);
    const doniBoost = PERSONA_ACTIVITY_BOOST.ai_doni ?? 0;
    assert.equal(
      doni.score,
      Number((doni.affinity + doniBoost + 0.5).toFixed(4)),
    );
  });

  it("applies +0.50 reply boost when user replies to an AI bubble", () => {
    const result = scoreCandidates({
      text: "seriusan tuh?",
      replyToSenderId: "ai_raka",
      randomFn: () => 0.5,
    });

    const raka = result.candidates.find((c) => c.persona_id === "ai_raka");
    assert.ok(raka);
    assert.equal(raka.replied_to, true);
    assert.equal(raka.mentioned, false);
    assert.equal(raka.direct_bonus, DIRECT_TARGET_BONUS);
    assert.equal(raka.score, Number((raka.affinity + 0.5).toFixed(4)));
  });

  it("keeps random jitter within [-0.12, +0.12]", () => {
    const low = scoreCandidates({ text: "halo", randomFn: () => 0 });
    const high = scoreCandidates({ text: "halo", randomFn: () => 1 });

    for (const candidate of low.candidates) {
      assert.equal(candidate.jitter, -SCORE_JITTER_AMPLITUDE);
    }
    for (const candidate of high.candidates) {
      assert.equal(candidate.jitter, SCORE_JITTER_AMPLITUDE);
    }
  });
});

describe("orchestrator/scene-generator", () => {
  it("caps SPEAK actions to maximum 3 per wave using mock LLM (single call)", async () => {
    let callCount = 0;
    const rawLlmPayload: SceneOutput = {
      turns: [
        {
          speaker_id: "ai_bima",
          reply_to_ref: "user_latest",
          action: "SPEAK",
          bubbles: ["gas sate madura"],
          attach_place_card: false,
        },
        {
          speaker_id: "ai_nadia",
          reply_to_ref: "ai_bima",
          action: "SPEAK",
          bubbles: ["ikut dong"],
          attach_place_card: false,
        },
        {
          speaker_id: "ai_doni",
          reply_to_ref: "user_latest",
          action: "REACT",
          emoji: "🔥",
          attach_place_card: false,
        },
        {
          speaker_id: "ai_sari",
          reply_to_ref: "user_latest",
          action: "SPEAK",
          bubbles: ["jangan lupa minum air hangat"],
          attach_place_card: false,
        },
        {
          speaker_id: "ai_raka",
          reply_to_ref: "user_latest",
          action: "SPEAK",
          bubbles: ["cek budget dulu"],
          attach_place_card: false,
        },
      ],
      silent_members: [],
    };

    const generator = createSceneGenerator({
      model: "gemini-2.5-flash-lite",
      client: {
        async generateJson() {
          callCount += 1;
          return JSON.stringify(rawLlmPayload);
        },
      },
    });

    const scoring = scoreCandidates({
      text: "laper nih makan apa ya",
      randomFn: () => 0.5,
    });
    const prompt = buildScenePrompt({
      userText: "laper nih makan apa ya",
      userDisplayName: "Tester",
      latestUserMessageId: "00000000-0000-4000-8000-000000000010",
      replyToMessageId: null,
      scoring,
      memorySummary: null,
      recentMessages: [],
      location: {
        is_location_topic: true,
        is_map_confirm: false,
        user_has_location: false,
        places_available: false,
        places: [],
      },
    });

    assert.match(prompt.userPrompt, /DILARANG KERAS/);
    assert.match(prompt.userPrompt, /maps_search_query/);

    const scene = await generator.generateScene(prompt);
    assert.equal(callCount, 1);

    const speakTurns = scene.turns.filter((t) => t.action === "SPEAK");
    const reactTurns = scene.turns.filter((t) => t.action === "REACT");
    assert.equal(speakTurns.length, MAX_SPEAK_TURNS_PER_WAVE);
    assert.equal(reactTurns.length, 1);
    assert.ok(scene.silent_members.includes("ai_raka"));

    const enforced = enforceSceneConstraints(rawLlmPayload);
    assert.equal(
      enforced.turns.filter((t) => t.action === "SPEAK").length,
      MAX_SPEAK_TURNS_PER_WAVE,
    );
  });
});

describe("orchestrator/turn-runner place_card resolution", () => {
  it("prioritizes getSessionPlaceById when referenced_place_id is present in Redis", async () => {
    const cachedCard: PlaceCard = {
      place_id: "p1",
      name: "Sate Mang Ujang",
      short_address: "Jl. Centex, Ciracas",
      category: "Satay Restaurant",
      maps_url: "https://maps.google.com/?cid=123456",
    };

    const resolved = await resolveTurnPlaceCard(
      "room-1",
      {
        attach_place_card: true,
        referenced_place_id: "p1",
        maps_search_query: "sate madura terdekat",
      },
      "Jakarta Timur",
      {
        getSessionPlaceById: async () => cachedCard,
        buildMapsSearchCard,
      },
    );

    assert.deepEqual(resolved, cachedCard);
  });

  it("falls back to buildMapsSearchCard when session place is not found and maps_search_query exists", async () => {
    const resolved = await resolveTurnPlaceCard(
      "room-1",
      {
        attach_place_card: true,
        referenced_place_id: "p1",
        maps_search_query: "sate madura terdekat",
      },
      "Ciracas",
      {
        getSessionPlaceById: async () => null,
        buildMapsSearchCard,
      },
    );

    assert.ok(resolved);
    assert.equal(resolved.place_id, "search");
    assert.equal(resolved.name, "Cari sate madura terdekat");
    assert.equal(resolved.short_address, "Ciracas");
    assert.ok(
      resolved.maps_url.startsWith("https://www.google.com/maps/search/?"),
    );
    assert.ok(resolved.maps_url.includes("sate+madura+terdekat+Ciracas"));
  });

  it("returns null when attach_place_card is false", async () => {
    const resolved = await resolveTurnPlaceCard(
      "room-1",
      {
        attach_place_card: false,
        referenced_place_id: "p1",
        maps_search_query: "sate madura",
      },
      null,
      {
        getSessionPlaceById: async () => {
          throw new Error("should not be called");
        },
        buildMapsSearchCard,
      },
    );

    assert.equal(resolved, null);
  });
});
