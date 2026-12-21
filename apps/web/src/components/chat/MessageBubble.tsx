"use client";

import { useState } from "react";
import {
  AlertCircle,
  Check,
  Clock,
  CornerUpLeft,
  FileText,
  SmilePlus,
  X,
} from "lucide-react";
import type {
  BoardVoteCard,
  MessageAttachment,
  PlaceCard as PlaceCardType,
  Reaction,
} from "@app/shared-contracts";
import { formatFileSize } from "@/lib/attachment-utils";
import type { ChatMessageItem } from "@/stores/chat.store";
import { BoardDecisionCard } from "./BoardDecisionCard";
import { PlaceCard } from "./PlaceCard";
import {
  formatClockTime,
  truncateQuote,
  type PersonaVisual,
} from "./persona-meta";

const QUICK_REACTIONS = ["👍", "❤️", "😂", "🔥", "😮", "🙏"] as const;

export type GroupedReaction = {
  emoji: string;
  count: number;
  tooltip: string;
  reactedByUser: boolean;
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
  attachment?: MessageAttachment | null;
  reactions: readonly Reaction[];
  personaMap: ReadonlyMap<string, PersonaVisual>;
  isHighlighted: boolean;
  onReply: (message: ChatMessageItem) => void;
  onToggleReaction?: (messageId: string, emoji: string) => void;
  onJumpToMessage: (messageId: string) => void;
};

function groupReactions(
  reactions: readonly Reaction[],
  personaMap: ReadonlyMap<string, PersonaVisual>,
  currentUserName: string,
): GroupedReaction[] {
  const byEmoji = new Map<string, { names: string[]; reactedByUser: boolean }>();
  for (const r of reactions) {
    const isUserReact = r.speaker_id === "user";
    const speakerName = isUserReact
      ? currentUserName
      : personaMap.get(r.speaker_id)?.displayName ??
        r.speaker_id.replace(/^ai_/, "");
    const existing = byEmoji.get(r.emoji);
    if (existing) {
      if (!existing.names.includes(speakerName)) {
        existing.names.push(speakerName);
      }
      if (isUserReact) {
        existing.reactedByUser = true;
      }
    } else {
      byEmoji.set(r.emoji, {
        names: [speakerName],
        reactedByUser: isUserReact,
      });
    }
  }

  return Array.from(byEmoji.entries()).map(([emoji, data]) => ({
    emoji,
    count: data.names.length,
    tooltip: data.names.join(", "),
    reactedByUser: data.reactedByUser,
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
  attachment = null,
  reactions,
  personaMap,
  isHighlighted,
  onReply,
  onToggleReaction,
  onJumpToMessage,
}: MessageBubbleProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const isUser = message.sender_type === "user";
  const timeLabel = formatClockTime(message.created_at);
  const groupedReactions = isLastBubbleOfMessage
    ? groupReactions(reactions, personaMap, currentUserName)
    : [];
  const canReact =
    Boolean(onToggleReaction) &&
    isFirstBubbleOfMessage &&
    message.delivery_status !== "sending";
  const isAttachmentOnlyPlaceholder =
    Boolean(attachment) && text === `[Lampiran: ${attachment?.file_name}]`;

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
          {/* Quick actions: reply + emoji reaction picker */}
          {isFirstBubbleOfMessage && (
            <div className="relative mb-1 flex shrink-0 items-center gap-0.5">
              {canReact && (
                <button
                  type="button"
                  onClick={() => setPickerOpen((prev) => !prev)}
                  aria-label="Kirim reaksi emoji"
                  title="Reaksi"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-400 opacity-70 transition-opacity hover:bg-zinc-200 hover:text-zinc-800 focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                >
                  <SmilePlus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onReply(message)}
                aria-label="Balas pesan"
                title="Balas"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-zinc-400 opacity-70 transition-opacity hover:bg-zinc-200 hover:text-zinc-800 focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <CornerUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              {pickerOpen && onToggleReaction && (
                <div
                  role="menu"
                  aria-label="Pilih reaksi emoji"
                  className={`animate-reaction-pop absolute bottom-8 z-30 flex items-center gap-0.5 rounded-full border border-zinc-200 bg-white px-1.5 py-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900 ${
                    isUser ? "right-0" : "left-0"
                  }`}
                >
                  {QUICK_REACTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        onToggleReaction(message.id, emoji);
                        setPickerOpen(false);
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-base transition-transform hover:scale-125 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
            </div>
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

            {/* Attachment rendering (Image thumbnail or Document card) */}
            {isFirstBubbleOfMessage && attachment && (
              <div className={isAttachmentOnlyPlaceholder ? "" : "mb-1.5"}>
                {attachment.kind === "image" && attachment.preview_data_url ? (
                  <button
                    type="button"
                    onClick={() => setLightboxOpen(true)}
                    className="block overflow-hidden rounded-xl border border-black/10 transition-opacity hover:opacity-95"
                    aria-label={`Perbesar gambar ${attachment.file_name}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={attachment.preview_data_url}
                      alt={attachment.file_name}
                      className="max-h-56 w-auto max-w-[260px] object-cover"
                    />
                  </button>
                ) : (
                  <div
                    className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 ${
                      isUser
                        ? "bg-emerald-700/55 text-white"
                        : "border border-zinc-200 bg-zinc-50 text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800/70 dark:text-zinc-100"
                    }`}
                  >
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                        isUser
                          ? "bg-white/20"
                          : "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400"
                      }`}
                    >
                      <FileText className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold">
                        {attachment.file_name}
                      </p>
                      <p
                        className={`text-[10.5px] ${
                          isUser ? "text-emerald-100/80" : "text-zinc-500 dark:text-zinc-400"
                        }`}
                      >
                        {formatFileSize(attachment.size_bytes)}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Message text (when a vote card is attached, render concise intro + structured Decision Card) */}
            {isAttachmentOnlyPlaceholder ? null : !(isLastBubbleOfMessage && voteCard) ? (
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

        {/* Reaction pills (clickable to toggle user reaction) */}
        {groupedReactions.length > 0 && (
          <div
            className={`relative z-10 -mt-1.5 flex max-w-full flex-wrap gap-1 px-1.5 ${
              isUser ? "justify-end" : "justify-start"
            }`}
          >
            {groupedReactions.map((reaction) => (
              <button
                key={reaction.emoji}
                type="button"
                disabled={!onToggleReaction || message.delivery_status === "sending"}
                onClick={() => onToggleReaction?.(message.id, reaction.emoji)}
                title={`${reaction.tooltip} (klik untuk ubah reaksi)`}
                aria-label={`Reaksi ${reaction.emoji} oleh ${reaction.tooltip}`}
                className={`animate-reaction-pop inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11.5px] leading-none shadow-sm transition-transform hover:scale-105 ${
                  reaction.reactedByUser
                    ? "border-emerald-500/50 bg-emerald-50 text-emerald-800 dark:border-emerald-400/50 dark:bg-emerald-950/70 dark:text-emerald-200"
                    : "border-zinc-200 bg-white text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                }`}
              >
                <span>{reaction.emoji}</span>
                {reaction.count > 1 && (
                  <span className="text-[10px] font-medium opacity-80">
                    {reaction.count}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Image Lightbox Modal */}
      {lightboxOpen && attachment?.preview_data_url && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={attachment.file_name}
          onClick={() => setLightboxOpen(false)}
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            aria-label="Tutup gambar"
            className="absolute top-4 right-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={attachment.preview_data_url}
            alt={attachment.file_name}
            className="max-h-[88dvh] max-w-[92vw] rounded-2xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
