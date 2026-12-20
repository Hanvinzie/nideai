"use client";

import { Briefcase, MessageCircle, Settings } from "lucide-react";
import type { RoomsStateMap, RoomState } from "@/types/chat";
import type { PersonaVisual } from "./persona-meta";

type RoomListSidebarProps = {
  rooms: RoomsStateMap;
  roomOrder: readonly string[];
  activeRoomId: string | null;
  personas: readonly PersonaVisual[];
  onSelectRoom: (roomId: string) => void;
  onOpenSettings: () => void;
};

function formatRoomTimestamp(room: RoomState): string {
  const lastMsg = room.messages[room.messages.length - 1];
  if (!lastMsg || !Number.isFinite(lastMsg.timestamp)) {
    return "";
  }
  const date = new Date(lastMsg.timestamp);
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (isToday) {
    return date.toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }
  return date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
  });
}

function formatRoomPreview(room: RoomState): { text: string; isActive: boolean } {
  if (room.isProcessing) {
    return {
      text: room.type === "board_meeting" ? "Sedang berdiskusi..." : "Mengetik...",
      isActive: true,
    };
  }
  const lastMsg = room.messages[room.messages.length - 1];
  if (!lastMsg || !lastMsg.content.trim()) {
    return {
      text:
        room.type === "board_meeting"
          ? room.agenda.trim() || "Siap memulai rapat dewan"
          : "Mulai obrolan santai...",
      isActive: false,
    };
  }
  const clean = lastMsg.content.replace(/\s+/g, " ").trim();
  const prefix =
    lastMsg.senderName && lastMsg.senderId !== "system"
      ? `${lastMsg.senderName}: `
      : "";
  return {
    text: `${prefix}${clean}`,
    isActive: false,
  };
}

export function RoomListSidebar({
  rooms,
  roomOrder,
  activeRoomId,
  personas,
  onSelectRoom,
  onOpenSettings,
}: RoomListSidebarProps) {
  return (
    <aside
      aria-label="Daftar Ruang Chat"
      className={`${
        activeRoomId ? "hidden md:flex" : "flex w-full"
      } h-full shrink-0 flex-col overflow-hidden border-r border-zinc-200 bg-white md:w-80 lg:w-96 dark:border-zinc-800 dark:bg-zinc-950`}
    >
      {/* WA / WA Web top bar */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-200 px-4 md:h-16 dark:border-zinc-800">
        <div className="min-w-0">
          <h1 className="truncate text-base font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            Nideai
          </h1>
          <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
            Board Meeting & Tongkrongan paralel
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Pengaturan & Info Grup"
          title="Pengaturan & Info Grup"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
        >
          <Settings className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Room items */}
      <nav className="chat-scroll min-h-0 flex-1 overflow-y-auto">
        {roomOrder.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
            Memuat daftar ruang...
          </div>
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-900">
            {roomOrder.map((roomId) => {
              const room = rooms[roomId];
              if (!room) return null;

              const isSelected = roomId === activeRoomId;
              const isBoard = room.type === "board_meeting";
              const timestamp = formatRoomTimestamp(room);
              const preview = formatRoomPreview(room);

              return (
                <li key={roomId}>
                  <button
                    type="button"
                    onClick={() => onSelectRoom(roomId)}
                    className={`flex w-full min-w-0 items-center gap-3 px-4 py-3.5 text-left transition-colors ${
                      isSelected
                        ? "bg-emerald-500/10 dark:bg-emerald-500/15"
                        : "hover:bg-zinc-50 active:bg-zinc-100 dark:hover:bg-zinc-900/70 dark:active:bg-zinc-900"
                    }`}
                  >
                    {/* Room avatar/icon */}
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full shadow-xs ${
                        isBoard
                          ? "bg-indigo-600 text-white dark:bg-indigo-500"
                          : "bg-emerald-600 text-white dark:bg-emerald-500"
                      }`}
                    >
                      {isBoard ? (
                        <Briefcase className="h-5 w-5" aria-hidden="true" />
                      ) : (
                        <MessageCircle className="h-5 w-5" aria-hidden="true" />
                      )}
                    </div>

                    {/* Title + preview */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[14px] font-semibold text-zinc-900 dark:text-zinc-100">
                          {room.name}
                        </span>
                        {timestamp && (
                          <span
                            className={`shrink-0 text-[11px] ${
                              room.unreadCount > 0
                                ? "font-semibold text-emerald-600 dark:text-emerald-400"
                                : "text-zinc-400 dark:text-zinc-500"
                            }`}
                          >
                            {timestamp}
                          </span>
                        )}
                      </div>

                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <p
                          className={`truncate text-[12.5px] leading-snug ${
                            preview.isActive
                              ? "font-medium text-emerald-600 dark:text-emerald-400"
                              : "text-zinc-500 dark:text-zinc-400"
                          }`}
                        >
                          {preview.text}
                        </p>

                        {room.unreadCount > 0 && (
                          <span
                            aria-label={`${room.unreadCount} pesan belum dibaca`}
                            className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 px-1.5 text-[10.5px] font-bold text-white shadow-xs dark:bg-emerald-500"
                          >
                            {room.unreadCount > 99 ? "99+" : room.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      {/* Footer quick status */}
      <div className="flex shrink-0 items-center justify-between border-t border-zinc-200 bg-zinc-50/70 px-4 py-2.5 text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-400">
        <div className="flex -space-x-1.5" aria-hidden="true">
          {personas.slice(0, 5).map((p) => (
            <span
              key={p.id}
              className="flex h-5 w-5 items-center justify-center rounded-full border border-white text-[9px] font-bold text-zinc-950 dark:border-zinc-950"
              style={{ backgroundColor: p.accentColor }}
            >
              {p.initial}
            </span>
          ))}
        </div>
        <span className="truncate">Board (8 AI) · Tongkrongan (5 AI)</span>
      </div>
    </aside>
  );
}
