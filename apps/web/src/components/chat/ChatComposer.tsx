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
      ? "#10B981"
      : personaMap.get(replyTarget.sender_id)?.accentColor ?? "#60A5FA"
    : "#10B981";

  const canSend = draft.trim().length > 0 && !disabled;

  return (
    <div
      className={`w-full min-w-0 shrink-0 overflow-hidden border-t border-zinc-200 bg-white/95 px-2.5 pt-2 backdrop-blur-md sm:px-3 lg:px-6 xl:px-10 dark:border-zinc-800 dark:bg-zinc-950/95 ${
        isKeyboardOpen
          ? "pb-2"
          : "pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      }`}
    >
      {/* Slide-up quote reply preview */}
      {replyTarget && (
        <div className="animate-quote-bar-in mb-2 flex w-full min-w-0 items-center justify-between gap-2 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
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
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-200 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex w-full min-w-0 items-end gap-2">
        {/* Passive location toggle */}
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
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors disabled:opacity-60 sm:h-10 sm:w-10 ${
            locationEnabled
              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-400"
              : "border-zinc-200 bg-zinc-100 text-zinc-600 hover:bg-zinc-200 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          }`}
        >
          {isSyncingLocation ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : locationEnabled ? (
            <MapPin className="h-4 w-4" aria-hidden="true" />
          ) : (
            <MapPinOff className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        {/* Auto-grow textarea */}
        <div className="flex min-w-0 flex-1 items-end rounded-2xl border border-zinc-300 bg-zinc-50 px-3 py-2 focus-within:border-emerald-500 dark:border-zinc-700 dark:bg-zinc-900 dark:focus-within:border-emerald-500">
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
            className="max-h-[120px] w-full min-w-0 resize-none bg-transparent text-base leading-5 text-zinc-900 placeholder:text-zinc-500 focus:outline-none disabled:opacity-50 lg:text-sm dark:text-zinc-100 dark:placeholder:text-zinc-500"
          />
        </div>

        {/* Send button */}
        <button
          type="submit"
          disabled={!canSend}
          aria-label="Kirim pesan"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm transition-transform hover:bg-emerald-500 active:scale-95 disabled:opacity-40 disabled:hover:bg-emerald-600 sm:h-10 sm:w-10"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
