"use client";

import { ArrowLeft, Info, MapPin } from "lucide-react";
import type { AnySpeakerId, RoomType } from "@app/shared-contracts";
import { formatTypingSubtitle, type PersonaVisual } from "./persona-meta";

type ChatHeaderProps = {
  roomName: string;
  roomType: RoomType;
  personas: readonly PersonaVisual[];
  personaMap: ReadonlyMap<string, PersonaVisual>;
  typingSpeakers: readonly AnySpeakerId[];
  isProcessing: boolean;
  locationEnabled: boolean;
  onBack: () => void;
  onOpenMembers: () => void;
  onOpenInfo: () => void;
};

export function ChatHeader({
  roomName,
  roomType,
  personas,
  personaMap,
  typingSpeakers,
  isProcessing,
  locationEnabled,
  onBack,
  onOpenMembers,
  onOpenInfo,
}: ChatHeaderProps) {
  const isBoard = roomType === "board_meeting";
  const isActive = typingSpeakers.length > 0 || isProcessing;
  const subtitle =
    typingSpeakers.length > 0
      ? formatTypingSubtitle(typingSpeakers, personaMap, personas)
      : isProcessing
        ? isBoard
          ? "Sedang berdiskusi..."
          : "Mengetik..."
        : personas.map((p) => p.displayName).join(", ");

  return (
    <header className="sticky top-0 z-20 flex h-14 w-full min-w-0 shrink-0 items-center justify-between gap-2 overflow-hidden border-b border-zinc-200 bg-white/90 px-2 backdrop-blur-md sm:px-3 md:h-16 md:px-3.5 dark:border-zinc-800 dark:bg-zinc-900/90">
      {/* Mobile-only Back button (WA Mobile style) */}
      <button
        type="button"
        onClick={onBack}
        aria-label="Kembali ke daftar chat"
        title="Kembali"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-700 transition-colors hover:bg-zinc-100 active:bg-zinc-200 md:hidden dark:text-zinc-200 dark:hover:bg-zinc-800"
      >
        <ArrowLeft className="h-5 w-5" aria-hidden="true" />
      </button>

      {/* Room title & avatar cluster -> opens Members drawer */}
      <button
        type="button"
        onClick={onOpenMembers}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl py-1 pr-1 text-left transition-opacity hover:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 sm:gap-3"
        aria-label={`Anggota ${roomName}`}
      >
        <div className="hidden shrink-0 -space-x-2.5 sm:flex" aria-hidden="true">
          {personas.slice(0, isBoard ? 4 : 5).map((persona) => (
            <div
              key={persona.id}
              className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-[10.5px] font-bold text-zinc-950 shadow-xs sm:h-8 sm:w-8 sm:text-[11px] dark:border-zinc-950"
              style={{ backgroundColor: persona.accentColor }}
            >
              {persona.initial}
            </div>
          ))}
        </div>

        <div className="min-w-0 flex-1 overflow-hidden">
          <div className="flex min-w-0 items-center gap-1.5">
            <h2 className="truncate text-[14.5px] font-semibold leading-tight text-zinc-900 dark:text-zinc-100">
              {roomName}
            </h2>
            {!isBoard && locationEnabled && (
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
              isActive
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
