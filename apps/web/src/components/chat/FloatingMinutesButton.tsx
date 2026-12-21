"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Download, FileText, Loader2, X } from "lucide-react";
import type { BoardMinutesResponse } from "@app/shared-contracts";

type FloatingMinutesButtonProps = {
  isGenerating: boolean;
  onGenerateMinutes: () => Promise<BoardMinutesResponse | null>;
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
        text: stripInlineMarkdown(
          line.replace(/^(?:[-*•]|\d+\.)\s+/, ""),
        ),
      });
    } else {
      blocks.push({ type: "paragraph", text: stripInlineMarkdown(line) });
    }
  }
  return blocks;
}

export function FloatingMinutesButton({
  isGenerating,
  onGenerateMinutes,
}: FloatingMinutesButtonProps) {
  const [minutesModal, setMinutesModal] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  const parsedBlocks = useMemo(
    () => (minutesModal ? parseMinutesMarkdown(minutesModal) : []),
    [minutesModal],
  );

  const handleClick = async () => {
    const res = await onGenerateMinutes();
    if (res?.markdown) {
      setMinutesModal(res.markdown);
    }
  };

  const handleCopy = async () => {
    if (!minutesModal) return;
    try {
      await navigator.clipboard.writeText(minutesModal);
      setCopied(true);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleExportMarkdown = () => {
    if (!minutesModal) return;
    const blob = new Blob([minutesModal], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `notulen-rapat-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={isGenerating}
        aria-label="Notulen"
        title="Notulen"
        className="absolute top-2.5 right-1.5 z-20 inline-flex h-9 items-center gap-1.5 rounded-full border border-zinc-200/90 bg-white/88 px-3 text-xs font-semibold text-zinc-700 shadow-sm backdrop-blur-md transition-all hover:bg-white active:scale-95 disabled:opacity-60 sm:right-2 md:right-2.5 dark:border-zinc-700/80 dark:bg-zinc-900/85 dark:text-zinc-200 dark:hover:bg-zinc-800"
      >
        {isGenerating ? (
          <Loader2
            className="h-3.5 w-3.5 animate-spin text-indigo-500"
            aria-hidden="true"
          />
        ) : (
          <FileText
            className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400"
            aria-hidden="true"
          />
        )}
        <span>Notulen</span>
      </button>

      {minutesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Notulen"
        >
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Notulen Rapat
              </h3>
              <button
                type="button"
                onClick={() => setMinutesModal(null)}
                aria-label="Tutup"
                className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="chat-scroll min-h-0 flex-1 space-y-2.5 overflow-y-auto bg-zinc-50 px-5 py-4 text-sm leading-relaxed text-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-200">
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
                  <p key={idx} className="text-[13.5px] text-zinc-700 dark:text-zinc-300">
                    {block.text}
                  </p>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-200 px-4 py-3 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                {copied ? (
                  <>
                    <Check
                      className="h-3.5 w-3.5 text-emerald-500"
                      aria-hidden="true"
                    />
                    <span>Disalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Salin</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleExportMarkdown}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-400"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ekspor .md</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
