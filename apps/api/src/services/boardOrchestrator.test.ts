import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BOARD_INITIAL_READ_DELAY_MS,
  BOARD_INTER_SPEAKER_DELAY_MS,
  BOARD_PRE_MODERATOR_DELAY_MS,
  appendBoardMessage,
  controlBoardTimer,
  detectMeetingStartCommand,
  detectModeratorTimerCommand,
  extractBoardMentions,
  formatDurationIndonesian,
  getOrCreateBoardRoom,
  isChairmanConcludingMessage,
  normalizeSelectedSpeakers,
  removeBoardRoomRuntime,
  runBoardCycle,
  runBoardVote,
  sanitizeBoardChatText,
  selectRelevantSpeakers,
  stopBoardCycle,
  type BoardMessage,
} from "./boardOrchestrator.js";
import { inferRoomTypeFromTitle } from "../modules/rooms/rooms.service.js";

describe("boardOrchestrator relevance scoring", () => {
  it("caps selection at 2 and excludes moderator/chairman", () => {
    const result = normalizeSelectedSpeakers(
      ["moderator", "cto", "cfo", "cmo", "chairman"],
      "initial",
    );
    assert.deepEqual(result, ["cto", "cfo"]);
  });

  it("excludes last speaker during rebuttal", () => {
    const result = normalizeSelectedSpeakers(
      ["cto", "cfo"],
      "rebuttal",
      "cto",
    );
    assert.deepEqual(result, ["cfo"]);
  });

  it("falls back to ['ceo'] on initial parse failure and [] on rebuttal", async () => {
    const badClient = {
      async generateJsonArray() {
        return "not valid json";
      },
    };
    const initial = await selectRelevantSpeakers("Beli laptop", [], "initial", undefined, {
      client: badClient,
    });
    const rebuttal = await selectRelevantSpeakers("Beli laptop", [], "rebuttal", "cto", {
      client: badClient,
    });
    assert.deepEqual(initial, ["ceo"]);
    assert.deepEqual(rebuttal, []);
  });
});

describe("boardOrchestrator plain chat sanitizer", () => {
  it("strips bold/italic markers, headings, bullets, and explicit control headers", () => {
    const raw = [
      "### Agenda: Beli Laptop",
      "**Hak Veto:** Keputusan ada di Chairman.",
      "- Menurut *Sebastian*, spesifikasi **16 GB** sudah cukup.",
    ].join("\n");

    const cleaned = sanitizeBoardChatText(raw);
    assert.equal(cleaned.includes("*"), false);
    assert.equal(cleaned.includes("#"), false);
    assert.equal(/agenda\s*:/i.test(cleaned), false);
    assert.equal(/hak\s+veto\s*:/i.test(cleaned), false);
    assert.match(cleaned, /Sebastian/);
    assert.match(cleaned, /Chairman/);
  });

  it("detects automatic Chairman veto/concluding messages without catching normal questions", () => {
    assert.equal(isChairmanConcludingMessage("stop"), true);
    assert.equal(isChairmanConcludingMessage("cukup sampai sini"), true);
    assert.equal(isChairmanConcludingMessage("saya putuskan pilih opsi A"), true);
    assert.equal(isChairmanConcludingMessage("tutup rapat"), true);
    assert.equal(
      isChairmanConcludingMessage("Kalau laptop A vs B mana yang lebih awet?"),
      false,
    );
  });
});

