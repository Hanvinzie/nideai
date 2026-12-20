import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BOARD_INITIAL_READ_DELAY_MS,
  BOARD_INTER_SPEAKER_DELAY_MS,
  BOARD_PRE_MODERATOR_DELAY_MS,
  getOrCreateBoardRoom,
  isChairmanConcludingMessage,
  normalizeSelectedSpeakers,
  removeBoardRoomRuntime,
  runBoardCycle,
  sanitizeBoardChatText,
  selectRelevantSpeakers,
  stopBoardCycle,
  type BoardMessage,
} from "./boardOrchestrator.js";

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
