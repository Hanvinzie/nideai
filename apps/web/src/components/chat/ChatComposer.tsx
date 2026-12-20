"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Loader2, MapPin, MapPinOff, Send, X } from "lucide-react";
import type { ChatMessageItem } from "@/stores/chat.store";
import { truncateQuote, type PersonaVisual } from "./persona-meta";

const MAX_TEXTAREA_HEIGHT_PX = 120; // ~5 lines

type ChatComposerProps = {
  disabled: boolean;
  replyTarget: ChatMessageItem | null;
  personaMap: ReadonlyMap<string, PersonaVisual>;
  currentUserName: string;
  locationEnabled: boolean;
  isSyncingLocation: boolean;
  isKeyboardOpen?: boolean;
  onSend: (text: string) => void;
  onCancelReply: () => void;
  onToggleLocation: () => void;
  onInputFocus?: () => void;
};

export function ChatComposer({
  disabled,
  replyTarget,
  personaMap,
  currentUserName,
  locationEnabled,
  isSyncingLocation,
  isKeyboardOpen = false,
  onSend,
  onCancelReply,
  onToggleLocation,
  onInputFocus,
}: ChatComposerProps) {
  const [draft, setDraft] = useState("");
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

  const submitMessage = useCallback(() => {
    const trimmed = draft.trim();
    if (!trimmed || disabled) return;
    onSend(trimmed);
    setDraft("");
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
    if (event.key !== "Enter") return;
    // On mobile / coarse pointer, Enter inserts a newline; send via button.
    if (isCoarsePointerRef.current || event.shiftKey || event.nativeEvent.isComposing) {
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
        {/* Floating translucent location pill */}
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

        {/* Floating chat input capsule */}
        <div className="flex min-h-[44px] min-w-0 flex-1 items-end rounded-[24px] border border-zinc-200/90 bg-white/92 px-4 py-2.5 shadow-sm backdrop-blur-md transition-colors focus-within:border-emerald-500/60 dark:border-zinc-700/80 dark:bg-zinc-900/90 dark:focus-within:border-emerald-400/50">
          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={onInputFocus}
            placeholder="Ketik pesan..."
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
