import { randomUUID } from "node:crypto";
import type {
  MessageAttachment,
  MessageAttachmentKind,
} from "@app/shared-contracts";
import { AppError } from "../../app.js";
import { redis } from "../../lib/redis.js";

export const ATTACHMENT_TTL_SEC = 24 * 60 * 60; // 24 hours
export const MAX_IMAGE_SIZE_BYTES = 3 * 1024 * 1024; // 3 MB
export const MAX_DOC_SIZE_BYTES = 4 * 1024 * 1024; // 4 MB
export const MAX_PREVIEW_DATA_URL_LENGTH = 180_000;

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const ALLOWED_DOC_MIME_TYPES = new Set([
  "application/pdf",
  "text/plain",
  "text/csv",
  "text/markdown",
]);

export type StoredAttachmentBlob = {
  meta: MessageAttachment;
  base64: string;
};

export type MultimodalPartInput = {
  mimeType: string;
  base64: string;
  fileName: string;
  kind: MessageAttachmentKind;
};

function attachmentRedisKey(roomId: string, attachmentId: string): string {
  return `attachment:blob:${roomId}:${attachmentId}`;
}

export function normalizeMimeType(
  rawMime: string,
  fileName: string,
): string {
  const cleaned = rawMime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (
    ALLOWED_IMAGE_MIME_TYPES.has(cleaned) ||
    ALLOWED_DOC_MIME_TYPES.has(cleaned)
  ) {
    return cleaned;
  }

  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith(".md") || lowerName.endsWith(".markdown")) {
    return "text/markdown";
  }
  if (lowerName.endsWith(".txt")) {
    return "text/plain";
  }
  if (lowerName.endsWith(".csv")) {
    return "text/csv";
  }
  if (lowerName.endsWith(".pdf")) {
    return "application/pdf";
  }
  if (lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")) {
    return "image/jpeg";
  }
  if (lowerName.endsWith(".png")) {
    return "image/png";
  }
  if (lowerName.endsWith(".webp")) {
    return "image/webp";
  }
  if (lowerName.endsWith(".gif")) {
    return "image/gif";
  }
  return cleaned;
}

export function classifyAttachmentMime(
  mimeType: string,
): MessageAttachmentKind | null {
  if (ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
    return "image";
  }
  if (ALLOWED_DOC_MIME_TYPES.has(mimeType)) {
    return "document";
  }
  return null;
}

export function sanitizePreviewDataUrl(
  candidate: unknown,
  kind: MessageAttachmentKind,
): string | null {
  if (kind !== "image" || typeof candidate !== "string") {
    return null;
  }
  const trimmed = candidate.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_PREVIEW_DATA_URL_LENGTH ||
    !/^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

export async function storeUploadedAttachment(params: {
  roomId: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  previewDataUrl?: string | null;
}): Promise<MessageAttachment> {
  const safeName =
    params.fileName.replace(/[\r\n]/g, "").trim().slice(0, 180) || "lampiran";
  const normalizedMime = normalizeMimeType(params.mimeType, safeName);
  const kind = classifyAttachmentMime(normalizedMime);

  if (!kind) {
    throw new AppError(
      400,
      "BAD_REQUEST",
      "Format file tidak didukung. Gunakan gambar (JPG, PNG, WebP, GIF) atau dokumen (PDF, TXT, CSV, MD).",
    );
  }

  const maxSize = kind === "image" ? MAX_IMAGE_SIZE_BYTES : MAX_DOC_SIZE_BYTES;
  if (params.buffer.byteLength === 0) {
    throw new AppError(400, "BAD_REQUEST", "File lampiran kosong.");
  }
  if (params.buffer.byteLength > maxSize) {
    const limitMb = Math.round(maxSize / (1024 * 1024));
    throw new AppError(
      400,
      "BAD_REQUEST",
      `Ukuran file terlalu besar (maks ${limitMb} MB untuk ${kind === "image" ? "gambar" : "dokumen"}).`,
    );
  }

  const id = `att_${randomUUID()}`;
  const base64 = params.buffer.toString("base64");

  let previewUrl = sanitizePreviewDataUrl(params.previewDataUrl, kind);
  if (!previewUrl && kind === "image") {
    const rawCandidate = `data:${normalizedMime};base64,${base64}`;
    if (rawCandidate.length <= MAX_PREVIEW_DATA_URL_LENGTH) {
      previewUrl = rawCandidate;
    }
  }

  const meta: MessageAttachment = {
    id,
    kind,
    file_name: safeName,
    mime_type: normalizedMime,
    size_bytes: params.buffer.byteLength,
    preview_data_url: previewUrl,
  };

  const blob: StoredAttachmentBlob = { meta, base64 };

  if (redis.status === "wait") {
    await redis.connect();
  }
  await redis.set(
    attachmentRedisKey(params.roomId, id),
    JSON.stringify(blob),
    "EX",
    ATTACHMENT_TTL_SEC,
  );

  return meta;
}

export async function getStoredAttachment(
  roomId: string,
  attachmentId: string,
): Promise<StoredAttachmentBlob | null> {
  if (!attachmentId.trim()) {
    return null;
  }
  try {
    if (redis.status === "wait") {
      await redis.connect();
    }
    const raw = await redis.get(attachmentRedisKey(roomId, attachmentId));
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as StoredAttachmentBlob;
    if (!parsed?.meta?.id || typeof parsed.base64 !== "string") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function toMultimodalPart(
  blob: StoredAttachmentBlob | null,
): MultimodalPartInput | null {
  if (!blob) {
    return null;
  }
  return {
    mimeType: blob.meta.mime_type,
    base64: blob.base64,
    fileName: blob.meta.file_name,
    kind: blob.meta.kind,
  };
}
