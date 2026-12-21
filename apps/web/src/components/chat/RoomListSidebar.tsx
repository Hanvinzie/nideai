"use client";

import { Briefcase, MessageCircle, Plus, Settings } from "lucide-react";
import type { RoomsStateMap, RoomState } from "@/types/chat";

type RoomListSidebarProps = {
  rooms: RoomsStateMap;
  roomOrder: readonly string[];
  activeRoomId: string | null;
  onSelectRoom: (roomId: string) => void;
  onCreateBoardRoom: () => void;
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
      text: room.type === "board_meeting" ? "Mulai diskusi" : "Mulai obrolan",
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
  onSelectRoom,
  onCreateBoardRoom,
  onOpenSettings,
}: RoomListSidebarProps) {
  return (
    <aside
      aria-label="Daftar Chat"
      className={`${
        activeRoomId ? "hidden md:flex" : "flex w-full"
      } h-full shrink-0 flex-col overflow-hidden border-r border-zinc-200 bg-white md:w-80 lg:w-96 dark:border-zinc-800 dark:bg-zinc-950`}
    >
      {/* WA / WA Web top bar */}
      <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-zinc-200 px-4 md:h-16 dark:border-zinc-800">
        <h1 className="truncate text-base font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
          Nideai
        </h1>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onCreateBoardRoom}
            aria-label="Buat rapat baru"
            title="Buat ruang Board Meeting baru"
            className="inline-flex h-8 items-center gap-1 rounded-full bg-indigo-600/12 px-2.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-600/20 dark:bg-indigo-500/18 dark:text-indigo-300 dark:hover:bg-indigo-500/28"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Rapat Baru</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Pengaturan"
            title="Pengaturan"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Room items — always show both groups even when conversations are empty */}
      <nav className="chat-scroll min-h-0 flex-1 overflow-y-auto">
        {roomOrder.length === 0 ? (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-900">
            {[
              { name: "Board Meeting", isBoard: true, preview: "Mulai diskusi" },
              { name: "Grup Tongkrongan", isBoard: false, preview: "Mulai obrolan" },
            ].map((item) => (
              <li key={item.name} className="flex items-center gap-3 px-4 py-3.5 opacity-60">
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white ${
                    item.isBoard
                      ? "bg-indigo-600 dark:bg-indigo-500"
                      : "bg-emerald-600 dark:bg-emerald-500"
                  }`}
                >
                  {item.isBoard ? (
                    <Briefcase className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <MessageCircle className="h-5 w-5" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold text-zinc-900 dark:text-zinc-100">
                    {item.name}
                  </p>
                  <p className="mt-0.5 truncate text-[12.5px] text-zinc-500 dark:text-zinc-400">
                    {item.preview}
                  </p>
                </div>
              </li>
            ))}
          </ul>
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
                      className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full shadow-xs ${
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
                      {isBoard && room.timerRunning && (
                        <span
                          aria-label="Rapat berlangsung"
                          className="absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-white dark:ring-zinc-950"
                        />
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
    </aside>
  );
}