describe("boardOrchestrator autonomous rebuttal loop", () => {
  it("runs 1-2 initial speakers -> max 2 rebuttal rounds -> moderator closing with pacing delays", async () => {
    const roomId = "test-board-room-1";
    removeBoardRoomRuntime(roomId);
    const room = getOrCreateBoardRoom(roomId);
    room.phase = "in_progress";
    room.agenda = "Beli laptop baru budget 15 juta";

    const persisted: BoardMessage[] = [];
    const selectorCalls: string[] = [];
    const delays: number[] = [];

    const mockSelect = async (
      _agenda: string,
      _history: BoardMessage[],
      mode: "initial" | "rebuttal",
    ) => {
      selectorCalls.push(mode);
      if (mode === "initial") {
        return ["cto", "cfo"] as const;
      }
      if (selectorCalls.filter((c) => c === "rebuttal").length === 1) {
        return ["coo"] as const;
      }
      return ["cmo"] as const;
    };

    await runBoardCycle(roomId, {
      selectSpeakersFn: mockSelect as unknown as typeof selectRelevantSpeakers,
      sleepFn: async (ms) => {
        delays.push(ms);
      },
      streamClient: {
        async streamText({ onChunk }) {
          onChunk("**Pendapat** singkat.");
          return "**Pendapat** singkat.";
        },
      },
      persistMessage: async (msg) => {
        persisted.push(msg);
      },
    });

    assert.deepEqual(
      persisted.map((m) => m.senderId),
      ["cto", "cfo", "coo", "cmo", "moderator"],
    );
    assert.equal(persisted[0]?.content, "Pendapat singkat.");
    assert.deepEqual(delays, [
      BOARD_INITIAL_READ_DELAY_MS,
      BOARD_INTER_SPEAKER_DELAY_MS,
      BOARD_INTER_SPEAKER_DELAY_MS,
      BOARD_INTER_SPEAKER_DELAY_MS,
      BOARD_PRE_MODERATOR_DELAY_MS,
    ]);
    assert.equal(room.currentRebuttalRound, 2);
    assert.equal(room.isProcessing, false);
    assert.equal(room.abortController, null);
    removeBoardRoomRuntime(roomId);
  });

  it("breaks early to moderator when rebuttal returns empty array", async () => {
    const roomId = "test-board-room-2";
    removeBoardRoomRuntime(roomId);
    const room = getOrCreateBoardRoom(roomId);
    room.phase = "in_progress";
    room.agenda = "Pilih vendor cloud";

    const persisted: BoardMessage[] = [];

    await runBoardCycle(roomId, {
      selectSpeakersFn: (async (_a: string, _h: BoardMessage[], mode: "initial" | "rebuttal") =>
        mode === "initial" ? ["ciso"] : []) as unknown as typeof selectRelevantSpeakers,
      sleepFn: async () => undefined,
      streamClient: {
        async streamText({ onChunk }) {
          onChunk("Analisis keamanan.");
          return "Analisis keamanan.";
        },
      },
      persistMessage: async (msg) => {
        persisted.push(msg);
      },
    });

    assert.deepEqual(
      persisted.map((m) => m.senderId),
      ["ciso", "moderator"],
    );
    assert.equal(room.currentRebuttalRound, 0);
    assert.equal(room.isProcessing, false);
    removeBoardRoomRuntime(roomId);
  });

  it("stops immediately when stopBoardCycle aborts the cycle", async () => {
    const roomId = "test-board-room-3";
    removeBoardRoomRuntime(roomId);
    const room = getOrCreateBoardRoom(roomId);
    room.phase = "in_progress";
    room.agenda = "Evaluasi langganan SaaS";

    const persisted: BoardMessage[] = [];

    await runBoardCycle(roomId, {
      selectSpeakersFn: (async (_a: string, _h: BoardMessage[], mode: "initial" | "rebuttal") =>
        mode === "initial" ? ["cto", "cfo"] : ["coo"]) as unknown as typeof selectRelevantSpeakers,
      sleepFn: async () => undefined,
      streamClient: {
        async streamText({ signal, onChunk }) {
          onChunk("Setengah jalan");
          stopBoardCycle(roomId);
          assert.equal(signal.aborted, true);
          return "Setengah jalan";
        },
      },
      persistMessage: async (msg) => {
        persisted.push(msg);
      },
    });

    assert.equal(persisted.length, 0);
    assert.equal(room.isProcessing, false);
    assert.equal(room.abortController, null);
    removeBoardRoomRuntime(roomId);
  });
});

