import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getOrCreateBoardRoom,
  normalizeSelectedSpeakers,
  removeBoardRoomRuntime,
  runBoardCycle,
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

describe("boardOrchestrator autonomous rebuttal loop", () => {
  it("runs 1-2 initial speakers -> max 2 rebuttal rounds -> moderator closing", async () => {
    const roomId = "test-board-room-1";
    removeBoardRoomRuntime(roomId);
    const room = getOrCreateBoardRoom(roomId);
    room.agenda = "Beli laptop baru budget 15 juta";

    const persisted: BoardMessage[] = [];
    const selectorCalls: string[] = [];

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
      streamClient: {
        async streamText({ onChunk }) {
          onChunk("Pendapat singkat.");
          return "Pendapat singkat.";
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
