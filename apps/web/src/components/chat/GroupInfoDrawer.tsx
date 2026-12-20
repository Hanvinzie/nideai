"use client";

import { useEffect } from "react";
import { Briefcase, ChevronRight, MessageCircle, Users, X } from "lucide-react";
import type { RoomType } from "@app/shared-contracts";
import type { PersonaVisual } from "./persona-meta";

type GroupInfoDrawerProps = {
  open: boolean;
  onClose: () => void;
  roomTitle: string;
  roomType: RoomType;
  personas: readonly PersonaVisual[];
  onOpenMembers: () => void;
};

export function GroupInfoDrawer({
  open,
  onClose,
  roomTitle,
  roomType,
  personas,
  onOpenMembers,
}: GroupInfoDrawerProps) {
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

  if (!open) {
    return null;
  }

  const isBoard = roomType === "board_meeting";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-stretch sm:justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Info Grup"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup"
        className="animate-fade-in fixed inset-0 bg-black/45 backdrop-blur-[2px]"
      />

      <aside className="animate-drawer-in relative z-10 flex max-h-[75dvh] w-full max-w-[100vw] flex-col overflow-hidden rounded-t-3xl border border-zinc-200 bg-white text-zinc-900 shadow-2xl sm:h-full sm:max-h-none sm:max-w-xs sm:rounded-none sm:rounded-l-2xl dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3.5 dark:border-zinc-800">
          <h2 className="truncate text-sm font-semibold">Info Grup</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup info grup"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-4 px-4 py-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {/* Minimal group header */}
          <div className="flex flex-col items-center gap-2.5 text-center">
            <div
              className={`flex h-16 w-16 items-center justify-center rounded-full text-white shadow-sm ${
                isBoard ? "bg-indigo-600 dark:bg-indigo-500" : "bg-emerald-600 dark:bg-emerald-500"
              }`}
            >
              {isBoard ? (
                <Briefcase className="h-7 w-7" aria-hidden="true" />
              ) : (
                <MessageCircle className="h-7 w-7" aria-hidden="true" />
              )}
            </div>
            <div>
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                {roomTitle}
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                {personas.length} anggota
              </p>
            </div>
          </div>

          {/* Link to Members Drawer */}
          <button
            type="button"
            onClick={onOpenMembers}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 text-left transition-colors hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950/50 dark:hover:bg-zinc-800/70"
          >
            <div className="flex items-center gap-2.5">
              <Users className="h-4 w-4 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />
              <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                Lihat Anggota
              </span>
            </div>
            <div className="flex items-center gap-1">
              <div className="flex -space-x-1.5" aria-hidden="true">
                {personas.slice(0, 4).map((p) => (
                  <span
                    key={p.id}
                    className="flex h-5 w-5 items-center justify-center rounded-full border border-white text-[9px] font-bold text-zinc-950 dark:border-zinc-900"
                    style={{ backgroundColor: p.accentColor }}
                  >
                    {p.initial}
                  </span>
                ))}
              </div>
              <ChevronRight className="h-4 w-4 text-zinc-400" aria-hidden="true" />
            </div>
          </button>
        </div>
      </aside>
    </div>
  );
}
