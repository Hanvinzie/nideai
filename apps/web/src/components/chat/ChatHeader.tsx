"use client";

import { Info, MapPin } from "lucide-react";
import type { PersonaId } from "@app/shared-contracts";
import { formatTypingSubtitle, type PersonaVisual } from "./persona-meta";

type ChatHeaderProps = {
  personas: readonly PersonaVisual[];
  personaMap: ReadonlyMap<string, PersonaVisual>;
  typingSpeakers: readonly PersonaId[];
  locationEnabled: boolean;
  onOpenInfo: () => void;
};

export function ChatHeader({
  personas,
  personaMap,
  typingSpeakers,
  locationEnabled,
  onOpenInfo,
}: ChatHeaderProps) {
  const isTyping = typingSpeakers.length > 0;
  const subtitle = formatTypingSubtitle(typingSpeakers, personaMap, personas);

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between border-b border-zinc-200 bg-white/85 px-3 backdrop-blur-md sm:px-4 dark:border-zinc-800 dark:bg-zinc-950/85">
      <button
        type="button"
        onClick={onOpenInfo}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-1 pr-2 text-left transition-opacity hover:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
        aria-label="Buka info grup"
      >
        {/* Stacked 5-avatar cluster */}
        <div className="flex shrink-0 -space-x-2.5" aria-hidden="true">
          {personas.slice(0, 5).map((persona) => (
            <div
              key={persona.id}
              className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold text-zinc-950 shadow-xs dark:border-zinc-950"
              style={{ backgroundColor: persona.accentColor }}
            >
              {persona.initial}
            </div>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h1 className="truncate text-[14.5px] font-semibold leading-tight text-zinc-900 dark:text-zinc-100">
              Grup Tongkrongan
            </h1>
            {locationEnabled && (
              <span
                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                title="Berbagi lokasi aktif"
              >
                <MapPin className="h-2.5 w-2.5" aria-hidden="true" />
              </span>
            )}
          </div>
          <p
            className={`truncate text-[11.5px] leading-tight transition-opacity ${
              isTyping
                ? "font-medium text-emerald-600 dark:text-emerald-400"
                : "text-zinc-500 dark:text-zinc-400"
            }`}
          >
            {subtitle}
          </p>
        </div>
      </button>

      <button
        type="button"
        onClick={onOpenInfo}
        aria-label="Info grup"
        title="Info grup"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
      >
        <Info className="h-4 w-4" aria-hidden="true" />
      </button>
    </header>
  );
}
