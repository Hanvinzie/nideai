"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import type { AnySpeakerId } from "@app/shared-contracts";
import type { PersonaVisual } from "./persona-meta";

type GroupMembersDrawerProps = {
  open: boolean;
  onClose: () => void;
  roomTitle: string;
  personas: readonly PersonaVisual[];
  typingSpeakers?: readonly AnySpeakerId[];
};

export function GroupMembersDrawer({
  open,
  onClose,
  roomTitle,
  personas,
  typingSpeakers = [],
}: GroupMembersDrawerProps) {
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

  const typingSet = new Set<string>(typingSpeakers);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-stretch sm:justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Anggota Grup"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup"
        className="animate-fade-in fixed inset-0 bg-black/45 backdrop-blur-[2px]"
      />

      <aside className="animate-drawer-in relative z-10 flex max-h-[82dvh] w-full max-w-[100vw] flex-col overflow-hidden rounded-t-3xl border border-zinc-200 bg-white text-zinc-900 shadow-2xl sm:h-full sm:max-h-none sm:max-w-xs sm:rounded-none sm:rounded-l-2xl dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3.5 dark:border-zinc-800">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold">Anggota</h2>
            <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
              {roomTitle} · {personas.length}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup daftar anggota"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <ul className="chat-scroll min-w-0 flex-1 divide-y divide-zinc-100 overflow-y-auto px-2 py-2 pb-[max(1rem,env(safe-area-inset-bottom))] dark:divide-zinc-800/70">
          {personas.map((persona) => {
            const isTyping = typingSet.has(persona.id);
            const isBoardMember = persona.displayName.includes(" - ");

            return (
              <li
                key={persona.id}
                className="flex min-w-0 items-center gap-3 rounded-xl px-2.5 py-2.5"
              >
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-zinc-950"
                  style={{ backgroundColor: persona.accentColor }}
                >
                  {persona.initial}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13.5px] font-medium text-zinc-900 dark:text-zinc-100">
                      {persona.displayName}
                    </span>
                    {isTyping && (
                      <span className="shrink-0 text-[10.5px] font-medium text-emerald-600 dark:text-emerald-400">
                        mengetik...
                      </span>
                    )}
                  </div>
                  {!isBoardMember && persona.roleLabel && (
                    <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                      {persona.roleLabel}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </aside>
    </div>
  );
}