describe("boardOrchestrator pre-meeting agenda preparation", () => {
  it("prepares, edits, and starts meeting only after Chairman gives start signal", async () => {
    const roomId = "test-board-agenda-1";
    removeBoardRoomRuntime(roomId);
    const room = getOrCreateBoardRoom(roomId);
    assert.equal(room.phase, "planning");
    assert.equal(detectMeetingStartCommand("mulai rapat"), true);
    assert.equal(detectMeetingStartCommand("tambah agenda garansi"), false);

    const persisted: BoardMessage[] = [];
    const commonDeps = {
      agendaPlannerClient: null,
      sleepFn: async () => undefined,
      saveMetaFn: async () => undefined,
      nowFn: () => 1_700_000_000_000,
      selectSpeakersFn: (async (_a: string, _h: BoardMessage[], mode: "initial" | "rebuttal") =>
        mode === "initial" ? ["cto"] : []) as unknown as typeof selectRelevantSpeakers,
      streamClient: {
        async streamText({ onChunk }: { onChunk: (d: string) => void }) {
          onChunk("Agenda tercatat.");
          return "Agenda tercatat.";
        },
      },
      persistMessage: async (msg: BoardMessage) => {
        persisted.push(msg);
      },
    };

    // 1. Chairman proposes initial topic -> only Moderator responds and builds agenda list
    appendBoardMessage(roomId, {
      id: "u1",
      roomId,
      senderId: "chairman",
      senderName: "Chairman",
      content: "Bahas beli keyboard kerja 1,5 juta",
      timestamp: 1_700_000_000_000,
    });
    await runBoardCycle(roomId, commonDeps);
    assert.equal(room.phase, "planning");
    assert.equal(room.agendas.length, 2);
    assert.deepEqual(
      persisted.map((m) => m.senderId),
      ["moderator"],
    );

    // 2. Chairman removes agenda 2 and adds custom agenda
    appendBoardMessage(roomId, {
      id: "u2",
      roomId,
      senderId: "chairman",
      senderName: "Chairman",
      content: "hapus agenda 2",
      timestamp: 1_700_000_001_000,
    });
    await runBoardCycle(roomId, commonDeps);
    assert.equal(room.agendas.length, 1);

    appendBoardMessage(roomId, {
      id: "u3",
      roomId,
      senderId: "chairman",
      senderName: "Chairman",
      content: "tambah agenda garansi dan layout",
      timestamp: 1_700_000_002_000,
    });
    await runBoardCycle(roomId, commonDeps);
    assert.equal(room.agendas.length, 2);
    assert.equal(room.agendas[1], "garansi dan layout");

    // 3. Chairman starts the meeting -> phase becomes in_progress, timer starts, board begins discussing
    persisted.length = 0;
    appendBoardMessage(roomId, {
      id: "u4",
      roomId,
      senderId: "chairman",
      senderName: "Chairman",
      content: "mulai rapat",
      timestamp: 1_700_000_003_000,
    });
    await runBoardCycle(roomId, commonDeps);
    assert.equal(room.phase, "in_progress");
    assert.equal(room.timerRunning, true);
    assert.equal(room.timerStartedAt, 1_700_000_000_000);
    assert.deepEqual(
      persisted.map((m) => m.senderId),
      ["moderator", "cto", "moderator"],
    );
    removeBoardRoomRuntime(roomId);
  });
});

