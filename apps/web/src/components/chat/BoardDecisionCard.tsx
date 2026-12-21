"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Scale,
  XCircle,
} from "lucide-react";
import type { BoardVoteCard, BoardVoteStance } from "@app/shared-contracts";
import type { PersonaVisual } from "./persona-meta";

type BoardDecisionCardProps = {
  voteCard: BoardVoteCard;
  personaMap: ReadonlyMap<string, PersonaVisual>;
};

const STANCE_META: Record<
  BoardVoteStance,
  {
    label: string;
    badgeClass: string;
    icon: typeof CheckCircle2;
  }
> = {
  approve: {
    label: "Setuju",
    badgeClass:
      "bg-emerald-500/15 text-emerald-700 border-emerald-500/25 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/30",
    icon: CheckCircle2,
  },
  conditional: {
    label: "Bersyarat",
    badgeClass:
      "bg-amber-500/15 text-amber-800 border-amber-500/25 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/30",
    icon: HelpCircle,
  },
  reject: {
    label: "Tidak Setuju",
    badgeClass:
      "bg-rose-500/15 text-rose-700 border-rose-500/25 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/30",
    icon: XCircle,
  },
};

export function BoardDecisionCard({
  voteCard,
  personaMap,
}: BoardDecisionCardProps) {
  const [expanded, setExpanded] = useState(true);
  const total = Math.max(
    1,
    voteCard.counts.approve +
      voteCard.counts.conditional +
      voteCard.counts.reject,
  );

  const approvePct = Math.round((voteCard.counts.approve / total) * 100);
  const conditionalPct = Math.round((voteCard.counts.conditional / total) * 100);
  const rejectPct = Math.max(0, 100 - approvePct - conditionalPct);

  return (
    <div className="mt-2 overflow-hidden rounded-xl border border-indigo-200/80 bg-zinc-50/90 text-zinc-900 shadow-xs dark:border-indigo-500/25 dark:bg-zinc-950/75 dark:text-zinc-100">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-zinc-200/80 bg-indigo-500/8 px-3 py-2.5 dark:border-zinc-800 dark:bg-indigo-500/12">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[10.5px] font-semibold tracking-wide text-indigo-700 uppercase dark:text-indigo-300">
            <Scale className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Voting Direksi · {voteCard.votes.length} Suara</span>
          </div>
          <p className="mt-0.5 text-[13px] font-semibold leading-snug text-zinc-900 dark:text-zinc-50">
            {voteCard.topic}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-label={expanded ? "Ringkas rincian suara" : "Lihat rincian suara"}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-black/5 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-zinc-100"
        >
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Tally bar & counts */}
      <div className="space-y-2 px-3 py-2.5">
        <div
          className="flex h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
          role="img"
          aria-label={`Setuju ${approvePct}%, Bersyarat ${conditionalPct}%, Tidak Setuju ${rejectPct}%`}
        >
          {voteCard.counts.approve > 0 && (
            <div
              className="h-full bg-emerald-500 transition-all"
              style={{ width: `${approvePct}%` }}
            />
          )}
          {voteCard.counts.conditional > 0 && (
            <div
              className="h-full bg-amber-400 transition-all"
              style={{ width: `${conditionalPct}%` }}
            />
          )}
          {voteCard.counts.reject > 0 && (
            <div
              className="h-full bg-rose-500 transition-all"
              style={{ width: `${rejectPct}%` }}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Setuju: {voteCard.counts.approve}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2 py-0.5 text-amber-800 dark:text-amber-300">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            Bersyarat: {voteCard.counts.conditional}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/12 px-2 py-0.5 text-rose-700 dark:text-rose-300">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
            Tidak Setuju: {voteCard.counts.reject}
          </span>
        </div>

        <p className="text-[12px] leading-relaxed text-zinc-600 dark:text-zinc-300">
          {voteCard.summary}
        </p>
      </div>

      {/* Director vote breakdown */}
      {expanded && (
        <ul className="divide-y divide-zinc-200/70 border-t border-zinc-200/80 dark:divide-zinc-800/80 dark:border-zinc-800">
          {voteCard.votes.map((entry) => {
            const visual = personaMap.get(entry.role_id);
            const meta = STANCE_META[entry.stance];
            const StanceIcon = meta.icon;
            return (
              <li key={entry.role_id} className="px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9.5px] font-bold text-zinc-950"
                      style={{
                        backgroundColor: visual?.accentColor ?? "#6E7CE0",
                      }}
                    >
                      {visual?.initial ?? entry.speaker_name.charAt(0)}
                    </span>
                    <span className="truncate text-[12px] font-semibold text-zinc-800 dark:text-zinc-100">
                      {visual?.displayName ?? entry.speaker_name}
                    </span>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                  >
                    <StanceIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                    {meta.label}
                  </span>
                </div>
                <p className="mt-1 pl-6 text-[12px] leading-snug text-zinc-600 dark:text-zinc-300">
                  {entry.reason}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
