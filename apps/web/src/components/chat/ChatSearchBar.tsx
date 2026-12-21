"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownLeft, Loader2, Search, X } from "lucide-react";
import type { Message } from "@app/shared-contracts";
import { formatClockTime, type PersonaVisual } from "./persona-meta";

type ChatSearchBarProps = {
  open: boolean;
  personas: readonly PersonaVisual[];
  personaMap: ReadonlyMap<string, PersonaVisual>;
  currentUserName: string;
  onClose: () => void;
  onSearch: (query: string, senderId?: string) => Promise<Message[]>;
  onJumpToMessage: (message: Message) => void;
};

function highlightMatch(text: string, query: string) {
  const cleaned = query.trim();
  if (!cleaned) return text;
  const escaped = cleaned.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escaped})`, "ig");
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    regex.test(part) ? (
      <mark
        key={idx}
        className="rounded bg-amber-300/60 px-0.5 text-inherit dark:bg-amber-400/35"
      >
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

export function ChatSearchBar({
  open,
  personas,
  personaMap,
  currentUserName,
  onClose,
  onSearch,
  onJumpToMessage,
}: ChatSearchBarProps) {
  const [query, setQuery] = useState("");
  const [senderFilter, setSenderFilter] = useState<string>("");
  const [results, setResults] = useState<Message[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => inputRef.current?.focus());
    } else {
      setQuery("");
      setSenderFilter("");
      setResults([]);
      setHasSearched(false);
    }
  }, [open]);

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

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (!q && !senderFilter) {
      setResults([]);
      setHasSearched(false);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearching(true);
      const found = await onSearch(q, senderFilter || undefined);
      if (!cancelled) {
        setResults(found);
        setIsSearching(false);
        setHasSearched(true);
      }
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, senderFilter, onSearch]);

  if (!open) {
    return null;
  }

  return (
    <div className="relative z-20 shrink-0 border-b border-zinc-200 bg-white/95 px-2.5 py-2 shadow-xs backdrop-blur-md sm:px-3 md:px-3.5 dark:border-zinc-800 dark:bg-zinc-900/95">
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-1.5 focus-within:border-emerald-500 dark:border-zinc-700 dark:bg-zinc-950">
          {isSearching ? (
            <Loader2
              className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-500"
              aria-hidden="true"
            />
          ) : (
            <Search
              className="h-3.5 w-3.5 shrink-0 text-zinc-400"
              aria-hidden="true"
            />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari pesan di obrolan ini..."
            className="w-full min-w-0 bg-transparent text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none dark:text-zinc-100"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Hapus kata kunci"
              className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded-lg px-2 py-1.5 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          Tutup
        </button>
      </div>

      {/* Persona filter chips */}
      <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={() => setSenderFilter("")}
          className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
            senderFilter === ""
              ? "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400"
          }`}
        >
          Semua
        </button>
        <button
          type="button"
          onClick={() => setSenderFilter("user")}
          className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
            senderFilter === "user"
              ? "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400"
          }`}
        >
          {currentUserName}
        </button>
        {personas.map((persona) => {
          const shortName = persona.displayName.split(" - ")[0] ?? persona.displayName;
          const active = senderFilter === persona.id;
          return (
            <button
              key={persona.id}
              type="button"
              onClick={() =>
                setSenderFilter(active ? "" : persona.id)
              }
              className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                active
                  ? "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                  : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400"
              }`}
            >
              {shortName}
            </button>
          );
        })}
      </div>

      {/* Results popover */}
      {(hasSearched || isSearching) && (
        <div className="chat-scroll mt-2 max-h-60 overflow-y-auto rounded-xl border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950/90">
          {results.length === 0 && !isSearching ? (
            <p className="px-3 py-4 text-center text-xs text-zinc-500 dark:text-zinc-400">
              Tidak ada pesan yang cocok.
            </p>
          ) : (
            <ul className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
              {results.map((msg) => {
                const senderName =
                  msg.sender_type === "user"
                    ? currentUserName
                    : personaMap.get(msg.sender_id)?.displayName ??
                      msg.sender_id.replace(/^ai_/, "");
                const senderColor =
                  msg.sender_type === "user"
                    ? "#10B981"
                    : personaMap.get(msg.sender_id)?.accentColor ?? "#6E7CE0";
                const dateStr = new Date(msg.created_at).toLocaleDateString(
                  "id-ID",
                  { day: "numeric", month: "short" },
                );
                return (
                  <li key={msg.id}>
                    <button
                      type="button"
                      onClick={() => onJumpToMessage(msg)}
                      className="flex w-full items-start justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-white dark:hover:bg-zinc-900"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <span
                            className="truncate font-semibold"
                            style={{ color: senderColor }}
                          >
                            {senderName}
                          </span>
                          <span className="shrink-0 text-zinc-400">
                            · {dateStr} {formatClockTime(msg.created_at)}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-xs text-zinc-700 dark:text-zinc-300">
                          {highlightMatch(msg.canonical_text, query)}
                        </p>
                      </div>
                      <ArrowDownLeft
                        className="mt-1 h-3.5 w-3.5 shrink-0 text-zinc-400"
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
