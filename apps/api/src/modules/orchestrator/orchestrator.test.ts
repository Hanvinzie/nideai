import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlaceCard, SceneOutput, WsServerEvent } from "@app/shared-contracts";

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
const {
  PERSONA_ACTIVITY_BOOST,
  RECENCY_COOLDOWN_PENALTY,
  extractRecentSpeakerCounts,
  rollWaveDynamics,
} = await import("./topic-scorer.js");
const { formatRelativeMessageTimestamp, groupConsecutiveMessages } = await import("./prompt-builder.js");
const {
  MAX_INTER_BUBBLE_PAUSE_MS,
  MAX_TYPING_DELAY_MS,
  MIN_INTER_BUBBLE_PAUSE_MS,
  MIN_TYPING_DELAY_MS,
  executeTurnWave,
} = await import("./turn-runner.js");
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

  it("rolls sepi/normal/ramai wave distributions matching ~18/57/25 weights", () => {
    // Deterministic pseudo-random sequence (LCG) for reproducible distribution check
    let seed = 42;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    const counts = { sepi: 0, normal: 0, ramai: 0 };
    let speakSum = 0;
    const samples = 5000;

    for (let i = 0; i < samples; i += 1) {
      const result = rollWaveDynamics({
        topic: i % 2 === 0 ? "receh_santai" : "karier_finansial",
        randomFn: nextRand,
      });
      counts[result.waveMode] += 1;
      speakSum += result.targetSpeakCount;
    }

    const sepiRatio = counts.sepi / samples;
    const normalRatio = counts.normal / samples;
    const ramaiRatio = counts.ramai / samples;
    const avgSpeak = speakSum / samples;

    assert.ok(sepiRatio > 0.14 && sepiRatio < 0.22, `sepiRatio=${sepiRatio}`);
    assert.ok(normalRatio > 0.52 && normalRatio < 0.62, `normalRatio=${normalRatio}`);
    assert.ok(ramaiRatio > 0.21 && ramaiRatio < 0.29, `ramaiRatio=${ramaiRatio}`);
    assert.ok(avgSpeak >= 2.0 && avgSpeak <= 3.0, `avgSpeak=${avgSpeak}`);
  });

  it("handles direct target override in rollWaveDynamics", () => {
    // 1 target during sepi remains allowed alone
    const singleTargetSepi = rollWaveDynamics({
      directTargetCount: 1,
      randomFn: () => 0.05,
    });
    assert.equal(singleTargetSepi.waveMode, "sepi");
    assert.equal(singleTargetSepi.targetSpeakCount, 1);
    assert.equal(singleTargetSepi.isDirectTargetOverride, true);

    // 2 targets during sepi promotes to normal with at least 2 speakers
    const multiTarget = rollWaveDynamics({
      directTargetCount: 2,
      randomFn: () => 0.05,
    });
    assert.equal(multiTarget.waveMode, "normal");
    assert.equal(multiTarget.targetSpeakCount, 2);
    assert.equal(multiTarget.isDirectTargetOverride, true);
  });

  it("applies recency cooldown penalty for speakers in the last 2 turns unless directly targeted", () => {
    const history = [
      { sender_type: "user" as const, sender_id: "user-1" },
      { sender_type: "ai" as const, sender_id: "ai_bima" },
      { sender_type: "ai" as const, sender_id: "ai_nadia" },
      { sender_type: "user" as const, sender_id: "user-1" },
      { sender_type: "ai" as const, sender_id: "ai_bima" },
    ];
    const recentCounts = extractRecentSpeakerCounts(history, 2);
    assert.equal(recentCounts.ai_bima, 2);
    assert.equal(recentCounts.ai_nadia, 1);

    const scored = scoreCandidates({
      text: "laper nih pengen makan sate",
      recentSpeakers: recentCounts,
      randomFn: () => 0.5,
    });
    const bima = scored.candidates.find((c) => c.persona_id === "ai_bima");
    const nadia = scored.candidates.find((c) => c.persona_id === "ai_nadia");
    assert.ok(bima);
    assert.ok(nadia);
    assert.equal(bima.cooldown_penalty, Number((2 * RECENCY_COOLDOWN_PENALTY).toFixed(4)));
    assert.equal(nadia.cooldown_penalty, RECENCY_COOLDOWN_PENALTY);

    // Mentioned speaker is exempt from cooldown penalty
    const mentioned = scoreCandidates({
      text: "@bima gimana menurut lu",
      recentSpeakers: recentCounts,
      randomFn: () => 0.5,
    });
    const mentionedBima = mentioned.candidates.find((c) => c.persona_id === "ai_bima");
    assert.ok(mentionedBima);
    assert.equal(mentionedBima.mentioned, true);
    assert.equal(mentionedBima.cooldown_penalty, 0);
  });

  it("activates late-night mode: caps wave to 1-2 AI, prioritizes Doni, and puts Sari/Bima to sleep unless mentioned", () => {
    // Wave dynamics strictly 1 or 2 during late night (~55% / ~45%)
    const waveCounts = { 1: 0, 2: 0 };
    for (let i = 0; i < 1000; i += 1) {
      const r = i / 1000;
      const wave = rollWaveDynamics({
        isLateNight: true,
        topic: "receh_santai",
        randomFn: () => r,
      });
      assert.ok(
        wave.targetSpeakCount === 1 || wave.targetSpeakCount === 2,
        `unexpected late-night count: ${wave.targetSpeakCount}`,
      );
      waveCounts[wave.targetSpeakCount] += 1;
    }
    assert.ok(waveCounts[1] > 500 && waveCounts[1] < 600);
    assert.ok(waveCounts[2] > 400 && waveCounts[2] < 500);

    // Explicit multi-mention (3+) still overrides
    const multiMention = rollWaveDynamics({
      isLateNight: true,
      directTargetCount: 3,
      randomFn: () => 0.1,
    });
    assert.equal(multiMention.targetSpeakCount, 3);

    // Scoring: Doni ranks #1 even with cooldown history; Sari & Bima rank bottom
    const scored = scoreCandidates({
      text: "lagi bosen nih ngobrol yuk",
      recentSpeakers: { ai_doni: 2 },
      isLateNight: true,
      randomFn: () => 0.5,
    });
    assert.equal(scored.candidates[0]?.persona_id, "ai_doni");
    const doni = scored.candidates.find((c) => c.persona_id === "ai_doni")!;
    const sari = scored.candidates.find((c) => c.persona_id === "ai_sari")!;
    const bima = scored.candidates.find((c) => c.persona_id === "ai_bima")!;
    assert.equal(doni.late_night_offset, 0.45);
    assert.ok(doni.cooldown_penalty < 2 * RECENCY_COOLDOWN_PENALTY);
    assert.equal(sari.late_night_offset, -0.6);
    assert.equal(bima.late_night_offset, -0.6);
    assert.ok(sari.score < 0.2);
    assert.ok(bima.score < 0.4);

    // Direct mention wakes Sari up without sleeping penalty
    const wakeSari = scoreCandidates({
      text: "@sari masih bangun ga",
      isLateNight: true,
      randomFn: () => 0.5,
    });
    const wokenSari = wakeSari.candidates.find((c) => c.persona_id === "ai_sari")!;
    assert.equal(wokenSari.late_night_offset, 0);
    assert.equal(wokenSari.direct_bonus, DIRECT_TARGET_BONUS);
  });
});

