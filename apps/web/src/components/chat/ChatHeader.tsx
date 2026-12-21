"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Info, MapPin, Search } from "lucide-react";
import type { AnySpeakerId, RoomType } from "@app/shared-contracts";
import type { BoardMeetingPhase } from "@/types/chat";
import { formatTypingSubtitle, type PersonaVisual } from "./persona-meta";

type ChatHeaderProps = {
  roomName: string;
  roomType: RoomType;
  personas: readonly PersonaVisual[];
  personaMap: ReadonlyMap<string, PersonaVisual>;
  typingSpeakers: readonly AnySpeakerId[];
  isProcessing: boolean;
  locationEnabled: boolean;
  meetingPhase?: BoardMeetingPhase;
  timerStartedAt?: number | null;
  timerElapsedMs?: number;
  timerRunning?: boolean;
  onBack: () => void;
  onOpenMembers: () => void;
  onOpenInfo: () => void;
  onToggleSearch?: () => void;
};

function formatClockElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function ChatHeader({
  roomName,
  roomType,
  personas,
  personaMap,
  typingSpeakers,
  isProcessing,
  locationEnabled,
  meetingPhase,
  timerStartedAt = null,
  timerElapsedMs = 0,
  timerRunning = false,
  onBack,
  onOpenMembers,
  onOpenInfo,
  onToggleSearch,
}: ChatHeaderProps) {
  const isBoard = roomType === "board_meeting";
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isBoard || !timerRunning || !timerStartedAt) {
      return;
    }
    setNowMs(Date.now());
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isBoard, timerRunning, timerStartedAt]);

  const liveElapsedMs =
    timerElapsedMs +
    (timerRunning && timerStartedAt ? Math.max(0, nowMs - timerStartedAt) : 0);
  const showTimer =
    isBoard && (timerRunning || liveElapsedMs > 0 || meetingPhase === "paused");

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

      {/* Compact live forward timer pill for Board Meeting */}
      {showTimer && (
        <div
          aria-label="Durasi rapat"
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11.5px] font-semibold tabular-nums ${
            timerRunning
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-zinc-300 bg-zinc-100 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full ${
              timerRunning
                ? "animate-pulse bg-emerald-500"
                : meetingPhase === "paused"
                  ? "bg-amber-500"
                  : "bg-zinc-400"
            }`}
          />
          <span>{formatClockElapsed(liveElapsedMs)}</span>
        </div>
      )}

      <div className="flex shrink-0 items-center gap-0.5">
        {onToggleSearch && (
          <button
            type="button"
            onClick={onToggleSearch}
            aria-label="Cari pesan"
            title="Cari pesan (Ctrl+K)"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={onOpenInfo}
          aria-label="Info grup"
          title="Info grup"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
        >
          <Info className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
