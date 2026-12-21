"use client";

import { AlertCircle, Check, Clock, CornerUpLeft } from "lucide-react";
import type {
  BoardVoteCard,
  PlaceCard as PlaceCardType,
  Reaction,
} from "@app/shared-contracts";
import type { ChatMessageItem } from "@/stores/chat.store";
import { BoardDecisionCard } from "./BoardDecisionCard";
import { PlaceCard } from "./PlaceCard";
import {
  formatClockTime,
  truncateQuote,
  type PersonaVisual,
} from "./persona-meta";

export type GroupedReaction = {
  emoji: string;
  count: number;
  tooltip: string;
};

type MessageBubbleProps = {
  message: ChatMessageItem;
  text: string;
  bubbleIndex: number;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
  isFirstBubbleOfMessage: boolean;
  isLastBubbleOfMessage: boolean;
  senderVisual: PersonaVisual | null;
  currentUserName: string;
  quotedMessage: ChatMessageItem | null;
  quotedSenderName: string | null;
  quotedSenderColor: string | null;
  placeCard: PlaceCardType | null;
  voteCard?: BoardVoteCard | null;
  reactions: readonly Reaction[];
  personaMap: ReadonlyMap<string, PersonaVisual>;
  isHighlighted: boolean;
  onReply: (message: ChatMessageItem) => void;
  onJumpToMessage: (messageId: string) => void;
};

function groupReactions(
  reactions: readonly Reaction[],
  personaMap: ReadonlyMap<string, PersonaVisual>,
  currentUserName: string,
): GroupedReaction[] {
  const byEmoji = new Map<string, string[]>();
  for (const r of reactions) {
    const speakerName =
      r.speaker_id === "user"
        ? currentUserName
        : personaMap.get(r.speaker_id)?.displayName ??
          r.speaker_id.replace(/^ai_/, "");
    const existing = byEmoji.get(r.emoji);
    if (existing) {
      if (!existing.includes(speakerName)) {
        existing.push(speakerName);
      }
    } else {
      byEmoji.set(r.emoji, [speakerName]);
    }
  }

  return Array.from(byEmoji.entries()).map(([emoji, names]) => ({
    emoji,
    count: names.length,
    tooltip: names.join(", "),
  }));
}