describe("orchestrator/scene-generator", () => {
  it("allows up to 4 SPEAK actions in ramai mode and trims to targetSpeakCount (single call)", async () => {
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
    const ramaiWave = {
      waveMode: "ramai" as const,
      targetSpeakCount: 4,
      maxReactCount: 1,
      isDirectTargetOverride: false,
    };
    const prompt = buildScenePrompt({
      userText: "laper nih makan apa ya",
      userDisplayName: "Tester",
      latestUserMessageId: "00000000-0000-4000-8000-000000000010",
      replyToMessageId: null,
      scoring,
      waveDynamics: ramaiWave,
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
    assert.match(prompt.userPrompt, /wave_mode: ramai/);
    assert.match(prompt.systemInstruction, /ANTI-TEMPLATE STRUKTUR/);

    const scene = await generator.generateScene(prompt, {
      maxSpeakTurns: ramaiWave.targetSpeakCount,
      maxReactTurns: ramaiWave.maxReactCount,
    });
    assert.equal(callCount, 1);

    const speakTurns = scene.turns.filter((t) => t.action === "SPEAK");
    const reactTurns = scene.turns.filter((t) => t.action === "REACT");
    assert.equal(speakTurns.length, MAX_SPEAK_TURNS_PER_WAVE);
    assert.equal(reactTurns.length, 1);

    // Strictly trims down to targetSpeakCount when wave is smaller (e.g. normal=2 or sepi=1)
    const enforcedNormal = enforceSceneConstraints(rawLlmPayload, {
      maxSpeakTurns: 2,
      maxReactTurns: 1,
    });
    assert.equal(
      enforcedNormal.turns.filter((t) => t.action === "SPEAK").length,
      2,
    );
    assert.ok(enforcedNormal.silent_members.includes("ai_sari"));
    assert.ok(enforcedNormal.silent_members.includes("ai_raka"));

    const enforcedSepi = enforceSceneConstraints(rawLlmPayload, {
      maxSpeakTurns: 1,
      maxReactTurns: 1,
    });
    assert.equal(
      enforcedSepi.turns.filter((t) => t.action === "SPEAK").length,
      1,
    );
    assert.equal(
      enforcedSepi.turns.filter((t) => t.action === "REACT").length,
      1,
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

describe("orchestrator/turn-runner sequential multi-bubble delivery", () => {
  it("emits 3 separate messages sequentially with delays, quote only on first, placeCard only on last", async () => {
    const events: WsServerEvent[] = [];
    const sleeps: number[] = [];
    const persistedIds: string[] = [];
    const persistedReplies: Array<string | null> = [];
    const samplePlaceCard: PlaceCard = {
      place_id: "p1",
      name: "Bakmi Ayam Enak",
      short_address: "Ciracas",
      category: "Noodle",
      maps_url: "https://maps.google.com/?cid=999",
    };

    const result = await executeTurnWave({
      roomId: "room-seq",
      waveId: "wave-seq",
      userMessageId: "user-msg-1",
      scene: {
        turns: [
          {
            speaker_id: "ai_nadia",
            reply_to_ref: "user_latest",
            action: "SPEAK",
            bubbles: [
              "seriusan baru kejadian?",
              "tapi jujur gw ga kaget sih",
              "coba cek tempat makan deket sini",
            ],
            attach_place_card: true,
            referenced_place_id: "p1",
          },
        ],
        silent_members: ["ai_raka", "ai_sari", "ai_bima", "ai_doni"],
      },
      emit: (ev) => events.push(ev),
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
      isWaveActiveFn: async () => true,
      persistBubbleFn: async (data) => {
        persistedIds.push(data.id);
        persistedReplies.push(data.replyToMessageId);
      },
      resolvePlaceCardFn: async () => samplePlaceCard,
      randomFn: () => 0.5,
    });

    assert.equal(result.cancelled, false);
    assert.equal(persistedIds.length, 3);
    assert.equal(new Set(persistedIds).size, 3);
    assert.deepEqual(persistedReplies, ["user-msg-1", null, null]);

    const bubbleEvents = events.filter((e) => e.type === "message.bubble");
    assert.equal(bubbleEvents.length, 3);
    assert.equal(bubbleEvents[0]?.payload.bubble_index, 0);
    assert.equal(bubbleEvents[0]?.payload.is_last_bubble, true);
    assert.equal(bubbleEvents[0]?.payload.reply_to_message_id, "user-msg-1");
    assert.equal(bubbleEvents[0]?.payload.place_card, null);
    assert.equal(bubbleEvents[1]?.payload.reply_to_message_id, null);
    assert.equal(bubbleEvents[1]?.payload.place_card, null);
    assert.equal(bubbleEvents[2]?.payload.reply_to_message_id, null);
    assert.deepEqual(bubbleEvents[2]?.payload.place_card, samplePlaceCard);

    // typing starts once before first bubble and stops once after last bubble
    const firstEvent = events[0];
    const lastEvent = events[events.length - 1];
    assert.ok(firstEvent && firstEvent.type === "ai.typing");
    assert.equal(firstEvent.payload.is_typing, true);
    assert.ok(lastEvent && lastEvent.type === "ai.typing");
    assert.equal(lastEvent.payload.is_typing, false);

    // read_delay, typing1, pause1, typing2, pause2, typing3
    assert.equal(sleeps.length, 6);
    assert.ok(sleeps[1]! >= MIN_TYPING_DELAY_MS && sleeps[1]! <= MAX_TYPING_DELAY_MS);
    assert.ok(
      sleeps[2]! >= MIN_INTER_BUBBLE_PAUSE_MS &&
        sleeps[2]! <= MAX_INTER_BUBBLE_PAUSE_MS,
    );
    assert.ok(sleeps[3]! >= MIN_TYPING_DELAY_MS && sleeps[3]! <= MAX_TYPING_DELAY_MS);
    assert.ok(
      sleeps[4]! >= MIN_INTER_BUBBLE_PAUSE_MS &&
        sleeps[4]! <= MAX_INTER_BUBBLE_PAUSE_MS,
    );
    assert.ok(sleeps[5]! >= MIN_TYPING_DELAY_MS && sleeps[5]! <= MAX_TYPING_DELAY_MS);
  });

  it("stops remaining bubbles and emits typing stop on barge-in after first bubble", async () => {
    const events: WsServerEvent[] = [];
    let bubbleCount = 0;
    let active = true;

    const result = await executeTurnWave({
      roomId: "room-barge",
      waveId: "wave-barge",
      userMessageId: "user-msg-2",
      scene: {
        turns: [
          {
            speaker_id: "ai_doni",
            reply_to_ref: "user_latest",
            action: "SPEAK",
            bubbles: ["bubble satu", "bubble dua", "bubble tiga"],
            attach_place_card: false,
          },
        ],
        silent_members: ["ai_raka", "ai_sari", "ai_bima", "ai_nadia"],
      },
      emit: (ev) => events.push(ev),
      sleepFn: async () => undefined,
      isWaveActiveFn: async () => active,
      persistBubbleFn: async () => {
        bubbleCount += 1;
        // Simulate user barge-in immediately after bubble 1 is persisted
        if (bubbleCount === 1) {
          active = false;
        }
      },
      resolvePlaceCardFn: async () => null,
      emitCancelOnAbort: true,
    });

    assert.equal(result.cancelled, true);
    assert.equal(bubbleCount, 1);
    const bubbleEvents = events.filter((e) => e.type === "message.bubble");
    assert.equal(bubbleEvents.length, 1);
    assert.equal(bubbleEvents[0]?.payload.text, "bubble satu");

    const stopTyping = events.find(
      (e) => e.type === "ai.typing" && e.payload.is_typing === false,
    );
    assert.ok(stopTyping);
    assert.ok(events.some((e) => e.type === "turn.cancelled"));
  });
});

describe("orchestrator/prompt-builder context grouping", () => {
  it("groups consecutive bubbles from same sender within 2 minutes so CONTEXT_MESSAGE_LIMIT counts turns", () => {
    const base = Date.parse("2026-12-20T01:00:00Z");
    const messages = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        sender_type: "user" as const,
        sender_id: "user-1",
        canonical_text: "hai semua",
        reply_to_message_id: null,
        created_at: new Date(base),
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        sender_type: "ai" as const,
        sender_id: "ai_nadia",
        canonical_text: "halo",
        reply_to_message_id: "11111111-1111-4111-8111-111111111111",
        created_at: new Date(base + 5_000),
      },
      {
        id: "33333333-3333-4333-8333-333333333333",
        sender_type: "ai" as const,
        sender_id: "ai_nadia",
        canonical_text: "baru muncul nih",
        reply_to_message_id: null,
        created_at: new Date(base + 7_000),
      },
      {
        id: "44444444-4444-4444-8444-444444444444",
        sender_type: "ai" as const,
        sender_id: "ai_nadia",
        canonical_text: "tadi ketiduran dikit",
        reply_to_message_id: null,
        created_at: new Date(base + 9_000),
      },
      {
        id: "55555555-5555-4555-8555-555555555555",
        sender_type: "ai" as const,
        sender_id: "ai_doni",
        canonical_text: "udah biasa",
        reply_to_message_id: null,
        created_at: new Date(base + 15_000),
      },
      // Same sender (ai_doni) but > 2 minutes later -> separate turn
      {
        id: "66666666-6666-4666-8666-666666666666",
        sender_type: "ai" as const,
        sender_id: "ai_doni",
        canonical_text: "btw jadi ngobrol ga",
        reply_to_message_id: null,
        created_at: new Date(base + 15_000 + 180_000),
      },
    ];

    const grouped = groupConsecutiveMessages(messages);
    assert.equal(grouped.length, 4);
    assert.equal(grouped[1]?.canonical_text, "halo baru muncul nih tadi ketiduran dikit");
    assert.equal(grouped[1]?.reply_to_message_id, "11111111-1111-4111-8111-111111111111");
    assert.equal(grouped[2]?.canonical_text, "udah biasa");
    assert.equal(grouped[3]?.canonical_text, "btw jadi ngobrol ga");

    const scoring = scoreCandidates({ text: "iya nih", randomFn: () => 0.5 });
    const prompt = buildScenePrompt({
      userText: "iya nih",
      userDisplayName: "Tester",
      latestUserMessageId: "00000000-0000-4000-8000-000000000099",
      replyToMessageId: null,
      scoring,
      memorySummary: null,
      recentMessages: messages,
      location: {
        is_location_topic: false,
        is_map_confirm: false,
        user_has_location: false,
        places_available: false,
        places: [],
      },
      contextMessageLimit: 3,
    });

    assert.match(prompt.userPrompt, /=== 3 PESAN TERAKHIR ===/);
    assert.match(prompt.userPrompt, /halo baru muncul nih tadi ketiduran dikit/);
    assert.match(prompt.userPrompt, /btw jadi ngobrol ga/);
  });

  it("places natural 3-4 letter nickname rules in static systemInstruction without moving dynamic context up", () => {
    const scoring = scoreCandidates({ text: "halo", randomFn: () => 0.5 });
    const prompt = buildScenePrompt({
      userText: "halo semuanya",
      userDisplayName: "Vincent",
      latestUserMessageId: "00000000-0000-4000-8000-000000000100",
      replyToMessageId: null,
      scoring,
      memorySummary: null,
      recentMessages: [],
      timeContext: "Minggu, 20 Des 2026, 02:10 WIB",
      weatherContext: "Prakiraan cuaca: Cerah Berawan, 27°C.",
      isLateNight: true,
      location: {
        is_location_topic: false,
        is_map_confirm: false,
        user_has_location: false,
        places_available: false,
        places: [],
      },
    });

    assert.match(prompt.systemInstruction, /NAMA PANGGILAN NATURAL \(3-4 HURUF\)/);
    assert.match(prompt.systemInstruction, /Vincent -> Vin \(JANGAN Vince\)/);
    assert.match(prompt.systemInstruction, /Nicholas -> Nico \(JANGAN Nicho\)/);
    assert.match(prompt.systemInstruction, /Jonathan -> Jon atau Jona/);
    assert.match(prompt.systemInstruction, /Daniel -> Dan atau Dani/);
    assert.match(prompt.systemInstruction, /Alexander -> Alex/);

    // Dynamic context must remain strictly inside userPrompt for prompt caching
    assert.doesNotMatch(prompt.systemInstruction, /02:10 WIB/);
    assert.doesNotMatch(prompt.systemInstruction, /Cerah Berawan/);
    assert.doesNotMatch(prompt.systemInstruction, /=== DINAMIKA WAVE ===/);
    assert.match(prompt.userPrompt, /\[KONTEKS REAL-TIME\]/);
    assert.match(prompt.userPrompt, /02:10 WIB/);
    assert.match(prompt.userPrompt, /Cerah Berawan/);
  });

  it("includes user correction rule and relative timestamps in conversation history", () => {
    const now = new Date("2026-12-21T08:00:00Z"); // 15:00 WIB
    const yesterday = new Date("2026-12-20T14:30:00Z"); // Kemarin 21:30 WIB
    const todayEarlier = new Date("2026-12-21T06:15:00Z"); // Hari ini 13:15 WIB

    assert.equal(
      formatRelativeMessageTimestamp(yesterday, now, "Asia/Jakarta"),
      "Kemarin 21:30",
    );
    assert.equal(
      formatRelativeMessageTimestamp(todayEarlier, now, "Asia/Jakarta"),
      "Hari ini 13:15",
    );

    const scoring = scoreCandidates({
      text: "bukan kemarin, itu 2 hari lalu",
      randomFn: () => 0.5,
    });
    const prompt = buildScenePrompt({
      userText: "bukan kemarin, itu 2 hari lalu",
      userDisplayName: "Vin",
      latestUserMessageId: "00000000-0000-4000-8000-000000000200",
      replyToMessageId: null,
      scoring,
      memorySummary: null,
      recentMessages: [
        {
          id: "00000000-0000-4000-8000-000000000199",
          sender_type: "user",
          sender_id: "u1",
          canonical_text: "tadi malam meeting sampai jam 9",
          reply_to_message_id: null,
          created_at: yesterday,
        },
      ],
      timezone: "Asia/Jakarta",
      now,
      location: {
        is_location_topic: false,
        is_map_confirm: false,
        user_has_location: false,
        places_available: false,
        places: [],
      },
    });

    assert.match(prompt.systemInstruction, /TERBUKA TERHADAP KOREKSI/);
    assert.match(prompt.userPrompt, /Kemarin 21:30/);
  });
});
