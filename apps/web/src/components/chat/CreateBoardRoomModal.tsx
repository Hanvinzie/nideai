"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Briefcase, Loader2, Sparkles, X } from "lucide-react";
import type { CreateRoomRequest } from "@app/shared-contracts";

type CreateBoardRoomModalProps = {
  open: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onCreate: (payload: CreateRoomRequest) => Promise<void>;
};

const QUICK_TEMPLATES: ReadonlyArray<{
  label: string;
  name: string;
  agenda: string;
}> = [
  {
    label: "Keputusan Pembelian",
    name: "Rapat Pembelian Gadget",
    agenda: "Membandingkan opsi terbaik sesuai budget, daya tahan, dan ROI",
  },
  {
    label: "Review Ide Bisnis",
    name: "Rapat Evaluasi Ide Bisnis",
    agenda: "Validasi pasar, modal awal, risiko operasional, dan proyeksi profit",
  },
  {
    label: "Evaluasi Karier",
    name: "Rapat Keputusan Karier",
    agenda: "Evaluasi kompensasi, prospek pertumbuhan, risiko, dan work-life balance",
  },
];

export function CreateBoardRoomModal({
  open,
  isSubmitting,
  onClose,
  onCreate,
}: CreateBoardRoomModalProps) {
  const [name, setName] = useState("");
  const [agenda, setAgenda] = useState("");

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

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName || isSubmitting) return;
    await onCreate({
      name: trimmedName,
      agenda: agenda.trim() || undefined,
    });
    setName("");
    setAgenda("");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Buat Ruang Rapat Baru"
    >
      <div className="w-full max-w-md overflow-hidden rounded-t-3xl border border-zinc-200 bg-white shadow-2xl sm:rounded-2xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3.5 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white dark:bg-indigo-500">
              <Briefcase className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Buat Rapat Baru
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Ruang Board Meeting terpisah bersama 8 Direksi AI
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4 px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
        >
          {/* Quick templates */}
          <div>
            <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
              <Sparkles className="h-3 w-3 text-indigo-500" aria-hidden="true" />
              Template cepat
            </p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() => {
                    setName(tpl.name);
                    setAgenda(tpl.agenda);
                  }}
                  className="rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-700 transition-colors hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:border-indigo-500/60 dark:hover:bg-indigo-500/15 dark:hover:text-indigo-300"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="new-board-name"
              className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200"
            >
              Nama Rapat
            </label>
            <input
              id="new-board-name"
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Rapat Strategi Q3 / Beli Laptop Baru"
              className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="new-board-agenda"
              className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200"
            >
              Agenda Awal{" "}
              <span className="font-normal text-zinc-400">(opsional)</span>
            </label>
            <textarea
              id="new-board-agenda"
              rows={2}
              maxLength={500}
              value={agenda}
              onChange={(e) => setAgenda(e.target.value)}
              placeholder="Tuliskan konteks atau tujuan utama rapat ini..."
              className="w-full resize-none rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-zinc-200 px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={!name.trim() || isSubmitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-50 dark:bg-indigo-500 dark:hover:bg-indigo-400"
            >
              {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Buat Rapat</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
