"use client";

import { useEffect, useState, type FormEvent } from "react";
import { LogOut, Send, Wifi, WifiOff } from "lucide-react";
import { useAuthStore } from "@/stores/auth.store";
import { useChatStore } from "@/stores/chat.store";

export function ChatShell() {
  const { user, defaultRoomId, authMode, logout } = useAuthStore();
  const {
    messages,
    typingSpeakers,
    connectionStatus,
    connectRoom,
    disconnectRoom,
    sendMessage,
  } = useChatStore();

  const [draft, setDraft] = useState("");

  useEffect(() => {
    if (!defaultRoomId) {
      return;
    }
    void connectRoom(defaultRoomId);
    return () => {
      disconnectRoom();
    };
  }, [defaultRoomId, connectRoom, disconnectRoom]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.trim() || !user) {
      return;
    }
    sendMessage(draft, user.id);
    setDraft("");
  };

  return (
    <main className="mx-auto flex h-[100dvh] max-w-2xl flex-col overflow-hidden overscroll-none border-x border-zinc-800 bg-zinc-950 text-zinc-100">
      <header className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
        <div>
          <h1 className="text-sm font-semibold">Nideai · Grup Tongkrongan</h1>
          <p className="flex items-center gap-1.5 text-xs text-zinc-400">
            {connectionStatus === "connected" ? (
              <Wifi className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-amber-400" />
            )}
            <span>
              {typingSpeakers.length > 0
                ? `${typingSpeakers.join(", ")} sedang mengetik...`
                : `Status: ${connectionStatus}`}
            </span>
          </p>
        </div>

        {authMode !== "dev_bypass" && (
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-900"
          >
            <LogOut className="h-3.5 w-3.5" />
            Keluar
          </button>
        )}
      </header>

      <section className="flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {messages.length === 0 ? (
          <p className="text-center text-xs text-zinc-500">
            Belum ada pesan. Mulai obrolan di bawah.
          </p>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-xl px-3 py-2 text-sm ${
                msg.sender_type === "user"
                  ? "ml-auto max-w-[80%] bg-emerald-600/20 text-emerald-100"
                  : "mr-auto max-w-[80%] bg-zinc-900 text-zinc-100"
              }`}
            >
              <div className="mb-0.5 text-[11px] font-medium text-zinc-400">
                {msg.sender_type === "user"
                  ? user?.display_name ?? "Kamu"
                  : msg.sender_id}
              </div>
              <div className="space-y-1">
                {msg.display_bubbles.map((bubble, idx) => (
                  <p key={`${msg.id}-${idx}`}>{bubble}</p>
                ))}
              </div>
            </div>
          ))
        )}
      </section>

      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-zinc-800 px-4 py-3"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Ketik pesan..."
          className="flex-1 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-600 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!draft.trim() || !user}
          className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white disabled:opacity-40"
          aria-label="Kirim pesan"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </main>
  );
}
