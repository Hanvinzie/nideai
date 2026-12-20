"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  Loader2,
  LogOut,
  MapPin,
  MapPinOff,
  ShieldCheck,
  X,
} from "lucide-react";
import type { AnySpeakerId, AuthMode, UserPublic } from "@app/shared-contracts";
import type { PersonaVisual } from "./persona-meta";

export type GroupInfoPanelProps = {
  roomTitle?: string;
  personas: readonly PersonaVisual[];
  typingSpeakers?: readonly AnySpeakerId[];
  user: UserPublic | null;
  authMode: AuthMode | null;
  locationEnabled: boolean;
  isSyncingLocation: boolean;
  lastLocationGeohash: string | null;
  onToggleLocation: () => void;
  isAuthenticating: boolean;
  authError: string | null;
  onClaimGuest: (payload: {
    email: string;
    password: string;
    display_name?: string;
  }) => Promise<void>;
  onLogout: () => Promise<void>;
  idPrefix?: string;
};

type GroupInfoDrawerProps = GroupInfoPanelProps & {
  open: boolean;
  onClose: () => void;
};

export function GroupInfoPanelContent({
  roomTitle = "Info Grup",
  personas,
  typingSpeakers = [],
  user,
  authMode,
  locationEnabled,
  isSyncingLocation,
  lastLocationGeohash,
  onToggleLocation,
  isAuthenticating,
  authError,
  onClaimGuest,
  onLogout,
  idPrefix = "drawer",
}: GroupInfoPanelProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState(user?.display_name ?? "");
  const [claimSuccess, setClaimSuccess] = useState(false);

  useEffect(() => {
    if (user?.display_name) {
      setDisplayName(user.display_name);
    }
  }, [user?.display_name]);

  const isGuest = user?.account_type === "guest";
  const typingSet = new Set<string>(typingSpeakers);

  const handleClaimSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setClaimSuccess(false);
    try {
      await onClaimGuest({
        email: email.trim(),
        password,
        display_name: displayName.trim() || undefined,
      });
      setClaimSuccess(true);
      setEmail("");
      setPassword("");
    } catch {
      // Error surfaced via authError prop
    }
  };

  return (
    <div className="chat-scroll min-w-0 flex-1 space-y-5 overflow-x-hidden overflow-y-auto px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      {/* Location Status */}
      <section className="rounded-2xl border border-zinc-200 bg-zinc-50 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/70">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <div
              className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                locationEnabled
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                  : "bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
              }`}
            >
              {locationEnabled ? (
                <MapPin className="h-4 w-4" aria-hidden="true" />
              ) : (
                <MapPinOff className="h-4 w-4" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold">Berbagi Lokasi Pasif</p>
              <p className="mt-0.5 break-words text-[11.5px] leading-snug text-zinc-600 dark:text-zinc-400">
                {locationEnabled
                  ? `Aktif${lastLocationGeohash ? ` (area ${lastLocationGeohash})` : ""}`
                  : "Nonaktif — nyalakan agar rekomendasi makan lebih relevan"}
              </p>
              {locationEnabled && (
                <p className="mt-1 text-[10.5px] text-zinc-500/90 dark:text-zinc-400/80">
                  Data cuaca: BMKG
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleLocation}
            disabled={isSyncingLocation}
            className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors disabled:opacity-60 ${
              locationEnabled
                ? "bg-zinc-200 text-zinc-800 hover:bg-zinc-300 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                : "bg-emerald-600 text-white hover:bg-emerald-500"
            }`}
          >
            {isSyncingLocation ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : locationEnabled ? (
              "Matikan"
            ) : (
              "Aktifkan"
            )}
          </button>
        </div>
      </section>

      {/* 5 AI Personas */}
      <section className="min-w-0">
        <h3 className="mb-2.5 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase dark:text-zinc-400">
          Anggota Grup ({personas.length})
        </h3>
        <ul className="space-y-2">
          {personas.map((persona) => {
            const isPersonaTyping = typingSet.has(persona.id);
            return (
              <li
                key={persona.id}
                className="flex min-w-0 items-start gap-3 rounded-2xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/60"
              >
                <div className="relative shrink-0">
                  <div
                    className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold text-zinc-950 shadow-xs"
                    style={{ backgroundColor: persona.accentColor }}
                  >
                    {persona.initial}
                  </div>
                  <span
                    className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-zinc-50 dark:border-zinc-900 ${
                      isPersonaTyping ? "bg-emerald-400" : "bg-emerald-500/80"
                    }`}
                    aria-hidden="true"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <span
                      className="truncate text-[13px] font-semibold leading-tight"
                      style={{ color: persona.accentColor }}
                    >
                      {persona.displayName}
                    </span>
                    {isPersonaTyping && (
                      <span className="shrink-0 text-[10.5px] font-medium text-emerald-600 dark:text-emerald-400">
                        mengetik...
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-[11.5px] font-medium text-zinc-700 dark:text-zinc-300">
                    {persona.roleLabel}
                  </p>
                  <p className="mt-0.5 break-words text-[11.5px] leading-snug text-zinc-500 dark:text-zinc-400">
                    {persona.bio}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Save Account / Claim Guest form */}
      {isGuest && (
        <section
          id={`${idPrefix}-claim-guest-section`}
          className="min-w-0 rounded-2xl border border-emerald-500/35 bg-emerald-500/5 p-3.5 dark:bg-emerald-500/10"
        >
          <div className="mb-2.5 flex items-center gap-2">
            <ShieldCheck
              className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
              aria-hidden="true"
            />
            <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Simpan Akun
            </h3>
          </div>
          <p className="mb-3 text-[11.5px] leading-snug text-zinc-600 dark:text-zinc-300">
            Ubah sesi tamu menjadi akun permanen agar seluruh riwayat obrolan
            tetap tersimpan aman.
          </p>

          <form onSubmit={handleClaimSubmit} className="space-y-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                Nama Panggilan
              </label>
              <input
                type="text"
                maxLength={60}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Nama kamu"
                className="w-full min-w-0 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="kamu@email.com"
                className="w-full min-w-0 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                Password (min. 8 karakter)
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full min-w-0 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-600"
              />
            </div>

            {authError && (
              <p className="break-words rounded-lg bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-600 dark:text-red-400">
                {authError}
              </p>
            )}

            {claimSuccess && (
              <p className="flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Akun berhasil disimpan!</span>
              </p>
            )}

            <button
              type="submit"
              disabled={isAuthenticating}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
            >
              {isAuthenticating && (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              )}
              <span>Simpan Akun</span>
            </button>
          </form>
        </section>
      )}

      {/* Account & Logout */}
      <section className="min-w-0 border-t border-zinc-200 pt-4 dark:border-zinc-800">
        {user && (
          <div className="mb-3 flex min-w-0 items-center justify-between gap-2 text-xs">
            <span className="shrink-0 text-zinc-500 dark:text-zinc-400">
              Masuk sebagai
            </span>
            <span className="truncate font-semibold text-zinc-800 dark:text-zinc-200">
              {user.display_name}
              {isGuest ? " (Tamu)" : ""}
            </span>
          </div>
        )}

        {authMode !== "dev_bypass" && (
          <button
            type="button"
            onClick={() => void onLogout()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-white py-2.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-red-400 dark:hover:bg-red-950/40"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Keluar dari Akun</span>
          </button>
        )}
      </section>
    </div>
  );
}

export function GroupInfoDrawer({
  open,
  onClose,
  ...panelProps
}: GroupInfoDrawerProps) {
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-stretch sm:justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Info Grup Tongkrongan"
    >
      {/* Backdrop */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup panel"
        className="animate-fade-in fixed inset-0 bg-black/55 backdrop-blur-[2px]"
      />

      {/* Mobile Drawer / Sheet */}
      <aside className="animate-drawer-in relative z-10 flex max-h-[88dvh] w-full max-w-[100vw] flex-col overflow-hidden rounded-t-3xl border border-zinc-200 bg-white text-zinc-900 shadow-2xl sm:h-full sm:max-h-none sm:max-w-sm sm:rounded-none sm:rounded-l-2xl dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3.5 dark:border-zinc-800">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold">Info Grup</h2>
            <p className="truncate text-[11.5px] text-zinc-500 dark:text-zinc-400">
              {panelProps.roomTitle ?? "Grup Tongkrongan"} · {panelProps.personas.length} anggota AI
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup info grup"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <GroupInfoPanelContent {...panelProps} idPrefix="drawer" />
      </aside>
    </div>
  );
}
