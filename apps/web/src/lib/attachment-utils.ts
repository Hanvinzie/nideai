export const ACCEPTED_ATTACHMENT_TYPES =
  "image/jpeg,image/png,image/webp,image/gif,application/pdf,.pdf,.txt,.csv,.md,.markdown";

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
export const MAX_DOC_BYTES = 4 * 1024 * 1024;

export type PreparedAttachment = {
  file: File;
  previewDataUrl: string | null;
  kind: "image" | "document";
  error?: string;
};

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Gagal membaca gambar."));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

async function drawResizedImage(
  img: HTMLImageElement,
  maxEdge: number,
): Promise<HTMLCanvasElement> {
  const ratio = Math.min(1, maxEdge / Math.max(img.width, img.height, 1));
  const targetW = Math.max(1, Math.round(img.width * ratio));
  const targetH = Math.max(1, Math.round(img.height * ratio));
  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.drawImage(img, 0, 0, targetW, targetH);
  }
  return canvas;
}

export async function prepareAttachmentFile(
  rawFile: File,
): Promise<PreparedAttachment> {
  const lowerName = rawFile.name.toLowerCase();
  const isImage =
    rawFile.type.startsWith("image/") ||
    /\.(jpe?g|png|webp|gif)$/.test(lowerName);

  if (!isImage) {
    const isDoc =
      rawFile.type === "application/pdf" ||
      rawFile.type === "text/plain" ||
      rawFile.type === "text/csv" ||
      rawFile.type === "text/markdown" ||
      /\.(pdf|txt|csv|md|markdown)$/.test(lowerName);

    if (!isDoc) {
      return {
        file: rawFile,
        previewDataUrl: null,
        kind: "document",
        error:
          "Format file tidak didukung. Pilih JPG, PNG, WebP, GIF, PDF, TXT, CSV, atau MD.",
      };
    }

    if (rawFile.size > MAX_DOC_BYTES) {
      return {
        file: rawFile,
        previewDataUrl: null,
        kind: "document",
        error: "Ukuran dokumen maksimal 4 MB.",
      };
    }

    return {
      file: rawFile,
      previewDataUrl: null,
      kind: "document",
    };
  }

  // Keep GIFs untouched so animation stays valid, only check size
  if (rawFile.type === "image/gif" || lowerName.endsWith(".gif")) {
    if (rawFile.size > MAX_IMAGE_BYTES) {
      return {
        file: rawFile,
        previewDataUrl: null,
        kind: "image",
        error: "Ukuran gambar GIF maksimal 3 MB.",
      };
    }
    return {
      file: rawFile,
      previewDataUrl: null,
      kind: "image",
    };
  }

  try {
    const img = await loadImageElement(rawFile);

    // Resize main upload if needed (max 1600px edge)
    let uploadFile = rawFile;
    if (
      Math.max(img.width, img.height) > 1600 ||
      rawFile.size > MAX_IMAGE_BYTES
    ) {
      const mainCanvas = await drawResizedImage(img, 1600);
      const blob = await canvasToBlob(mainCanvas, "image/jpeg", 0.82);
      if (blob) {
        const baseName = rawFile.name.replace(/\.[^.]+$/, "") || "gambar";
        uploadFile = new File([blob], `${baseName}.jpg`, {
          type: "image/jpeg",
        });
      }
    }

    if (uploadFile.size > MAX_IMAGE_BYTES) {
      return {
        file: uploadFile,
        previewDataUrl: null,
        kind: "image",
        error: "Ukuran gambar masih terlalu besar (maks 3 MB).",
      };
    }

    // Generate compact thumbnail for persistent PostgreSQL history display (~20-40KB)
    const thumbCanvas = await drawResizedImage(img, 480);
    let previewDataUrl: string | null = thumbCanvas.toDataURL(
      "image/jpeg",
      0.7,
    );
    if (previewDataUrl.length > 170_000) {
      const tinyCanvas = await drawResizedImage(img, 320);
      previewDataUrl = tinyCanvas.toDataURL("image/jpeg", 0.58);
      if (previewDataUrl.length > 170_000) {
        previewDataUrl = null;
      }
    }

    return {
      file: uploadFile,
      previewDataUrl,
      kind: "image",
    };
  } catch {
    if (rawFile.size > MAX_IMAGE_BYTES) {
      return {
        file: rawFile,
        previewDataUrl: null,
        kind: "image",
        error: "Gagal memproses gambar atau ukuran melebihi 3 MB.",
      };
    }
    return {
      file: rawFile,
      previewDataUrl: null,
      kind: "image",
    };
  }
}