describe("boardOrchestrator meeting timer chat controls", () => {
  it("formats Indonesian duration strings and handles pause, resume, reset, and end commands", async () => {
    assert.equal(formatDurationIndonesian(45_000), "45 detik");
    assert.equal(formatDurationIndonesian(12 * 60_000 + 35_000), "12 menit 35 detik");
    assert.equal(
      formatDurationIndonesian(3600_000 + 5 * 60_000 + 12_000),
      "1 jam 5 menit 12 detik",
    );
    assert.equal(detectModeratorTimerCommand("Jonathan pause timer"), "pause");
    assert.equal(detectModeratorTimerCommand("lanjut timer"), "resume");
    assert.equal(detectModeratorTimerCommand("reset timer rapat"), "reset");
    assert.equal(detectModeratorTimerCommand("tutup rapat"), "end");

    const roomId = "test-board-timer-1";
    removeBoardRoomRuntime(roomId);
    const room = getOrCreateBoardRoom(roomId);
    room.phase = "in_progress";
    room.timerStartedAt = 1_000_000;
    room.timerElapsedMs = 0;
    room.timerRunning = true;

    let clock = 1_000_000;
    const prompts: string[] = [];
    const deps = {
      sleepFn: async () => undefined,
      saveMetaFn: async () => undefined,
      nowFn: () => clock,
      streamClient: {
        async streamText({ userPrompt, onChunk }: { userPrompt: string; onChunk: (d: string) => void }) {
          prompts.push(userPrompt);
          onChunk("Baik, Chairman.");
          return "Baik, Chairman.";
        },
      },
      persistMessage: async () => undefined,
    };

    // Pause after 90 seconds
    clock = 1_090_000;
    appendBoardMessage(roomId, {
      id: "t1",
      roomId,
      senderId: "chairman",
      senderName: "Chairman",
      content: "Jonathan pause timer sebentar",
      timestamp: clock,
    });
    await runBoardCycle(roomId, deps);
    assert.equal(room.phase, "paused");
    assert.equal(room.timerRunning, false);
    assert.equal(room.timerElapsedMs, 90_000);

    // Resume 60s later (paused time must not be counted)
    clock = 1_150_000;
    appendBoardMessage(roomId, {
      id: "t2",
      roomId,
      senderId: "chairman",
      senderName: "Chairman",
      content: "lanjut timer",
      timestamp: clock,
    });
    await runBoardCycle(roomId, deps);
    assert.equal(room.phase, "in_progress");
    assert.equal(room.timerRunning, true);
    assert.equal(room.timerElapsedMs, 90_000);

    // End 35s later -> total elapsed = 125s (2 menit 5 detik)
    clock = 1_185_000;
    appendBoardMessage(roomId, {
      id: "t3",
      roomId,
      senderId: "chairman",
      senderName: "Chairman",
      content: "tutup rapat",
      timestamp: clock,
    });
    await runBoardCycle(roomId, deps);
    assert.equal(room.phase, "ended");
    assert.equal(room.timerRunning, false);
    assert.equal(room.timerElapsedMs, 125_000);
    assert.match(prompts[prompts.length - 1] ?? "", /2 menit 5 detik/);

    // Reset timer
    appendBoardMessage(roomId, {
      id: "t4",
      roomId,
      senderId: "chairman",
      senderName: "Chairman",
      content: "reset timer",
      timestamp: clock + 1000,
    });
    await runBoardCycle(roomId, deps);
    assert.equal(room.timerElapsedMs, 0);
    removeBoardRoomRuntime(roomId);
  });
});

