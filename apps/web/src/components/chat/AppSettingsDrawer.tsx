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
import type { AuthMode, UserPublic } from "@app/shared-contracts";

type AppSettingsDrawerProps = {
  open: boolean;
  onClose: () => void;
  user: UserPublic | null;
  authMode: AuthMode | null;
  locationEnabled: boolean;
  isSyncingLocation: boolean;
  onToggleLocation: () => void;
  isAuthenticating: boolean;
  authError: string | null;
  onClaimGuest: (payload: {
    email: string;
    password: string;
    display_name?: string;
  }) => Promise<void>;
  onLogout: () => Promise<void>;
};

export function AppSettingsDrawer({
  open,
  onClose,
  user,
  authMode,
  locationEnabled,
  isSyncingLocation,
  onToggleLocation,
  isAuthenticating,
  authError,
  onClaimGuest,
  onLogout,
}: AppSettingsDrawerProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState(user?.display_name ?? "");
  const [claimSuccess, setClaimSuccess] = useState(false);

  useEffect(() => {
    if (user?.display_name) {
      setDisplayName(user.display_name);
    }
  }, [user?.display_name]);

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

  const isGuest = user?.account_type === "guest";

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
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-stretch sm:justify-start"
      role="dialog"
      aria-modal="true"
      aria-label="Pengaturan"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup"
        className="animate-fade-in fixed inset-0 bg-black/45 backdrop-blur-[2px]"
      />

      <aside className="animate-sheet-or-left relative z-10 flex max-h-[85dvh] w-full max-w-[100vw] flex-col overflow-hidden rounded-t-3xl border border-zinc-200 bg-white text-zinc-900 shadow-2xl sm:h-full sm:max-h-none sm:max-w-xs sm:rounded-none sm:rounded-r-2xl dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3.5 dark:border-zinc-800">
          <h2 className="truncate text-sm font-semibold">Pengaturan</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="chat-scroll min-w-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {/* Location */}
          <section className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950/50">
            <div className="flex min-w-0 items-center gap-2.5">
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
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
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold">Lokasi</p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {locationEnabled ? "Aktif" : "Nonaktif"}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onToggleLocation}
              disabled={isSyncingLocation}
              className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-60 ${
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
          </section>

          {/* Claim Guest */}
          {isGuest && (
            <section className="space-y-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 dark:bg-emerald-500/10">
              <div className="flex items-center gap-2">
                <ShieldCheck
                  className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <h3 className="text-xs font-semibold">Simpan Akun</h3>
              </div>

              <form onSubmit={handleClaimSubmit} className="space-y-2">
                <input
                  type="text"
                  maxLength={60}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Nama"
                  className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password (min. 8 karakter)"
                  className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />

                {authError && (
                  <p className="rounded-lg bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-600 dark:text-red-400">
                    {authError}
                  </p>
                )}

                {claimSuccess && (
                  <p className="flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Akun tersimpan</span>
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isAuthenticating}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  {isAuthenticating && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>Simpan</span>
                </button>
              </form>
            </section>
          )}

          {/* Account */}
          <section className="space-y-2.5 border-t border-zinc-200 pt-3.5 dark:border-zinc-800">
            {user && (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-zinc-500 dark:text-zinc-400">Akun</span>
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
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 py-2 text-xs font-semibold text-red-600 transition-colors hover:bg-red-500/10 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-red-400"
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Keluar</span>
              </button>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
