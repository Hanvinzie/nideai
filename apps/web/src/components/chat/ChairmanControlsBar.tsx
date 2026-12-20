"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Check, Copy, Download, FileText, Loader2, Square, X } from "lucide-react";
import type { BoardMinutesResponse } from "@app/shared-contracts";

type ChairmanControlsBarProps = {
  agenda: string;
  isProcessing: boolean;
  currentRebuttalRound: number;
  maxRebuttalRounds: number;
  isGeneratingMinutes: boolean;
  onSaveAgenda: (agenda: string) => Promise<void>;
  onStop: () => Promise<void>;
  onGenerateMinutes: () => Promise<BoardMinutesResponse | null>;
};

export function ChairmanControlsBar({
  agenda,
  isProcessing,
  currentRebuttalRound,
  maxRebuttalRounds,
  isGeneratingMinutes,
  onSaveAgenda,
  onStop,
  onGenerateMinutes,
}: ChairmanControlsBarProps) {
  const [draftAgenda, setDraftAgenda] = useState(agenda);
  const [savedNotice, setSavedNotice] = useState(false);
  const [minutesModal, setMinutesModal] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setDraftAgenda(agenda);
  }, [agenda]);

  useEffect(() => {
    if (!savedNotice) return;
    const t = setTimeout(() => setSavedNotice(false), 1800);
    return () => clearTimeout(t);
  }, [savedNotice]);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);

  const handleAgendaSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await onSaveAgenda(draftAgenda);
    setSavedNotice(true);
  };

  const handleMinutesClick = async () => {
    const res = await onGenerateMinutes();
    if (res?.markdown) {
      setMinutesModal(res.markdown);
      try {
        await navigator.clipboard.writeText(res.markdown);
        setCopied(true);
      } catch {
        // Clipboard permission might be denied; modal still lets user copy/download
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
    const blob = new Blob([minutesModal], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `notulen-board-meeting-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="flex w-full min-w-0 shrink-0 flex-wrap items-center gap-2 border-b border-zinc-200 bg-zinc-50 px-3 py-2 sm:flex-nowrap sm:px-4 lg:px-6 xl:px-10 dark:border-zinc-800 dark:bg-zinc-900/75">
        <form
          onSubmit={handleAgendaSubmit}
          className="flex min-w-0 flex-1 items-center gap-1.5"
        >
          <input
            type="text"
            value={draftAgenda}
            onChange={(e) => setDraftAgenda(e.target.value)}
            onBlur={() => {
              if (draftAgenda.trim() !== agenda.trim()) {
                void onSaveAgenda(draftAgenda).then(() => setSavedNotice(true));
              }
            }}
            placeholder="Agenda rapat (mis. Beli laptop baru budget 15 juta)"
            aria-label="Agenda Rapat"
            maxLength={500}
            className="h-8 min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500"
          />
          <button
            type="submit"
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 text-[11px] font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {savedNotice ? (
              <>
                <Check className="h-3 w-3 text-emerald-500" aria-hidden="true" />
                <span>Tersimpan</span>
              </>
            ) : (
              <span>Set</span>
            )}
          </button>
        </form>

        <div className="flex shrink-0 items-center gap-1.5">
          {isProcessing && (
            <span className="hidden rounded-full bg-indigo-500/12 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-700 sm:inline-flex dark:bg-indigo-500/20 dark:text-indigo-300">
              Putaran {Math.min(currentRebuttalRound + 1, maxRebuttalRounds)}/
              {maxRebuttalRounds}
            </span>
          )}

          <button
            type="button"
            onClick={() => void onStop()}
            disabled={!isProcessing}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-red-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-500 dark:bg-red-600 dark:hover:bg-red-500 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500"
            title="Hentikan antrean AI seketika (Hak Veto Chairman)"
          >
            <Square className="h-3 w-3 fill-current" aria-hidden="true" />
            <span>Veto / Stop</span>
          </button>

          <button
            type="button"
            onClick={() => void handleMinutesClick()}
            disabled={isGeneratingMinutes}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-60 dark:bg-indigo-500 dark:hover:bg-indigo-400"
            title="Minta Samantha (Sekretaris) menyusun notulensi Markdown"
          >
            {isGeneratingMinutes ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <FileText className="h-3 w-3" aria-hidden="true" />
            )}
            <span>Notulen</span>
          </button>
        </div>
      </div>

      {/* Markdown Minutes Export Modal */}
      {minutesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Notulensi Board Meeting"
        >
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Notulensi Board Meeting (Samantha)
                </h3>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Format Markdown siap salin atau unduh
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMinutesModal(null)}
                aria-label="Tutup notulen"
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
                    <span>Disalin!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Salin Markdown</span>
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