describe("boardOrchestrator @mention direct targeting", () => {
  it("extracts @name and @role mentions and routes directly to mentioned speakers", async () => {
    assert.deepEqual(
      extractBoardMentions("@Margaret @cto tolong bandingkan opsi ini"),
      ["cfo", "cto"],
    );
    assert.deepEqual(
      extractBoardMentions("@jonathan tolong rangkum sebentar"),
      ["moderator"],
    );

    const roomId = "test-board-mention-1";
    removeBoardRoomRuntime(roomId);
    const room = getOrCreateBoardRoom(roomId);
    room.phase = "in_progress";

    const persisted: BoardMessage[] = [];
    appendBoardMessage(roomId, {
      id: "m1",
      roomId,
      senderId: "chairman",
      senderName: "Chairman",
      content: "@Margaret gimana hitungannya?",
      timestamp: Date.now(),
    });

    await runBoardCycle(roomId, {
      sleepFn: async () => undefined,
      saveMetaFn: async () => undefined,
      selectSpeakersFn: (async () => []) as unknown as typeof selectRelevantSpeakers,
      streamClient: {
        async streamText({ onChunk }) {
          onChunk("Menurut saya biayanya masih aman, Chairman.");
          return "Menurut saya biayanya masih aman, Chairman.";
        },
      },
      persistMessage: async (msg) => {
        persisted.push(msg);
      },
    });

    assert.deepEqual(
      persisted.map((m) => m.senderId),
      ["cfo", "moderator"],
    );
    removeBoardRoomRuntime(roomId);
  });

  it("injects anti-echo diversity prompt for subsequent speakers in the same cycle", async () => {
    const roomId = "test-board-diversity-1";
    removeBoardRoomRuntime(roomId);
    const room = getOrCreateBoardRoom(roomId);
    room.phase = "in_progress";

    const receivedPrompts: string[] = [];
    appendBoardMessage(roomId, {
      id: "d1",
      roomId,
      senderId: "chairman",
      senderName: "Chairman",
      content: "Rekomendasi keyboard kerja budget 1,5 juta?",
      timestamp: Date.now(),
    });

    await runBoardCycle(roomId, {
      sleepFn: async () => undefined,
      saveMetaFn: async () => undefined,
      selectSpeakersFn: (async (_a: string, _h: BoardMessage[], mode: "initial" | "rebuttal") =>
        mode === "initial" ? ["cto", "cfo"] : []) as unknown as typeof selectRelevantSpeakers,
      streamClient: {
        async streamText({ userPrompt, onChunk }) {
          receivedPrompts.push(userPrompt);
          const reply =
            receivedPrompts.length === 1
              ? "Menurut saya Keychron K2 cukup solid."
              : "Saya sarankan alternatif NuPhy Air75 atau Logitech MX Mechanical Mini.";
          onChunk(reply);
          return reply;
        },
      },
      persistMessage: async () => undefined,
    });

    assert.equal(receivedPrompts.length, 3);
    assert.match(receivedPrompts[1] ?? "", /JANGAN diulang/i);
    assert.match(receivedPrompts[1] ?? "", /Keychron K2/);
    removeBoardRoomRuntime(roomId);
  });
});

