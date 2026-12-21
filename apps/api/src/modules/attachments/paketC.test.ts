import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  WsMessageReactionPayloadSchema,
  WsMessageSendPayloadSchema,
} from "@app/shared-contracts";
import { buildScenePrompt } from "../orchestrator/prompt-builder.js";
import { normalizeMemoryFacts } from "../rooms/rooms.service.js";
import {
  classifyAttachmentMime,
  normalizeMimeType,
  sanitizePreviewDataUrl,
  toMultimodalPart,
} from "./attachment.service.js";

describe("Paket C: attachment utilities", () => {
  it("normalizes image and document MIME types with extension fallback", () => {
    assert.equal(normalizeMimeType("image/jpeg; charset=binary", "a.bin"), "image/jpeg");
    assert.equal(normalizeMimeType("application/octet-stream", "notes.md"), "text/markdown");
    assert.equal(normalizeMimeType("", "laporan.pdf"), "application/pdf");
    assert.equal(classifyAttachmentMime("image/webp"), "image");
    assert.equal(classifyAttachmentMime("application/pdf"), "document");
    assert.equal(classifyAttachmentMime("application/x-msdownload"), null);
  });

  it("sanitizes preview data URLs strictly to safe image base64 URLs", () => {
    const valid = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
    assert.equal(sanitizePreviewDataUrl(valid, "image"), valid);
    assert.equal(sanitizePreviewDataUrl(valid, "document"), null);
    assert.equal(sanitizePreviewDataUrl("javascript:alert(1)", "image"), null);
    assert.equal(sanitizePreviewDataUrl("data:image/svg+xml;base64,PHN2Zz4=", "image"), null);
  });

  it("builds multimodal part payload from stored blob", () => {
    const part = toMultimodalPart({
      meta: {
        id: "att_123",
        kind: "document",
        file_name: "proposal.pdf",
        mime_type: "application/pdf",
        size_bytes: 1024,
        preview_data_url: null,
      },
      base64: "JVBERi0xLjQK",
    });
    assert.deepEqual(part, {
      mimeType: "application/pdf",
      base64: "JVBERi0xLjQK",
      fileName: "proposal.pdf",
      kind: "document",
    });
    assert.equal(toMultimodalPart(null), null);
  });
});

describe("Paket C: shared contract schemas & memory normalization", () => {
  it("allows attachment-only WS message.send payloads and rejects empty messages without attachment", () => {
    const withAttachment = WsMessageSendPayloadSchema.safeParse({
      client_msg_id: "c1",
      text: "",
      reply_to_message_id: null,
      attachment_id: "att_abc",
    });
    assert.equal(withAttachment.success, true);

    const emptyBoth = WsMessageSendPayloadSchema.safeParse({
      client_msg_id: "c2",
      text: "   ",
      reply_to_message_id: null,
      attachment_id: null,
    });
    assert.equal(emptyBoth.success, false);
  });

  it("accepts user emoji reactions with add/remove action", () => {
    const parsed = WsMessageReactionPayloadSchema.safeParse({
      wave_id: "user_react_1",
      target_message_id: "00000000-0000-4000-8000-000000000001",
      speaker_id: "user",
      emoji: "🔥",
      action: "remove",
    });
    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.equal(parsed.data.speaker_id, "user");
      assert.equal(parsed.data.action, "remove");
    }
  });

  it("deduplicates and normalizes room memory facts safely", () => {
    const normalized = normalizeMemoryFacts({
      preferences: ["Suka pedas", "  suka pedas ", "", "Kopi hitam"],
      personal_notes: ["Panggil Vin"],
      recent_concerns: "invalid",
      timeline_events: Array.from({ length: 25 }, (_, i) => `Event ${i}`),
    });
    assert.deepEqual(normalized.preferences, ["Suka pedas", "Kopi hitam"]);
    assert.deepEqual(normalized.personal_notes, ["Panggil Vin"]);
    assert.deepEqual(normalized.recent_concerns, []);
    assert.equal(normalized.timeline_events.length, 20);
  });

  it("surfaces user reactions and attachment filenames in prompt-builder history", () => {
    const built = buildScenePrompt({
      userText: "gimana menurut kalian?",
      userDisplayName: "Vincent",
      latestUserMessageId: "00000000-0000-4000-8000-000000000099",
      replyToMessageId: null,
      scoring: {
        topic: "receh_santai",
        candidates: [],
      },
      memorySummary: null,
      recentMessages: [
        {
          id: "00000000-0000-4000-8000-000000000001",
          sender_type: "ai",
          sender_id: "ai_nadia",
          canonical_text: "gila lucu banget sih itu",
          reply_to_message_id: null,
          user_reactions: ["😂", "🔥"],
          attachment_name: "meme.jpg",
          created_at: new Date("2026-12-21T08:00:00Z"),
        },
      ],
      location: {
        is_location_topic: false,
        is_map_confirm: false,
        user_has_location: false,
        places_available: false,
        places: [],
      },
      now: new Date("2026-12-21T08:05:00Z"),
    });
    assert.match(built.userPrompt, /\[Lampiran: meme\.jpg\]/);
    assert.match(built.userPrompt, /\[User reacted: 😂 🔥\]/);
  });
});
