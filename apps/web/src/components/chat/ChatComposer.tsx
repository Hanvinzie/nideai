"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Loader2, MapPin, MapPinOff, OctagonX, Send, X } from "lucide-react";
import type { RoomType } from "@app/shared-contracts";
import type { ChatMessageItem } from "@/stores/chat.store";
import { truncateQuote, type PersonaVisual } from "./persona-meta";

const MAX_TEXTAREA_HEIGHT_PX = 120; // ~5 lines

type ChatComposerProps = {
  roomType?: RoomType;
  disabled: boolean;
  isProcessing?: boolean;
  replyTarget: ChatMessageItem | null;
  personaMap: ReadonlyMap<string, PersonaVisual>;
  mentionCandidates?: readonly PersonaVisual[];
  currentUserName: string;
  locationEnabled: boolean;
  isSyncingLocation: boolean;
  isKeyboardOpen?: boolean;
  onSend: (text: string) => void;
  onStopBoard?: () => void;
  onCancelReply: () => void;
  onToggleLocation: () => void;
  onInputFocus?: () => void;
};

function getMentionHandle(persona: PersonaVisual): string {
  const firstWord = persona.displayName.split(/\s+/)[0] ?? persona.displayName;
  return firstWord.replace(/[^a-zA-Z0-9_-]/g, "") || persona.id;
}

function findActiveMention(
  text: string,
  cursorPos: number,
): { start: number; query: string } | null {
  const beforeCursor = text.slice(0, cursorPos);
  const match = beforeCursor.match(/(?:^|\s)@([a-zA-Z0-9_-]*)$/);
  if (!match) {
    return null;
  }
  const query = match[1] ?? "";
  const atIndex = beforeCursor.lastIndexOf("@");
  if (atIndex === -1) {
    return null;
  }
  return { start: atIndex, query };
}

