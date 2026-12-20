"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Download, FileText, Loader2, X } from "lucide-react";
import type { BoardMinutesResponse } from "@app/shared-contracts";

type FloatingMinutesButtonProps = {
  isGenerating: boolean;
  onGenerateMinutes: () => Promise<BoardMinutesResponse | null>;
};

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

  const handleClick = async () => {
    const res = await onGenerateMinutes();
    if (res?.markdown) {
      setMinutesModal(res.markdown);
      try {
        await navigator.clipboard.writeText(res.markdown);
        setCopied(true);
      } catch {
        // User can copy manually from modal
      }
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

  const handleDownload = () => {
    if (!minutesModal) return;
    const blob = new Blob([minutesModal], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `notulen-${new Date().toISOString().slice(0, 10)}.md`;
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
          <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" aria-hidden="true" />
        ) : (
          <FileText className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" aria-hidden="true" />
        )}
        <span>Notulen</span>
      </button>

      {minutesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Notulen"
        >
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Notulen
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

            <pre className="chat-scroll min-h-0 flex-1 overflow-auto bg-zinc-50 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
              {minutesModal}
            </pre>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-200 px-4 py-3 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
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
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-400"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Unduh .md</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
