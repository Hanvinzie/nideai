"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  Brain,
  Briefcase,
  Check,
  ChevronRight,
  Loader2,
  MessageCircle,
  Pencil,
  RotateCcw,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { RoomType } from "@app/shared-contracts";
import type { PersonaVisual } from "./persona-meta";

type GroupInfoDrawerProps = {
  open: boolean;
  onClose: () => void;
  roomTitle: string;
  roomType: RoomType;
  personas: readonly PersonaVisual[];
  canDelete?: boolean;
  isManagingRoom?: boolean;
  onOpenMembers: () => void;
  onOpenMemory?: () => void;
  onRenameRoom?: (name: string) => Promise<boolean>;
  onResetRoom?: () => Promise<boolean>;
  onDeleteRoom?: () => Promise<boolean>;
};

export function GroupInfoDrawer({
  open,
  onClose,
  roomTitle,
  roomType,
  personas,
  canDelete = false,
  isManagingRoom = false,
  onOpenMembers,
  onOpenMemory,
  onRenameRoom,
  onResetRoom,
  onDeleteRoom,
}: GroupInfoDrawerProps) {
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(roomTitle);
  const [confirmAction, setConfirmAction] = useState<"reset" | "delete" | null>(
    null,
  );

  useEffect(() => {
    setNameDraft(roomTitle);
    setIsEditingName(false);
    setConfirmAction(null);
  }, [roomTitle, open]);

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

  if (!open) {
    return null;
  }

  const isBoard = roomType === "board_meeting";

  const handleRenameSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = nameDraft.trim();
    if (!cleaned || !onRenameRoom) return;
    const ok = await onRenameRoom(cleaned);
    if (ok) {
      setIsEditingName(false);
    }
  };

  const handleConfirmReset = async () => {
    if (!onResetRoom) return;
    const ok = await onResetRoom();
    if (ok) {
      setConfirmAction(null);
      onClose();
    }
  };

  const handleConfirmDelete = async () => {
    if (!onDeleteRoom) return;
    const ok = await onDeleteRoom();
    if (ok) {
      setConfirmAction(null);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-stretch sm:justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Info Grup"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup"
        className="animate-fade-in fixed inset-0 bg-black/45 backdrop-blur-[2px]"
      />

      <aside className="animate-drawer-in relative z-10 flex max-h-[82dvh] w-full max-w-[100vw] flex-col overflow-hidden rounded-t-3xl border border-zinc-200 bg-white text-zinc-900 shadow-2xl sm:h-full sm:max-h-none sm:max-w-xs sm:rounded-none sm:rounded-l-2xl dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3.5 dark:border-zinc-800">
          <h2 className="truncate text-sm font-semibold">
            {isBoard ? "Info Rapat" : "Info Grup"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup info grup"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="chat-scroll flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {/* Group header + optional inline rename for Board Meeting */}
          <div className="flex flex-col items-center gap-2.5 text-center">
            <div
              className={`flex h-16 w-16 items-center justify-center rounded-full text-white shadow-sm ${
                isBoard
                  ? "bg-indigo-600 dark:bg-indigo-500"
                  : "bg-emerald-600 dark:bg-emerald-500"
              }`}
            >
              {isBoard ? (
                <Briefcase className="h-7 w-7" aria-hidden="true" />
              ) : (
                <MessageCircle className="h-7 w-7" aria-hidden="true" />
              )}
            </div>

            {isBoard && isEditingName ? (
              <form
                onSubmit={(e) => void handleRenameSubmit(e)}
                className="flex w-full items-center gap-1.5"
              >
                <input
                  type="text"
                  maxLength={100}
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  autoFocus
                  className="min-w-0 flex-1 rounded-lg border border-indigo-400 bg-white px-2.5 py-1.5 text-center text-sm font-semibold text-zinc-900 focus:outline-none dark:bg-zinc-950 dark:text-zinc-100"
                />
                <button
                  type="submit"
                  disabled={!nameDraft.trim() || isManagingRoom}
                  aria-label="Simpan nama rapat"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {isManagingRoom ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(roomTitle);
                    setIsEditingName(false);
                  }}
                  aria-label="Batal ubah nama"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </form>
            ) : (
              <div className="max-w-full">
                <div className="flex items-center justify-center gap-1.5">
                  <h3 className="truncate text-base font-semibold text-zinc-900 dark:text-zinc-100">
                    {roomTitle}
                  </h3>
                  {isBoard && onRenameRoom && (
                    <button
                      type="button"
                      onClick={() => setIsEditingName(true)}
                      aria-label="Ubah nama rapat"
                      title="Ubah nama rapat"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  {personas.length} anggota
                </p>
              </div>
            )}
          </div>

          {/* Link to Members Drawer */}
          <button
            type="button"
            onClick={onOpenMembers}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 text-left transition-colors hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950/50 dark:hover:bg-zinc-800/70"
          >
            <div className="flex items-center gap-2.5">
              <Users
                className="h-4 w-4 text-zinc-500 dark:text-zinc-400"
                aria-hidden="true"
              />
              <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                Lihat Anggota
              </span>
            </div>
            <div className="flex items-center gap-1">
              <div className="flex -space-x-1.5" aria-hidden="true">
                {personas.slice(0, 4).map((p) => (
                  <span
                    key={p.id}
                    className="flex h-5 w-5 items-center justify-center rounded-full border border-white text-[9px] font-bold text-zinc-950 dark:border-zinc-900"
                    style={{ backgroundColor: p.accentColor }}
                  >
                    {p.initial}
                  </span>
                ))}
              </div>
              <ChevronRight className="h-4 w-4 text-zinc-400" aria-hidden="true" />
            </div>
          </button>

          {/* AI Memory Viewer / Editor (Tongkrongan) */}
          {!isBoard && onOpenMemory && (
            <button
              type="button"
              onClick={onOpenMemory}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3.5 py-3 text-left transition-colors hover:bg-emerald-500/14 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/18"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <Brain
                  className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                    Memori AI
                  </span>
                  <span className="block truncate text-[10.5px] text-zinc-500 dark:text-zinc-400">
                    Lihat & edit yang mereka ingat
                  </span>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            </button>
          )}

          {/* Room Management Controls */}
          <div className="mt-auto space-y-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            {onResetRoom && (
              confirmAction === "reset" ? (
                <div className="space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3">
                  <p className="text-xs font-medium text-amber-900 dark:text-amber-200">
                    {isBoard
                      ? "Bersihkan seluruh pesan, agenda, dan timer rapat ini?"
                      : "Bersihkan seluruh riwayat obrolan di grup ini?"}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleConfirmReset()}
                      disabled={isManagingRoom}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-amber-600 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
                    >
                      {isManagingRoom && (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      )}
                      <span>Ya, Bersihkan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmAction(null)}
                      className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmAction("reset")}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 py-2.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {isBoard ? "Mulai Ulang Rapat" : "Bersihkan Obrolan"}
                  </span>
                </button>
              )
            )}

            {isBoard && canDelete && onDeleteRoom && (
              confirmAction === "delete" ? (
                <div className="space-y-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3">
                  <p className="text-xs font-medium text-rose-900 dark:text-rose-200">
                    Hapus ruang rapat &ldquo;{roomTitle}&rdquo; secara permanen?
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleConfirmDelete()}
                      disabled={isManagingRoom}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-rose-600 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                    >
                      {isManagingRoom && (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      )}
                      <span>Ya, Hapus</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmAction(null)}
                      className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmAction("delete")}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50/70 py-2.5 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-100 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-400 dark:hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Hapus Ruang Rapat</span>
                </button>
              )
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