export function MessageBubble({
  message,
  text,
  bubbleIndex,
  isFirstInGroup,
  isLastInGroup,
  isFirstBubbleOfMessage,
  isLastBubbleOfMessage,
  senderVisual,
  currentUserName,
  quotedMessage,
  quotedSenderName,
  quotedSenderColor,
  placeCard,
  voteCard = null,
  reactions,
  personaMap,
  isHighlighted,
  onReply,
  onJumpToMessage,
}: MessageBubbleProps) {
  const isUser = message.sender_type === "user";
  const timeLabel = formatClockTime(message.created_at);
  const groupedReactions = isLastBubbleOfMessage
    ? groupReactions(reactions, personaMap, currentUserName)
    : [];

  const spacingClass = isFirstInGroup ? "mt-3.5" : "mt-1";

  const bubbleRadius = isUser
    ? isLastInGroup
      ? "rounded-2xl rounded-br-sm"
      : "rounded-2xl rounded-r-md"
    : isLastInGroup
      ? "rounded-2xl rounded-bl-sm"
      : "rounded-2xl rounded-l-md";

  const bubbleColor = isUser
    ? "bg-emerald-600 text-white shadow-sm"
    : "bg-white text-zinc-900 border border-zinc-200/90 shadow-xs dark:bg-zinc-900 dark:text-zinc-100 dark:border-zinc-800/90";

  const anchorId = isFirstBubbleOfMessage ? `msg-${message.id}` : undefined;

  return (
    <div
      id={anchorId}
      className={`group flex w-full min-w-0 ${spacingClass} ${
        isUser ? "justify-end" : "justify-start"
      } animate-bubble-in ${isHighlighted ? "animate-target-flash" : ""}`}
    >
      {/* Left AI Avatar column (only shown on last bubble in group) */}
      {!isUser && (
        <div className="mr-2 flex w-7 shrink-0 flex-col justify-end">
          {isLastInGroup && senderVisual ? (
            <div
              className="flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold text-zinc-950 shadow-sm select-none"
              style={{ backgroundColor: senderVisual.accentColor }}
              title={senderVisual.displayName}
              aria-hidden="true"
            >
              {senderVisual.initial}
            </div>
          ) : (
            <span className="h-7 w-7" aria-hidden="true" />
          )}
        </div>
      )}

      <div
        className={`relative flex min-w-0 max-w-[82%] flex-col lg:max-w-[min(65%,680px)] ${
          isUser ? "items-end" : "items-start"
        }`}
      >
        <div
          className={`flex min-w-0 max-w-full items-end gap-1.5 ${
            isUser ? "flex-row" : "flex-row-reverse"
          }`}
        >
          {/* Quick reply button: subtle on mobile, crisp on desktop hover */}
          {isFirstBubbleOfMessage && (
            <button
              type="button"
              onClick={() => onReply(message)}
              aria-label="Balas pesan"
              title="Balas"
              className="mb-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-400 opacity-70 transition-opacity hover:bg-zinc-200 hover:text-zinc-800 focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              <CornerUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          {/* Bubble body */}
          <div
            className={`relative min-w-0 max-w-full overflow-hidden px-3 py-2 text-[14.5px] leading-[1.38] break-words [overflow-wrap:anywhere] ${bubbleRadius} ${bubbleColor} ${
              isHighlighted
                ? "ring-2 ring-emerald-400/90 ring-offset-1 ring-offset-zinc-50 dark:ring-offset-zinc-950"
                : ""
            }`}
            data-bubble-index={bubbleIndex}
          >
            {/* AI sender name on first bubble of group */}
            {!isUser && isFirstInGroup && senderVisual && (
              <div
                className="mb-0.5 truncate text-[12px] font-semibold leading-tight"
                style={{ color: senderVisual.accentColor }}
              >
                {senderVisual.displayName}
              </div>
            )}

            {/* Quote reply preview */}
            {isFirstBubbleOfMessage && quotedMessage && (
              <button
                type="button"
                onClick={() => onJumpToMessage(quotedMessage.id)}
                className={`mb-1.5 flex w-full min-w-0 max-w-full flex-col overflow-hidden rounded-lg px-2 py-1 text-left transition-colors ${
                  isUser
                    ? "bg-emerald-700/65 hover:bg-emerald-700/85"
                    : "bg-zinc-100 hover:bg-zinc-200/80 dark:bg-zinc-800/80 dark:hover:bg-zinc-800"
                }`}
                style={{
                  borderLeftWidth: "3px",
                  borderLeftStyle: "solid",
                  borderLeftColor: quotedSenderColor ?? "#10B981",
                }}
              >
                <span
                  className="truncate text-[11px] font-semibold leading-tight"
                  style={{
                    color: isUser
                      ? "#D1FAE5"
                      : quotedSenderColor ?? "#10B981",
                  }}
                >
                  {quotedSenderName ?? "Pesan"}
                </span>
                <span
                  className={`truncate text-[11.5px] leading-snug ${
                    isUser
                      ? "text-emerald-50/90"
                      : "text-zinc-600 dark:text-zinc-300"
                  }`}
                >
                  {truncateQuote(quotedMessage.canonical_text)}
                </span>
              </button>
            )}

            {/* Message text (when a vote card is attached, render concise intro + structured Decision Card) */}
            {!(isLastBubbleOfMessage && voteCard) ? (
              <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                {text}
                {message.isStreaming && (
                  <span
                    aria-label="Sedang mengetik"
                    className="ml-1 inline-block h-3.5 w-1.5 animate-pulse rounded-xs bg-current align-middle opacity-70"
                  />
                )}
              </p>
            ) : (
              <p className="text-[13px] text-zinc-600 dark:text-zinc-300">
                Berikut rekapitulasi suara resmi Direksi untuk Chairman:
              </p>
            )}

            {/* Board Meeting Decision Card */}
            {isLastBubbleOfMessage && voteCard && (
              <BoardDecisionCard voteCard={voteCard} personaMap={personaMap} />
            )}

            {/* Google Maps PlaceCard */}
            {isLastBubbleOfMessage && placeCard && (
              <PlaceCard place={placeCard} />
            )}

            {/* Footer timestamp + delivery checks on last bubble of message */}
            {isLastBubbleOfMessage && (
              <div
                className={`mt-1 flex items-center justify-end gap-1 text-[10px] leading-none select-none ${
                  isUser
                    ? "text-emerald-100/85"
                    : "text-zinc-500 dark:text-zinc-400"
                }`}
              >
                {timeLabel && <span>{timeLabel}</span>}
                {isUser && message.delivery_status === "sending" && (
                  <Clock className="h-3 w-3 opacity-90" aria-label="Mengirim" />
                )}
                {isUser && message.delivery_status === "failed" && (
                  <AlertCircle
                    className="h-3 w-3 text-red-200"
                    aria-label="Gagal terkirim"
                  />
                )}
                {isUser &&
                  (message.delivery_status === "sent" ||
                    !message.delivery_status) && (
                    <Check className="h-3 w-3 opacity-95" aria-label="Terkirim" />
                  )}
              </div>
            )}
          </div>
        </div>

        {/* Reaction pills */}
        {groupedReactions.length > 0 && (
          <div
            className={`relative z-10 -mt-1.5 flex max-w-full flex-wrap gap-1 px-1.5 ${
              isUser ? "justify-end" : "justify-start"
            }`}
          >
            {groupedReactions.map((reaction) => (
              <span
                key={reaction.emoji}
                title={reaction.tooltip}
                aria-label={`Reaksi ${reaction.emoji} oleh ${reaction.tooltip}`}
                className="animate-reaction-pop inline-flex cursor-default items-center gap-1 rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-[11.5px] leading-none text-zinc-800 shadow-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              >
                <span>{reaction.emoji}</span>
                {reaction.count > 1 && (
                  <span className="text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                    {reaction.count}
                  </span>
                )}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