describe("Board Meeting Pro features (Voting, Timer API, Multi-Room)", () => {
  it("controls meeting timer lifecycle directly via controlBoardTimer", async () => {
    const roomId = "test-board-pro-timer-1";
    removeBoardRoomRuntime(roomId);
    const events: string[] = [];
    getOrCreateBoardRoom(roomId, (e) => events.push(e.type));
    appendBoardMessage(roomId, {
      id: "t1",
      roomId,
      senderId: "chairman",
      senderName: "Chairman",
      content: "Mulai bahas budget Q3",
      timestamp: 1000,
    });

    let now = 10_000;
    const opts = {
      nowFn: () => now,
      saveMetaFn: async () => undefined,
    };

    const started = await controlBoardTimer(roomId, "start", opts);
    assert.equal(started.phase, "in_progress");
    assert.equal(started.timerRunning, true);
    assert.equal(started.timerElapsedMs, 0);

    now = 40_000; // +30s
    const paused = await controlBoardTimer(roomId, "pause", opts);
    assert.equal(paused.phase, "paused");
    assert.equal(paused.timerRunning, false);
    assert.equal(paused.timerElapsedMs, 30_000);

    now = 50_000;
    const resumed = await controlBoardTimer(roomId, "resume", opts);
    assert.equal(resumed.phase, "in_progress");
    assert.equal(resumed.timerRunning, true);
    assert.equal(resumed.timerElapsedMs, 30_000);

    now = 65_000; // +15s = 45s total
    const ended = await controlBoardTimer(roomId, "end", opts);
    assert.equal(ended.phase, "ended");
    assert.equal(ended.timerRunning, false);
    assert.equal(ended.timerElapsedMs, 45_000);

    const reset = await controlBoardTimer(roomId, "reset", opts);
    assert.equal(reset.timerElapsedMs, 0);
    assert.equal(reset.timerRunning, false);
    assert.ok(events.includes("board.state"));

    removeBoardRoomRuntime(roomId);
  });

  it("runs structured C-suite voting with LLM JSON and broadcasts board.vote", async () => {
    const roomId = "test-board-pro-vote-1";
    removeBoardRoomRuntime(roomId);
    const emittedEvents: Array<{ type: string }> = [];
    const persistedMeta: Array<Record<string, unknown> | undefined> = [];
    getOrCreateBoardRoom(roomId, (e) => emittedEvents.push(e));
    appendBoardMessage(roomId, {
      id: "v1",
      roomId,
      senderId: "chairman",
      senderName: "Chairman",
      content: "Apakah kita beli laptop MacBook Pro M4 atau ThinkPad X1?",
      timestamp: 2000,
    });

    const result = await runBoardVote(roomId, "Beli MacBook Pro M4", {
      saveMetaFn: async () => undefined,
      persistMessage: async (_msg, meta) => {
        persistedMeta.push(meta);
      },
      voteClient: {
        async castVotes() {
          return JSON.stringify({
            topic: "Beli MacBook Pro M4",
            summary: "Mayoritas mendukung dengan catatan kontrol anggaran.",
            votes: [
              { role_id: "ceo", stance: "approve", reason: "Mendukung produktivitas jangka panjang." },
              { role_id: "cfo", stance: "conditional", reason: "Setuju jika cicilan 0% dan di bawah pagu." },
              { role_id: "cto", stance: "approve", reason: "Performa chip dan baterai sangat unggul." },
              { role_id: "cmo", stance: "approve", reason: "Kualitas layar dan estetika sangat memuaskan." },
              { role_id: "coo", stance: "conditional", reason: "Pastikan adaptor dan garansi resmi tersedia." },
              { role_id: "ciso", stance: "reject", reason: "Perlu audit kompatibilitas software keamanan dulu." },
            ],
          });
        },
      },
    });

    assert.equal(result.voteCard.topic, "Beli MacBook Pro M4");
    assert.deepEqual(result.voteCard.counts, {
      approve: 3,
      conditional: 2,
      reject: 1,
    });
    assert.equal(result.voteCard.votes.length, 6);
    assert.ok(emittedEvents.some((e) => e.type === "board.vote"));
    assert.equal(persistedMeta[0]?.kind, "board_vote");

    removeBoardRoomRuntime(roomId);
  });

  it("falls back deterministically when voteClient is unavailable", async () => {
    const roomId = "test-board-pro-vote-fallback";
    removeBoardRoomRuntime(roomId);
    getOrCreateBoardRoom(roomId);
    appendBoardMessage(roomId, {
      id: "vf1",
      roomId,
      senderId: "chairman",
      senderName: "Chairman",
      content: "Ekspansi cabang baru",
      timestamp: 3000,
    });

    const result = await runBoardVote(roomId, undefined, {
      voteClient: null,
      persistMessage: async () => undefined,
    });

    assert.equal(result.voteCard.votes.length, 6);
    assert.equal(
      result.voteCard.counts.approve +
        result.voteCard.counts.conditional +
        result.voteCard.counts.reject,
      6,
    );
    removeBoardRoomRuntime(roomId);
  });

  it("classifies custom Board Meeting rooms separately from Grup Tongkrongan", () => {
    assert.equal(inferRoomTypeFromTitle("Grup Tongkrongan"), "tongkrongan");
    assert.equal(inferRoomTypeFromTitle("  grup tongkrongan "), "tongkrongan");
    assert.equal(inferRoomTypeFromTitle("Board Meeting"), "board_meeting");
    assert.equal(inferRoomTypeFromTitle("Rapat Strategi Q3"), "board_meeting");
    assert.equal(inferRoomTypeFromTitle("Evaluasi Beli Mobil"), "board_meeting");
  });
});
