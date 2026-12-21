"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  Brain,
  CalendarClock,
  Check,
  Heart,
  Loader2,
  MessageSquareText,
  Plus,
  Sparkles,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import type {
  MemoryFacts,
  RoomMemoryResponse,
  UpdateRoomMemoryRequest,
} from "@app/shared-contracts";

type FactCategoryKey = keyof MemoryFacts;

const FACT_CATEGORIES: ReadonlyArray<{
  key: FactCategoryKey;
  label: string;
  placeholder: string;
  icon: typeof Heart;
  chipClass: string;
}> = [
  {
    key: "preferences",
    label: "Preferensi & Selera",
    placeholder: "Contoh: Suka pedas, nggak suka manis...",
    icon: Heart,
    chipClass:
      "border-emerald-500/25 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  },
  {
    key: "personal_notes",
    label: "Catatan Personal",
    placeholder: "Contoh: Panggil aku Vin, kerja remote...",
    icon: UserRound,
    chipClass:
      "border-indigo-500/25 bg-indigo-500/10 text-indigo-800 dark:text-indigo-300",
  },
  {
    key: "recent_concerns",
    label: "Pikiran & Topik Terkini",
    placeholder: "Contoh: Lagi ngejar deadline proyek...",
    icon: Sparkles,
    chipClass:
      "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  },
  {
    key: "timeline_events",
    label: "Jadwal & Cerita",
    placeholder: "Contoh: Rencana liburan ke Bandung minggu depan...",
    icon: CalendarClock,
    chipClass:
      "border-sky-500/25 bg-sky-500/10 text-sky-800 dark:text-sky-300",
  },
];

const EMPTY_FACTS: MemoryFacts = {
  preferences: [],
  recent_concerns: [],
  personal_notes: [],
  timeline_events: [],
};

type MemoryEditorModalProps = {
  open: boolean;
  roomTitle: string;
  memory: RoomMemoryResponse | null;
  isLoading: boolean;
  isSaving: boolean;
  onClose: () => void;
  onLoad: () => Promise<RoomMemoryResponse | null>;
  onSave: (
    payload: UpdateRoomMemoryRequest,
  ) => Promise<RoomMemoryResponse | null>;
  onClear: () => Promise<boolean>;
};

export function MemoryEditorModal({
  open,
  roomTitle,
  memory,
  isLoading,
  isSaving,
  onClose,
  onLoad,
  onSave,
  onClear,
}: MemoryEditorModalProps) {
  const [summaryDraft, setSummaryDraft] = useState("");
  const [factsDraft, setFactsDraft] = useState<MemoryFacts>(EMPTY_FACTS);
  const [newFactInputs, setNewFactInputs] = useState<
    Record<FactCategoryKey, string>
  >({
    preferences: "",
    recent_concerns: "",
    personal_notes: "",
    timeline_events: "",
  });
  const [isDirty, setIsDirty] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSavedNotice(false);
    setConfirmClear(false);
    setIsDirty(false);
    void onLoad();
  }, [open, onLoad]);

  useEffect(() => {
    if (!memory || isDirty) return;
    setSummaryDraft(memory.summary_text);
    setFactsDraft({
      preferences: [...memory.user_facts.preferences],
      recent_concerns: [...memory.user_facts.recent_concerns],
      personal_notes: [...memory.user_facts.personal_notes],
      timeline_events: [...memory.user_facts.timeline_events],
    });
  }, [memory, isDirty]);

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

  useEffect(() => {
    if (!savedNotice) return;
    const timer = setTimeout(() => setSavedNotice(false), 1800);
    return () => clearTimeout(timer);
  }, [savedNotice]);

  if (!open) {
    return null;
  }

  const handleAddFact = (key: FactCategoryKey, event: FormEvent) => {
    event.preventDefault();
    const raw = newFactInputs[key].trim().slice(0, 200);
    if (!raw) return;
    const existing = factsDraft[key];
    if (
      existing.length >= 20 ||
      existing.some((item) => item.toLowerCase() === raw.toLowerCase())
    ) {
      setNewFactInputs((prev) => ({ ...prev, [key]: "" }));
      return;
    }
    setFactsDraft((prev) => ({
      ...prev,
      [key]: [...prev[key], raw],
    }));
    setNewFactInputs((prev) => ({ ...prev, [key]: "" }));
    setIsDirty(true);
  };

  const handleRemoveFact = (key: FactCategoryKey, index: number) => {
    setFactsDraft((prev) => ({
      ...prev,
      [key]: prev[key].filter((_, idx) => idx !== index),
    }));
    setIsDirty(true);
  };

  const handleSave = async () => {
    const res = await onSave({
      summary_text: summaryDraft.trim(),
      user_facts: factsDraft,
    });
    if (res) {
      setIsDirty(false);
      setSavedNotice(true);
    }
  };

  const handleConfirmClear = async () => {
    const ok = await onClear();
    if (ok) {
      setSummaryDraft("");
      setFactsDraft(EMPTY_FACTS);
      setIsDirty(false);
      setConfirmClear(false);
      setSavedNotice(true);
    }
  };

  const totalFacts =
    factsDraft.preferences.length +
    factsDraft.personal_notes.length +
    factsDraft.recent_concerns.length +
    factsDraft.timeline_events.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Memori AI"
    >
      <div className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-zinc-200 bg-white shadow-2xl sm:rounded-2xl dark:border-zinc-800 dark:bg-zinc-900">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3.5 dark:border-zinc-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400">
              <Brain className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Yang Mereka Ingat Tentangmu
              </h3>
              <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                {roomTitle} · {totalFacts} fakta tersimpan
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup memori AI"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="chat-scroll min-h-[260px] flex-1 space-y-5 overflow-y-auto px-4 py-4 dark:bg-zinc-950/35">
          {isLoading && !memory ? (
            <div className="flex h-48 items-center justify-center gap-2 text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
              <span>Memuat memori grup...</span>
            </div>
          ) : (
            <>
              <p className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-[12px] leading-relaxed text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-300">
                Daftar di bawah adalah catatan yang diingat 5 teman AI agar
                obrolan terasa nyambung. Kamu bebas menambah, mengoreksi, atau
                menghapus kapan saja.
              </p>

              {/* Fact categories */}
              <div className="space-y-4">
                {FACT_CATEGORIES.map((cat) => {
                  const Icon = cat.icon;
                  const items = factsDraft[cat.key];
                  return (
                    <section key={cat.key} className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                          <Icon className="h-3.5 w-3.5 text-zinc-500" />
                          <span>{cat.label}</span>
                        </div>
                        <span className="text-[10.5px] text-zinc-400">
                          {items.length}/20
                        </span>
                      </div>

                      {items.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {items.map((fact, idx) => (
                            <span
                              key={`${cat.key}-${idx}`}
                              className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium ${cat.chipClass}`}
                            >
                              <span className="break-words">{fact}</span>
                              <button
                                type="button"
                                onClick={() => handleRemoveFact(cat.key, idx)}
                                aria-label={`Hapus ${fact}`}
                                className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full opacity-70 transition-opacity hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/15"
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11.5px] text-zinc-400">
                          Belum ada catatan di kategori ini.
                        </p>
                      )}

                      {items.length < 20 && (
                        <form
                          onSubmit={(e) => handleAddFact(cat.key, e)}
                          className="flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            maxLength={200}
                            value={newFactInputs[cat.key]}
                            onChange={(e) =>
                              setNewFactInputs((prev) => ({
                                ...prev,
                                [cat.key]: e.target.value,
                              }))
                            }
                            placeholder={cat.placeholder}
                            className="min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                          />
                          <button
                            type="submit"
                            disabled={!newFactInputs[cat.key].trim()}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Tambah</span>
                          </button>
                        </form>
                      )}
                    </section>
                  );
                })}
              </div>

              {/* Rolling summary editor */}
              <section className="space-y-1.5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <label
                  htmlFor="memory-summary-textarea"
                  className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                >
                  <MessageSquareText className="h-3.5 w-3.5 text-zinc-500" />
                  <span>Ringkasan Obrolan Otomatis</span>
                </label>
                <textarea
                  id="memory-summary-textarea"
                  rows={4}
                  maxLength={4000}
                  value={summaryDraft}
                  onChange={(e) => {
                    setSummaryDraft(e.target.value);
                    setIsDirty(true);
                  }}
                  placeholder="Ringkasan akan terisi otomatis setiap beberapa pesan, atau kamu bisa menulis konteks manual di sini."
                  className="w-full resize-y rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs leading-relaxed text-zinc-800 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                />
              </section>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-zinc-800">
          {confirmClear ? (
            <div className="flex items-center gap-1.5">
              <span className="text-[11.5px] font-medium text-rose-600 dark:text-rose-400">
                Lupakan semua?
              </span>
              <button
                type="button"
                onClick={() => void handleConfirmClear()}
                disabled={isSaving}
                className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                Ya
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Batal
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={isSaving || (totalFacts === 0 && !summaryDraft.trim())}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-40 dark:border-rose-500/25 dark:text-rose-400 dark:hover:bg-rose-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Lupakan Semua</span>
            </button>
          )}

          <div className="flex items-center gap-2">
            {savedNotice && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                <Check className="h-3.5 w-3.5" />
                Tersimpan
              </span>
            )}
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={isSaving || !isDirty}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-500 disabled:opacity-45 dark:bg-emerald-500 dark:hover:bg-emerald-400"
            >
              {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Simpan Memori</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
