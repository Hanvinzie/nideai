"use client";

import { useState, type FormEvent } from "react";
import {
  ChevronDown,
  ChevronUp,
  FileText,
  ListChecks,
  Loader2,
  OctagonX,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scale,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type { BoardMeetingPhase, BoardTimerAction } from "@app/shared-contracts";

type BoardControlBarProps = {
  agenda: string;
  agendas: readonly string[];
  phase: BoardMeetingPhase;
  timerRunning: boolean;
  isProcessing: boolean;
  isVoting: boolean;
  isGeneratingMinutes: boolean;
  minutesCount: number;
  onUpdateAgendas: (agendas: string[]) => Promise<void>;
  onControlTimer: (action: BoardTimerAction) => Promise<void>;
  onStopBoard: () => Promise<void>;
  onRequestVote: (topic?: string) => Promise<void>;
  onOpenMinutes: () => void;
};

const PHASE_BADGE: Record<
  BoardMeetingPhase,
  { label: string; dotClass: string }
> = {
  planning: { label: "Persiapan", dotClass: "bg-indigo-500" },
  in_progress: { label: "Berlangsung", dotClass: "bg-emerald-500 animate-pulse" },
  paused: { label: "Dijeda", dotClass: "bg-amber-500" },
  ended: { label: "Selesai", dotClass: "bg-zinc-400" },
};

export function BoardControlBar({
  agenda,
  agendas,
  phase,
  timerRunning,
  isProcessing,
  isVoting,
  isGeneratingMinutes,
  minutesCount,
  onUpdateAgendas,
  onControlTimer,
  onStopBoard,
  onRequestVote,
  onOpenMinutes,
}: BoardControlBarProps) {
  const [agendaOpen, setAgendaOpen] = useState(false);
  const [newAgendaItem, setNewAgendaItem] = useState("");
  const [votePromptOpen, setVotePromptOpen] = useState(false);
  const [voteTopicDraft, setVoteTopicDraft] = useState("");

  const effectiveAgendas =
    agendas.length > 0 ? agendas : agenda.trim() ? [agenda.trim()] : [];
  const phaseInfo = PHASE_BADGE[phase] ?? PHASE_BADGE.planning;

  const handleAddAgenda = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = newAgendaItem.trim();
    if (!cleaned || effectiveAgendas.length >= 8) return;
    setNewAgendaItem("");
    await onUpdateAgendas([...effectiveAgendas, cleaned]);
  };

  const handleRemoveAgenda = async (index: number) => {
    const next = effectiveAgendas.filter((_, idx) => idx !== index);
    await onUpdateAgendas(next);
  };

  const handleOpenVotePrompt = () => {
    setVoteTopicDraft(effectiveAgendas[0] ?? agenda.trim() ?? "");
    setVotePromptOpen((prev) => !prev);
  };

  const handleSubmitVote = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setVotePromptOpen(false);
    await onRequestVote(voteTopicDraft.trim() || undefined);
  };

  return (
    <div className="z-10 shrink-0 border-b border-zinc-200/90 bg-white/90 backdrop-blur-md dark:border-zinc-800/90 dark:bg-zinc-900/85">
      {/* Compact single-row Chairman Control Strip */}
      <div className="flex min-w-0 items-center justify-between gap-2 overflow-x-auto px-2.5 py-1.5 sm:px-3 md:px-3.5">
        {/* Left: Phase + Agenda toggle + Timer controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAgendaOpen((prev) => !prev)}
            aria-expanded={agendaOpen}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 text-[11.5px] font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${phaseInfo.dotClass}`}
            />
            <ListChecks className="h-3.5 w-3.5 text-indigo-500" aria-hidden="true" />
            <span>
              Agenda
              {effectiveAgendas.length > 0 ? ` (${effectiveAgendas.length})` : ""}
            </span>
            {agendaOpen ? (
              <ChevronUp className="h-3 w-3 opacity-60" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3 w-3 opacity-60" aria-hidden="true" />
            )}
          </button>

          {/* Direct meeting lifecycle / timer controls */}
          {phase === "planning" || phase === "ended" ? (
            <button
              type="button"
              onClick={() => void onControlTimer("start")}
              title="Mulai rapat & jalankan timer"
              className="inline-flex h-7 items-center gap-1 rounded-full bg-emerald-600/12 px-2.5 text-[11.5px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
            >
              <Play className="h-3 w-3 fill-current" aria-hidden="true" />
              <span>Mulai</span>
            </button>
          ) : (
            <div className="inline-flex h-7 items-center overflow-hidden rounded-full border border-zinc-200 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800/80">
              <button
                type="button"
                onClick={() =>
                  void onControlTimer(timerRunning ? "pause" : "resume")
                }
                title={timerRunning ? "Jeda timer rapat" : "Lanjutkan timer rapat"}
                aria-label={timerRunning ? "Jeda timer" : "Lanjutkan timer"}
                className="flex h-full items-center gap-1 px-2 text-[11px] font-medium text-zinc-700 transition-colors hover:bg-zinc-200/70 dark:text-zinc-200 dark:hover:bg-zinc-700"
              >
                {timerRunning ? (
                  <Pause className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Play className="h-3 w-3 fill-current text-emerald-500" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">
                  {timerRunning ? "Jeda" : "Lanjut"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void onControlTimer("reset")}
                title="Reset timer ke 00:00"
                aria-label="Reset timer"
                className="flex h-full items-center border-l border-zinc-200 px-2 text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-zinc-800 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-700 dark:hover:text-zinc-100"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => void onControlTimer("end")}
                title="Akhiri rapat"
                aria-label="Akhiri rapat"
                className="flex h-full items-center border-l border-zinc-200 px-2 text-zinc-500 transition-colors hover:bg-rose-500/15 hover:text-rose-600 dark:border-zinc-700 dark:text-zinc-400 dark:hover:text-rose-400"
              >
                <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* Right: Veto/Stop + Voting Direksi + Notulen */}
        <div className="flex shrink-0 items-center gap-1.5">
          {isProcessing && (
            <button
              type="button"
              onClick={() => void onStopBoard()}
              title="Hak Veto Chairman — Hentikan diskusi AI seketika"
              className="inline-flex h-7 items-center gap-1 rounded-full bg-rose-600 px-2.5 text-[11.5px] font-semibold text-white shadow-xs transition-colors hover:bg-rose-500 active:scale-95"
            >
              <OctagonX className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Veto</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenVotePrompt}
            disabled={isVoting}
            title="Minta seluruh Direksi melakukan voting terstruktur"
            className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-semibold transition-colors disabled:opacity-60 ${
              votePromptOpen
                ? "border-indigo-500/50 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300"
                : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            }`}
          >
            {isVoting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
            ) : (
              <Scale className="h-3.5 w-3.5 text-indigo-500" aria-hidden="true" />
            )}
            <span>{isVoting ? "Voting..." : "Voting"}</span>
          </button>

          <button
            type="button"
            onClick={onOpenMinutes}
            disabled={isGeneratingMinutes}
            title="Buka notulen dan arsip rapat"
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-2.5 text-[11.5px] font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            {isGeneratingMinutes ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
            ) : (
              <FileText
                className="h-3.5 w-3.5 text-indigo-500"
                aria-hidden="true"
              />
            )}
            <span>Notulen</span>
            {minutesCount > 0 && (
              <span className="rounded-full bg-indigo-500/15 px-1.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                {minutesCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Quick Voting Topic Popover Strip */}
      {votePromptOpen && (
        <form
          onSubmit={(e) => void handleSubmitVote(e)}
          className="flex flex-wrap items-center gap-2 border-t border-indigo-200/70 bg-indigo-50/70 px-3 py-2 dark:border-indigo-500/20 dark:bg-indigo-950/30"
        >
          <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
            Topik Voting:
          </span>
          <input
            type="text"
            maxLength={300}
            value={voteTopicDraft}
            onChange={(e) => setVoteTopicDraft(e.target.value)}
            placeholder="Kosongkan untuk pakai topik rapat saat ini..."
            className="min-w-[180px] flex-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-indigo-500/30 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <div className="flex items-center gap-1.5">
            <button
              type="submit"
              disabled={isVoting}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
            >
              <Scale className="h-3 w-3" />
              <span>Mulai Voting</span>
            </button>
            <button
              type="button"
              onClick={() => setVotePromptOpen(false)}
              aria-label="Batal"
              className="flex h-6 w-6 items-center justify-center rounded-full text-zinc-500 hover:bg-black/5 dark:text-zinc-400 dark:hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </form>
      )}

      {/* Expandable Agenda Checklist Drawer */}
      {agendaOpen && (
        <div className="border-t border-zinc-200/80 bg-zinc-50/90 px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase dark:text-zinc-400">
              Daftar Agenda · Status: {phaseInfo.label}
            </span>
            <span className="text-[11px] text-zinc-400">
              {effectiveAgendas.length}/8 poin
            </span>
          </div>

          {effectiveAgendas.length > 0 ? (
            <ol className="mb-2.5 space-y-1">
              {effectiveAgendas.map((item, idx) => (
                <li
                  key={`${idx}-${item}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200/80 bg-white px-2.5 py-1.5 text-xs text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
                >
                  <span className="min-w-0 flex-1 break-words">
                    <span className="mr-1.5 font-semibold text-indigo-600 dark:text-indigo-400">
                      {idx + 1}.
                    </span>
                    {item}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleRemoveAgenda(idx)}
                    aria-label={`Hapus agenda ${idx + 1}`}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mb-2.5 text-xs text-zinc-500 dark:text-zinc-400">
              Belum ada agenda. Tambahkan poin di bawah atau langsung ketik topik
              di chat agar Jonathan menyusunnya.
            </p>
          )}

          {effectiveAgendas.length < 8 && (
            <form
              onSubmit={(e) => void handleAddAgenda(e)}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                maxLength={200}
                value={newAgendaItem}
                onChange={(e) => setNewAgendaItem(e.target.value)}
                placeholder="Tambah poin agenda baru..."
                className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              />
              <button
                type="submit"
                disabled={!newAgendaItem.trim()}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-45"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah</span>
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