export function ChatComposer({
  roomType = "tongkrongan",
  disabled,
  isProcessing = false,
  replyTarget,
  personaMap,
  mentionCandidates = [],
  currentUserName,
  locationEnabled,
  isSyncingLocation,
  isKeyboardOpen = false,
  onSend,
  onStopBoard,
  onCancelReply,
  onToggleLocation,
  onInputFocus,
}: ChatComposerProps) {
  const [draft, setDraft] = useState("");
  const [cursorPos, setCursorPos] = useState(0);
  const [mentionIndex, setMentionIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isCoarsePointerRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    isCoarsePointerRef.current = window.matchMedia("(pointer: coarse)").matches;
  }, []);

  const resizeTextarea = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT_PX);
    el.style.height = `${nextHeight}px`;
  }, []);

  useEffect(() => {
    resizeTextarea();
  }, [draft, resizeTextarea]);

  useEffect(() => {
    if (replyTarget) {
      textareaRef.current?.focus();
    }
  }, [replyTarget]);

  const activeMention = useMemo(
    () => findActiveMention(draft, cursorPos),
    [draft, cursorPos],
  );

  const filteredMentions = useMemo(() => {
    if (!activeMention || mentionCandidates.length === 0) {
      return [];
    }
    const q = activeMention.query.toLowerCase();
    return mentionCandidates.filter((p) => {
      if (!q) return true;
      return (
        p.displayName.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.roleLabel.toLowerCase().includes(q)
      );
    });
  }, [activeMention, mentionCandidates]);

  useEffect(() => {
    setMentionIndex(0);
  }, [activeMention?.query]);

  const insertMention = useCallback(
    (persona: PersonaVisual) => {
      if (!activeMention) return;
      const handle = getMentionHandle(persona);
      const before = draft.slice(0, activeMention.start);
      const after = draft.slice(cursorPos);
      const inserted = `@${handle} `;
      const nextDraft = `${before}${inserted}${after}`;
      const nextCursor = before.length + inserted.length;

      setDraft(nextDraft);
      setCursorPos(nextCursor);
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(nextCursor, nextCursor);
        }
      });
    },
    [activeMention, draft, cursorPos],
  );

  const submitMessage = useCallback(() => {
    const trimmed = draft.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setDraft("");
    setCursorPos(0);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.style.height = "auto";
        el.focus();
      }
    });
  }, [draft, disabled, onSend]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submitMessage();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (filteredMentions.length > 0 && activeMention) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setMentionIndex((idx) => (idx + 1) % filteredMentions.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setMentionIndex(
          (idx) =>
            (idx - 1 + filteredMentions.length) % filteredMentions.length,
        );
        return;
      }
      if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) {
        event.preventDefault();
        const chosen = filteredMentions[mentionIndex] ?? filteredMentions[0];
        if (chosen) {
          insertMention(chosen);
        }
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setCursorPos(0);
        return;
      }
    }

    if (event.key !== "Enter") return;
    // On mobile / coarse pointer, Enter inserts a newline; send via button.
    if (
      isCoarsePointerRef.current ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }
    event.preventDefault();
    submitMessage();
  };

  const replySenderName = replyTarget
    ? replyTarget.sender_type === "user"
      ? currentUserName
      : personaMap.get(replyTarget.sender_id)?.displayName ??
        replyTarget.sender_id.replace(/^ai_/, "")
    : null;

  const replyAccentColor = replyTarget
    ? replyTarget.sender_type === "user"
      ? "#1E9E77"
      : personaMap.get(replyTarget.sender_id)?.accentColor ?? "#5B8CE0"
    : "#1E9E77";

  const canSend = draft.trim().length > 0 && !disabled;

  return (
    <div
      className={`pointer-events-none absolute inset-x-0 bottom-0 z-30 w-full min-w-0 bg-gradient-to-t from-zinc-50/95 via-zinc-50/70 to-transparent px-1.5 pt-8 sm:px-2 md:px-2.5 dark:from-zinc-950/95 dark:via-zinc-950/70 ${
        isKeyboardOpen
          ? "pb-2"
          : "pb-[max(0.65rem,env(safe-area-inset-bottom))]"
      }`}
    >
      {/* Floating @mention autocomplete popover */}
      {filteredMentions.length > 0 && activeMention && (
        <div
          role="listbox"
          aria-label="Sebut anggota"
          className="pointer-events-auto animate-quote-bar-in mb-2 max-h-56 w-full max-w-xs overflow-y-auto rounded-2xl border border-zinc-200 bg-white/95 p-1.5 shadow-lg backdrop-blur-md dark:border-zinc-700 dark:bg-zinc-900/95"
        >
          {filteredMentions.map((persona, idx) => {
            const isHighlighted = idx === mentionIndex;
            const handle = getMentionHandle(persona);
            return (
              <button
                key={persona.id}
                type="button"
                role="option"
                aria-selected={isHighlighted}
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertMention(persona);
                }}
                className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                  isHighlighted
                    ? "bg-emerald-500/12 text-zinc-900 dark:bg-emerald-500/18 dark:text-zinc-50"
                    : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800/80"
                }`}
              >
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-zinc-950"
                  style={{ backgroundColor: persona.accentColor }}
                >
                  {persona.initial}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold leading-tight">
                    {persona.displayName}
                  </p>
                  <p className="truncate text-[10.5px] text-zinc-500 dark:text-zinc-400">
                    @{handle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Floating frosted reply preview pill */}
      {replyTarget && (
        <div className="pointer-events-auto animate-quote-bar-in mb-2 flex w-full min-w-0 items-center justify-between gap-2 overflow-hidden rounded-2xl border border-black/10 bg-white/85 px-3 py-2 shadow-sm backdrop-blur-md dark:border-white/10 dark:bg-zinc-900/80">
          <div
            className="min-w-0 flex-1 pl-2.5"
            style={{
              borderLeftWidth: "3px",
              borderLeftStyle: "solid",
              borderLeftColor: replyAccentColor,
            }}
          >
            <p
              className="truncate text-[11px] font-semibold leading-tight"
              style={{ color: replyAccentColor }}
            >
              Membalas {replySenderName}
            </p>
            <p className="mt-0.5 truncate text-xs text-zinc-600 dark:text-zinc-300">
              {truncateQuote(replyTarget.canonical_text, 96)}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancelReply}
            aria-label="Batal balas"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-black/5 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="pointer-events-auto flex w-full min-w-0 items-end gap-1.5 sm:gap-2"
      >
        {/* Contextual left pill: Location toggle for Tongkrongan, Veto/Stop for active Board Meeting */}
        {roomType === "tongkrongan" ? (
          <button
            type="button"
            onClick={onToggleLocation}
            disabled={isSyncingLocation}
            aria-pressed={locationEnabled}
            aria-label={
              locationEnabled
                ? "Matikan berbagi lokasi"
                : "Aktifkan berbagi lokasi"
            }
            title={
              locationEnabled
                ? "Lokasi aktif — ketuk untuk mematikan"
                : "Aktifkan lokasi untuk rekomendasi makan sekitar"
            }
            className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border shadow-sm backdrop-blur-md transition-all active:scale-95 disabled:opacity-60 ${
              locationEnabled
                ? "border-emerald-500/35 bg-white/88 text-emerald-600 hover:bg-white dark:border-emerald-400/30 dark:bg-zinc-900/82 dark:text-emerald-400 dark:hover:bg-zinc-800/90"
                : "border-black/10 bg-white/85 text-zinc-600 hover:bg-white hover:text-zinc-900 dark:border-white/10 dark:bg-zinc-900/80 dark:text-zinc-400 dark:hover:bg-zinc-800/90 dark:hover:text-zinc-100"
            }`}
          >
            {isSyncingLocation ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : locationEnabled ? (
              <MapPin className="h-4 w-4" aria-hidden="true" />
            ) : (
              <MapPinOff className="h-4 w-4" aria-hidden="true" />
            )}
            {locationEnabled && !isSyncingLocation && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-zinc-900"
              />
            )}
          </button>
        ) : (
          isProcessing &&
          onStopBoard && (
            <button
              type="button"
              onClick={onStopBoard}
              aria-label="Hentikan diskusi AI (Veto)"
              title="Veto / Hentikan diskusi AI"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white shadow-md transition-all hover:bg-rose-500 active:scale-95"
            >
              <OctagonX className="h-4 w-4" aria-hidden="true" />
            </button>
          )
        )}

        {/* Floating chat input capsule */}
        <div className="flex min-h-[44px] min-w-0 flex-1 items-end rounded-[24px] border border-zinc-200/90 bg-white/92 px-4 py-2.5 shadow-sm backdrop-blur-md transition-colors focus-within:border-emerald-500/60 dark:border-zinc-700/80 dark:bg-zinc-900/90 dark:focus-within:border-emerald-400/50">
          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setCursorPos(e.target.selectionStart ?? e.target.value.length);
            }}
            onClick={(e) => {
              setCursorPos(e.currentTarget.selectionStart ?? draft.length);
            }}
            onKeyUp={(e) => {
              setCursorPos(e.currentTarget.selectionStart ?? draft.length);
            }}
            onKeyDown={handleKeyDown}
            onFocus={onInputFocus}
            placeholder={
              roomType === "board_meeting"
                ? "Arahan Chairman atau @sebut direksi..."
                : "Ketik pesan atau @sebut..."
            }
            disabled={disabled}
            enterKeyHint="enter"
            className="max-h-[120px] w-full min-w-0 resize-none bg-transparent text-base leading-5 text-zinc-900 placeholder:text-zinc-500 focus:outline-none disabled:opacity-50 lg:text-sm dark:text-zinc-100 dark:placeholder:text-zinc-400"
          />
        </div>

        {/* Floating send pill */}
        <button
          type="submit"
          disabled={!canSend}
          aria-label="Kirim pesan"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-md transition-all hover:bg-emerald-500 active:scale-95 disabled:bg-emerald-600/45 disabled:shadow-none disabled:hover:bg-emerald-600/45 dark:bg-emerald-500 dark:hover:bg-emerald-400 dark:disabled:bg-emerald-500/35"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
