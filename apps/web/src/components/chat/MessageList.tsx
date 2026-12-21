"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArrowDown, Loader2 } from "lucide-react";
import type { AnySpeakerId, RoomType } from "@app/shared-contracts";
import type { ChatMessageItem } from "@/stores/chat.store";
import { MessageBubble } from "./MessageBubble";
import { formatDateLabel, type PersonaVisual } from "./persona-meta";

const GROUP_THRESHOLD_MS = 2 * 60 * 1000; // 2 minutes
const BOTTOM_THRESHOLD_PX = 120;

type FlattenedBubble = {
  key: string;
  message: ChatMessageItem;
  text: string;
  bubbleIndex: number;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
  isFirstBubbleOfMessage: boolean;
  isLastBubbleOfMessage: boolean;
  dateLabel: string | null;
};

type MessageListProps = {
  roomType?: RoomType;
  messages: readonly ChatMessageItem[];
  typingSpeakers: readonly AnySpeakerId[];
  personaMap: ReadonlyMap<string, PersonaVisual>;
  currentUserId: string;
  currentUserName: string;
  isLoadingHistory: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  isKeyboardOpen?: boolean;
  hasReplyTarget?: boolean;
  composerFocusTick?: number;
  externalJumpId?: string | null;
  onExternalJumpHandled?: () => void;
  onLoadMore: () => Promise<void>;
  onReply: (message: ChatMessageItem) => void;
  onToggleReaction?: (messageId: string, emoji: string) => void;
  onQuickPrompt?: (text: string) => void;
};

const BOARD_STARTER_PROMPTS = [
  "Bantu evaluasi beli laptop baru budget 15 juta",
  "Review ide bisnis kafe kecil modal 100 juta",
  "Evaluasi tawaran pindah kerja: gaji naik 25% tapi WFO",
] as const;

const TONGKRONGAN_STARTER_PROMPTS = [
  "Rekomendasi makan enak dekat sini dong",
  "Lagi capek banget hari ini",
  "Debat dulu: bubur diaduk vs nggak diaduk?",
] as const;

function getDayKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function MessageList({
  roomType = "tongkrongan",
  messages,
  typingSpeakers,
  personaMap,
  currentUserId,
  currentUserName,
  isLoadingHistory,
  isLoadingMore,
  hasMore,
  isKeyboardOpen = false,
  hasReplyTarget = false,
  composerFocusTick = 0,
  externalJumpId = null,
  onExternalJumpHandled,
  onLoadMore,
  onReply,
  onToggleReaction,
  onQuickPrompt,
}: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const isAtBottomRef = useRef(true);
  const hasInitialScrolledRef = useRef(false);
  const prevTailIdRef = useRef<string | null>(null);
  const prevCountRef = useRef(0);
  const pendingScrollAdjustRef = useRef<{ prevScrollHeight: number; prevScrollTop: number } | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [showScrollButton, setShowScrollButton] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const messageById = useMemo(() => {
    const map = new Map<string, ChatMessageItem>();
    for (const msg of messages) {
      map.set(msg.id, msg);
    }
    return map;
  }, [messages]);

  const flattened = useMemo<FlattenedBubble[]>(() => {
    const items: FlattenedBubble[] = [];

    for (let i = 0; i < messages.length; i += 1) {
      const msg = messages[i];
      if (!msg) continue;

      const prevMsg = i > 0 ? messages[i - 1] : undefined;
      const nextMsg = i < messages.length - 1 ? messages[i + 1] : undefined;

      const currTime = new Date(msg.created_at).getTime();
      const prevTime = prevMsg ? new Date(prevMsg.created_at).getTime() : NaN;
      const nextTime = nextMsg ? new Date(nextMsg.created_at).getTime() : NaN;

      const currDay = getDayKey(msg.created_at);
      const prevDay = prevMsg ? getDayKey(prevMsg.created_at) : null;
      const nextDay = nextMsg ? getDayKey(nextMsg.created_at) : null;

      const showDateSeparator = currDay !== prevDay;

      const groupedWithPrev = Boolean(
        prevMsg &&
          !showDateSeparator &&
          prevMsg.sender_type === msg.sender_type &&
          prevMsg.sender_id === msg.sender_id &&
          Number.isFinite(currTime) &&
          Number.isFinite(prevTime) &&
          currTime - prevTime < GROUP_THRESHOLD_MS,
      );

      const groupedWithNext = Boolean(
        nextMsg &&
          currDay === nextDay &&
          nextMsg.sender_type === msg.sender_type &&
          nextMsg.sender_id === msg.sender_id &&
          Number.isFinite(currTime) &&
          Number.isFinite(nextTime) &&
          nextTime - currTime < GROUP_THRESHOLD_MS,
      );

      const bubbles =
        roomType === "board_meeting"
          ? [msg.canonical_text]
          : msg.display_bubbles.length > 0
            ? msg.display_bubbles
            : [msg.canonical_text];

      bubbles.forEach((text, bIdx) => {
        const isFirstBubble = bIdx === 0;
        const isLastBubble = bIdx === bubbles.length - 1;

        items.push({
          key: `${msg.id}:${bIdx}`,
          message: msg,
          text,
          bubbleIndex: bIdx,
          isFirstInGroup: isFirstBubble && !groupedWithPrev,
          isLastInGroup: isLastBubble && !groupedWithNext,
          isFirstBubbleOfMessage: isFirstBubble,
          isLastBubbleOfMessage: isLastBubble,
          dateLabel: isFirstBubble && showDateSeparator ? formatDateLabel(msg.created_at) : null,
        });
      });
    }

    return items;
  }, [messages, roomType]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    isAtBottomRef.current = true;
    setShowScrollButton(false);
    setUnreadCount(0);
  }, []);

  const triggerLoadMore = useCallback(async () => {
    const el = scrollRef.current;
    if (!el || !hasMore || isLoadingMore) return;
    pendingScrollAdjustRef.current = {
      prevScrollHeight: el.scrollHeight,
      prevScrollTop: el.scrollTop,
    };
    await onLoadMore();
  }, [hasMore, isLoadingMore, onLoadMore]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;

    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distanceFromBottom <= BOTTOM_THRESHOLD_PX;
    isAtBottomRef.current = atBottom;

    if (atBottom) {
      setShowScrollButton(false);
      setUnreadCount(0);
    } else {
      setShowScrollButton(true);
    }

    if (el.scrollTop < 64 && hasMore && !isLoadingMore && !isLoadingHistory) {
      void triggerLoadMore();
    }
  }, [hasMore, isLoadingMore, isLoadingHistory, triggerLoadMore]);

  // Preserve scroll position after prepending older messages
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const pending = pendingScrollAdjustRef.current;
    if (!el || !pending) return;

    const heightDelta = el.scrollHeight - pending.prevScrollHeight;
    if (heightDelta > 0) {
      el.scrollTop = pending.prevScrollTop + heightDelta;
      pendingScrollAdjustRef.current = null;
    } else if (!isLoadingMore) {
      pendingScrollAdjustRef.current = null;
    }
  }, [messages.length, isLoadingMore]);

  // Smart auto-scroll on new incoming/sent messages
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const totalCount = messages.length;
    const tailMsg = totalCount > 0 ? messages[totalCount - 1] : undefined;
    const tailId = tailMsg?.id ?? null;

    if (!hasInitialScrolledRef.current && totalCount > 0 && !isLoadingHistory) {
      hasInitialScrolledRef.current = true;
      prevTailIdRef.current = tailId;
      prevCountRef.current = totalCount;
      el.scrollTop = el.scrollHeight;
      isAtBottomRef.current = true;
      setShowScrollButton(false);
      setUnreadCount(0);
      return;
    }

    const isNewTail = tailId !== null && tailId !== prevTailIdRef.current;
    const addedCount = Math.max(0, totalCount - prevCountRef.current);

    if (isNewTail && !pendingScrollAdjustRef.current) {
      const sentByMe =
        tailMsg?.sender_type === "user" && tailMsg.sender_id === currentUserId;

      if (sentByMe || isAtBottomRef.current) {
        requestAnimationFrame(() => {
          scrollToBottom("smooth");
        });
      } else {
        setUnreadCount((count) => count + Math.max(1, addedCount));
        setShowScrollButton(true);
      }
    }

    prevTailIdRef.current = tailId;
    prevCountRef.current = totalCount;
  }, [messages, isLoadingHistory, currentUserId, scrollToBottom]);

  // Keep bottom anchored if typing indicator appears while already at bottom
  useEffect(() => {
    if (typingSpeakers.length > 0 && isAtBottomRef.current) {
      requestAnimationFrame(() => {
        scrollToBottom("smooth");
      });
    }
  }, [typingSpeakers.length, scrollToBottom]);

  // Smoothly keep latest message visible above input bar when keyboard opens or textarea focuses
  useEffect(() => {
    if (!isKeyboardOpen && composerFocusTick === 0) {
      return;
    }
    if (!isAtBottomRef.current) {
      return;
    }

    const rafId = requestAnimationFrame(() => {
      scrollToBottom("smooth");
    });
    const settleTimer = window.setTimeout(() => {
      if (isAtBottomRef.current) {
        scrollToBottom("smooth");
      }
    }, 180);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimer);
    };
  }, [isKeyboardOpen, composerFocusTick, scrollToBottom]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const handleJumpToMessage = useCallback((messageId: string) => {
    const target = document.getElementById(`msg-${messageId}`);
    if (!target) return;

    target.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedId(messageId);
    if (highlightTimerRef.current) {
      clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedId(null);
    }, 1200);
  }, []);

  useEffect(() => {
    if (!externalJumpId) return;
    handleJumpToMessage(externalJumpId);
    onExternalJumpHandled?.();
  }, [externalJumpId, handleJumpToMessage, onExternalJumpHandled]);

  const bottomSpacerClass = isKeyboardOpen
    ? hasReplyTarget
      ? "pb-36"
      : "pb-24"
    : hasReplyTarget
      ? "pb-[calc(9.5rem+env(safe-area-inset-bottom))]"
      : "pb-[calc(6rem+env(safe-area-inset-bottom))]";

  const scrollButtonBottomClass = isKeyboardOpen
    ? hasReplyTarget
      ? "bottom-32"
      : "bottom-20"
    : hasReplyTarget
      ? "bottom-[calc(8.75rem+env(safe-area-inset-bottom))]"
      : "bottom-[calc(5.25rem+env(safe-area-inset-bottom))]";

  const typingLabel = useMemo(() => {
    if (typingSpeakers.length === 0) return "";
    const names = typingSpeakers.map(
      (id) => personaMap.get(id)?.displayName ?? id.replace(/^ai_/, ""),
    );
    if (names.length === 1) return `${names[0]} sedang mengetik`;
    if (names.length === 2) return `${names[0]} & ${names[1]} sedang mengetik`;
    return `${names.slice(0, 2).join(", ")} +${names.length - 2} sedang mengetik`;
  }, [typingSpeakers, personaMap]);

  return (
    <div className="relative flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className={`chat-scroll w-full min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain px-2.5 pt-3 sm:px-3 md:px-3.5 ${bottomSpacerClass}`}
      >
        {/* Top pagination loader */}
        {hasMore && (
          <div className="mb-3 flex justify-center">
            <button
              type="button"
              onClick={() => void triggerLoadMore()}
              disabled={isLoadingMore}
              className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1 text-[11px] font-medium text-zinc-600 shadow-xs transition-colors hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {isLoadingMore ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>Memuat pesan lama...</span>
                </>
              ) : (
                <span>Muat pesan sebelumnya</span>
              )}
            </button>
          </div>
        )}

        {/* Initial loading state */}
        {isLoadingHistory && messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-12 text-zinc-500 dark:text-zinc-400">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-500" />
            <p className="text-xs">Memuat obrolan grup...</p>
          </div>
        )}

        {/* Empty state */}
        {!isLoadingHistory && messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-3 py-12 text-center">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                {roomType === "board_meeting"
                  ? "Ruang Rapat Siap Digunakan"
                  : "Grup Tongkrongan"}
              </p>
              <p className="max-w-xs text-xs text-zinc-500 dark:text-zinc-400">
                {roomType === "board_meeting"
                  ? "Kirim topik keputusan agar Jonathan & 8 Direksi mulai menyusun agenda dan berdiskusi."
                  : "Kirim pesan untuk mulai ngobrol."}
              </p>
            </div>

            {onQuickPrompt && (
              <div className="mt-1 flex max-w-md flex-wrap justify-center gap-2">
                {(roomType === "board_meeting"
                  ? BOARD_STARTER_PROMPTS
                  : TONGKRONGAN_STARTER_PROMPTS
                ).map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => onQuickPrompt(prompt)}
                    className={`rounded-xl border border-zinc-200 bg-white px-3 py-2 text-left text-xs font-medium text-zinc-700 shadow-xs transition-colors dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 ${
                      roomType === "board_meeting"
                        ? "hover:border-indigo-400 hover:bg-indigo-50/70 hover:text-indigo-700 dark:hover:border-indigo-500/50 dark:hover:bg-indigo-500/12 dark:hover:text-indigo-300"
                        : "hover:border-emerald-400 hover:bg-emerald-50/70 hover:text-emerald-700 dark:hover:border-emerald-500/50 dark:hover:bg-emerald-500/12 dark:hover:text-emerald-300"
                    }`}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Message bubbles */}
        {flattened.map((item) => {
          const msg = item.message;
          const senderVisual =
            msg.sender_type === "ai"
              ? personaMap.get(msg.sender_id) ?? {
                  id: msg.sender_id as AnySpeakerId,
                  displayName: msg.sender_id.replace(/^ai_/, ""),
                  roleLabel: "",
                  accentColor: "#60A5FA",
                  bio: "",
                  initial: msg.sender_id.replace(/^ai_/, "").charAt(0).toUpperCase() || "A",
                }
              : null;

          const quotedMessage = msg.reply_to_message_id
            ? messageById.get(msg.reply_to_message_id) ?? null
            : null;

          const quotedSenderVisual =
            quotedMessage && quotedMessage.sender_type === "ai"
              ? personaMap.get(quotedMessage.sender_id) ?? null
              : null;

          const quotedSenderName = quotedMessage
            ? quotedMessage.sender_type === "user"
              ? currentUserName
              : quotedSenderVisual?.displayName ??
                quotedMessage.sender_id.replace(/^ai_/, "")
            : null;

          const quotedSenderColor = quotedMessage
            ? quotedMessage.sender_type === "user"
              ? "#10B981"
              : quotedSenderVisual?.accentColor ?? "#60A5FA"
            : null;

          return (
            <div key={item.key}>
              {item.dateLabel && (
                <div className="my-4 flex justify-center">
                  <span className="rounded-full border border-zinc-200 bg-white px-3 py-0.5 text-[11px] font-medium text-zinc-600 shadow-xs dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                    {item.dateLabel}
                  </span>
                </div>
              )}

              <MessageBubble
                message={msg}
                text={item.text}
                bubbleIndex={item.bubbleIndex}
                isFirstInGroup={item.isFirstInGroup}
                isLastInGroup={item.isLastInGroup}
                isFirstBubbleOfMessage={item.isFirstBubbleOfMessage}
                isLastBubbleOfMessage={item.isLastBubbleOfMessage}
                senderVisual={senderVisual}
                currentUserName={currentUserName}
                quotedMessage={quotedMessage}
                quotedSenderName={quotedSenderName}
                quotedSenderColor={quotedSenderColor}
                placeCard={msg.place_card}
                voteCard={msg.vote_card ?? null}
                attachment={msg.attachment ?? null}
                reactions={msg.reactions}
                personaMap={personaMap}
                isHighlighted={highlightedId === msg.id}
                onReply={onReply}
                onToggleReaction={onToggleReaction}
                onJumpToMessage={handleJumpToMessage}
              />
            </div>
          );
        })}

        {/* Active multi-AI typing bubble */}
        {typingSpeakers.length > 0 && (
          <div className="animate-bubble-in mt-3.5 flex min-w-0 items-end gap-2">
            <div className="flex shrink-0 -space-x-2">
              {typingSpeakers.slice(0, 3).map((speakerId) => {
                const visual = personaMap.get(speakerId);
                return (
                  <div
                    key={speakerId}
                    className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-zinc-50 text-[10px] font-bold text-zinc-950 shadow-xs dark:border-zinc-950"
                    style={{
                      backgroundColor: visual?.accentColor ?? "#60A5FA",
                    }}
                    title={visual?.displayName ?? speakerId}
                  >
                    {visual?.initial ?? "A"}
                  </div>
                );
              })}
            </div>
            <div className="inline-flex min-w-0 max-w-[75%] items-center gap-2 rounded-2xl rounded-bl-sm border border-zinc-200/90 bg-white px-3 py-2 shadow-xs dark:border-zinc-800/90 dark:bg-zinc-900">
              <span className="truncate text-[11.5px] font-medium text-zinc-500 dark:text-zinc-400">
                {typingLabel}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1" aria-hidden="true">
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-zinc-500 dark:bg-zinc-400" />
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-zinc-500 dark:bg-zinc-400" />
                <span className="typing-dot h-1.5 w-1.5 rounded-full bg-zinc-500 dark:bg-zinc-400" />
              </span>
            </div>
          </div>
        )}

        <div className="h-2 shrink-0" aria-hidden="true" />
      </div>

      {/* Floating scroll-to-bottom / new messages pill */}
      {showScrollButton && (
        <button
          type="button"
          onClick={() => scrollToBottom("smooth")}
          aria-label="Gulir ke pesan terbaru"
          className={`animate-bubble-in absolute right-1.5 z-20 inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white/92 px-3 py-2 text-xs font-semibold text-zinc-700 shadow-md backdrop-blur-md transition-transform hover:scale-[1.03] active:scale-[0.98] sm:right-2 md:right-2.5 dark:border-zinc-700 dark:bg-zinc-800/92 dark:text-zinc-100 ${scrollButtonBottomClass}`}
        >
          {unreadCount > 0 ? (
            <>
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
              <span>Pesan baru</span>
            </>
          ) : (
            <span className="sr-only">Ke bawah</span>
          )}
          <ArrowDown className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
        </button>
      )}
    </div>
  );
}
