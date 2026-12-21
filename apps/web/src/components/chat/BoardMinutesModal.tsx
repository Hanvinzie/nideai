"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Clock,
  Copy,
  Download,
  FileText,
  History,
  Loader2,
  Printer,
  Sparkles,
  X,
} from "lucide-react";
import type {
  BoardMinutesArchiveItem,
  BoardMinutesResponse,
} from "@app/shared-contracts";

type BoardMinutesModalProps = {
  open: boolean;
  roomName: string;
  archive: readonly BoardMinutesArchiveItem[];
  isGenerating: boolean;
  isLoadingArchive: boolean;
  onClose: () => void;
  onGenerateMinutes: () => Promise<BoardMinutesResponse | null>;
  onLoadArchive: () => Promise<BoardMinutesArchiveItem[]>;
};

type MinutesBlock =
  | { type: "title"; text: string }
  | { type: "heading"; text: string }
  | { type: "bullet"; text: string }
  | { type: "paragraph"; text: string };

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .trim();
}

function parseMinutesMarkdown(markdown: string): MinutesBlock[] {
  const blocks: MinutesBlock[] = [];
  for (const rawLine of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith("# ")) {
      blocks.push({ type: "title", text: stripInlineMarkdown(line.slice(2)) });
    } else if (/^#{2,6}\s+/.test(line)) {
      blocks.push({
        type: "heading",
        text: stripInlineMarkdown(line.replace(/^#{2,6}\s+/, "")),
      });
    } else if (/^[-*•]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      blocks.push({
        type: "bullet",
        text: stripInlineMarkdown(line.replace(/^(?:[-*•]|\d+\.)\s+/, "")),
      });
    } else {
      blocks.push({ type: "paragraph", text: stripInlineMarkdown(line) });
    }
  }
  return blocks;
}

function toPlainShareText(markdown: string): string {
  const blocks = parseMinutesMarkdown(markdown);
  return blocks
    .map((b) => {
      if (b.type === "title") return `*${b.text.toUpperCase()}*`;
      if (b.type === "heading") return `\n*${b.text}*`;
      if (b.type === "bullet") return `• ${b.text}`;
      return b.text;
    })
    .join("\n")
    .trim();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatArchiveDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function BoardMinutesModal({
  open,
  roomName,
  archive,
  isGenerating,
  isLoadingArchive,
  onClose,
  onGenerateMinutes,
  onLoadArchive,
}: BoardMinutesModalProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"viewer" | "archive">("viewer");
  const [copiedMode, setCopiedMode] = useState<"md" | "plain" | null>(null);

  useEffect(() => {
    if (!open) return;
    void onLoadArchive();
  }, [open, onLoadArchive]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!copiedMode) return;
    const timer = setTimeout(() => setCopiedMode(null), 1800);
    return () => clearTimeout(timer);
  }, [copiedMode]);

  const activeItem = useMemo(() => {
    if (archive.length === 0) return null;
    if (selectedId) {
      return archive.find((item) => item.message_id === selectedId) ?? archive[0]!;
    }
    return archive[0]!;
  }, [archive, selectedId]);

  const parsedBlocks = useMemo(
    () => (activeItem ? parseMinutesMarkdown(activeItem.markdown) : []),
    [activeItem],
  );

  if (!open) {
    return null;
  }

  const handleGenerate = async () => {
    const res = await onGenerateMinutes();
    if (res?.message_id) {
      setSelectedId(res.message_id);
      setActiveTab("viewer");
    }
  };

  const handleCopy = async (mode: "md" | "plain") => {
    if (!activeItem) return;
    const payload =
      mode === "md"
        ? activeItem.markdown
        : toPlainShareText(activeItem.markdown);
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedMode(mode);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleExportMarkdown = () => {
    if (!activeItem) return;
    const slug = roomName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const datePart = activeItem.created_at.slice(0, 10);
    const blob = new Blob([activeItem.markdown], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `notulen-${slug || "rapat"}-${datePart}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handlePrintPdf = () => {
    if (!activeItem) return;
    const printWin = window.open("", "_blank", "width=840,height=920");
    if (!printWin) return;

    const htmlBody = parsedBlocks
      .map((block) => {
        if (block.type === "title") {
          return `<h1>${escapeHtml(block.text)}</h1>`;
        }
        if (block.type === "heading") {
          return `<h2>${escapeHtml(block.text)}</h2>`;
        }
        if (block.type === "bullet") {
          return `<li>${escapeHtml(block.text)}</li>`;
        }
        return `<p>${escapeHtml(block.text)}</p>`;
      })
      .join("\n")
      // Wrap consecutive <li> tags into <ul>
      .replace(/(<li>[\s\S]*?<\/li>(?:\n<li>[\s\S]*?<\/li>)*)/g, "<ul>$1</ul>");

    const docHtml = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Notulen — ${escapeHtml(roomName)}</title>
  <style>
    @page { margin: 20mm; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #18181b;
      line-height: 1.55;
      max-width: 720px;
      margin: 0 auto;
      padding: 16px 0;
    }
    .meta {
      border-bottom: 2px solid #4f46e5;
      padding-bottom: 12px;
      margin-bottom: 20px;
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 12px;
    }
    .brand { font-weight: 700; color: #4f46e5; font-size: 13px; letter-spacing: 0.04em; text-transform: uppercase; }
    .date { color: #71717a; font-size: 12px; }
    h1 { font-size: 22px; margin: 0 0 12px; color: #09090b; }
    h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; color: #4f46e5; margin: 18px 0 8px; }
    ul { margin: 4px 0 12px; padding-left: 20px; }
    li { margin: 4px 0; font-size: 13.5px; }
    p { margin: 6px 0; font-size: 13.5px; }
  </style>
</head>
<body>
  <div class="meta">
    <div class="brand">Nideai · ${escapeHtml(roomName)}</div>
    <div class="date">${escapeHtml(formatArchiveDate(activeItem.created_at))}</div>
  </div>
  ${htmlBody}
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;

    printWin.document.open();
    printWin.document.write(docHtml);
    printWin.document.close();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Notulen dan Arsip Rapat"
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-zinc-200 bg-white shadow-2xl sm:rounded-2xl dark:border-zinc-800 dark:bg-zinc-900">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/12 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-400">
              <FileText className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Notulen Rapat
              </h3>
              <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                {roomName} · {archive.length} tersimpan
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={isGenerating}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-60 dark:bg-indigo-500 dark:hover:bg-indigo-400"
            >
              {isGenerating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isGenerating ? "Menyusun..." : "Buat Baru"}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup"
              className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Tab switcher */}
        <div className="flex items-center gap-1 border-b border-zinc-200 bg-zinc-50/80 px-4 py-1.5 dark:border-zinc-800 dark:bg-zinc-950/40">
          <button
            type="button"
            onClick={() => setActiveTab("viewer")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
              activeTab === "viewer"
                ? "bg-white text-indigo-700 shadow-xs dark:bg-zinc-800 dark:text-indigo-300"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            }`}
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Dokumen</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("archive")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
              activeTab === "archive"
                ? "bg-white text-indigo-700 shadow-xs dark:bg-zinc-800 dark:text-indigo-300"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            }`}
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Arsip ({archive.length})</span>
          </button>
        </div>

        {/* Content body */}
        <div className="chat-scroll min-h-[260px] flex-1 overflow-y-auto bg-zinc-50 px-5 py-4 text-sm leading-relaxed text-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-200">
          {activeTab === "archive" ? (
            isLoadingArchive && archive.length === 0 ? (
              <div className="flex h-48 items-center justify-center gap-2 text-xs text-zinc-500">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
                <span>Memuat arsip notulen...</span>
              </div>
            ) : archive.length === 0 ? (
              <div className="flex h-48 flex-col items-center justify-center gap-2 text-center text-zinc-500 dark:text-zinc-400">
                <History className="h-6 w-6 opacity-50" aria-hidden="true" />
                <p className="text-xs font-medium">
                  Belum ada arsip notulen untuk rapat ini.
                </p>
                <p className="max-w-xs text-[11.5px] text-zinc-400">
                  Klik &ldquo;Buat Baru&rdquo; agar Samantha merangkum jalannya rapat.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {archive.map((item, index) => {
                  const isSelected = activeItem?.message_id === item.message_id;
                  return (
                    <li key={item.message_id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(item.message_id);
                          setActiveTab("viewer");
                        }}
                        className={`flex w-full items-start justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors ${
                          isSelected
                            ? "border-indigo-500/40 bg-indigo-500/8 dark:border-indigo-400/35 dark:bg-indigo-500/12"
                            : "border-zinc-200 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800/70"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              Notulen #{archive.length - index}
                            </span>
                            {index === 0 && (
                              <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                Terbaru
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-[11.5px] text-zinc-500 dark:text-zinc-400">
                            {item.agenda || "Ringkasan diskusi rapat"}
                          </p>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-zinc-400">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {formatArchiveDate(item.created_at)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )
          ) : isLoadingArchive && !activeItem ? (
            <div className="flex h-48 items-center justify-center gap-2 text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
              <span>Memuat notulen...</span>
            </div>
          ) : !activeItem ? (
            <div className="flex h-52 flex-col items-center justify-center gap-2.5 text-center">
              <FileText
                className="h-7 w-7 text-indigo-500/60"
                aria-hidden="true"
              />
              <div>
                <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-100">
                  Belum ada notulen tersimpan
                </p>
                <p className="mt-1 max-w-xs text-xs text-zinc-500 dark:text-zinc-400">
                  Minta Samantha (Sekretaris) menyusun ringkasan agenda, opsi,
                  keputusan, dan tindak lanjut rapat ini.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={isGenerating}
                className="mt-1 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-60"
              >
                {isGenerating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>Susun Notulen Sekarang</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="mb-3 flex items-center justify-between gap-2 border-b border-zinc-200/80 pb-2 text-[11px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <span>Disusun oleh Samantha · Sekretaris</span>
                <span>{formatArchiveDate(activeItem.created_at)}</span>
              </div>
              {parsedBlocks.map((block, idx) => {
                if (block.type === "title") {
                  return (
                    <h4
                      key={idx}
                      className="text-base font-bold tracking-tight text-zinc-900 dark:text-zinc-50"
                    >
                      {block.text}
                    </h4>
                  );
                }
                if (block.type === "heading") {
                  return (
                    <h5
                      key={idx}
                      className="pt-2 text-xs font-semibold tracking-wide text-indigo-600 uppercase dark:text-indigo-400"
                    >
                      {block.text}
                    </h5>
                  );
                }
                if (block.type === "bullet") {
                  return (
                    <div
                      key={idx}
                      className="flex items-start gap-2.5 pl-1 text-[13.5px]"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"
                      />
                      <span className="min-w-0 flex-1">{block.text}</span>
                    </div>
                  );
                }
                return (
                  <p
                    key={idx}
                    className="text-[13.5px] text-zinc-700 dark:text-zinc-300"
                  >
                    {block.text}
                  </p>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer export toolbar */}
        {activeItem && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-zinc-800">
            <button
              type="button"
              onClick={() => void handleCopy("plain")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {copiedMode === "plain" ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Disalin</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin Teks</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleCopy("md")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {copiedMode === "md" ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Disalin</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin .md</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleExportMarkdown}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Ekspor .md</span>
            </button>

            <button
              type="button"
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-400"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Cetak / PDF</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
