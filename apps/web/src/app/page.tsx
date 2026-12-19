"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2, LogIn, UserPlus } from "lucide-react";
import { ChatShell } from "@/components/chat/ChatShell";
import { getGoogleOAuthStartUrl } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth.store";

export default function HomePage() {
  const {
    authMode,
    features,
    user,
    bootstrapped,
    isBootstrapping,
    isAuthenticating,
    error,
    bootstrap,
    login,
    register,
    startGuest,
    clearError,
  } = useAuthStore();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const guestAutoTriggered = useRef(false);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (
      bootstrapped &&
      authMode === "guest_allowed" &&
      !user &&
      !isAuthenticating &&
      !guestAutoTriggered.current
    ) {
      guestAutoTriggered.current = true;
      void startGuest();
    }
  }, [bootstrapped, authMode, user, isAuthenticating, startGuest]);

  const handleAuthSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearError();
    try {
      if (mode === "login") {
        await login({ email, password });
      } else {
        await register({
          email,
          password,
          display_name: displayName,
        });
      }
    } catch {
      // Error state is stored in auth.store
    }
  };

  if (isBootstrapping || (!bootstrapped && !error)) {
    return (
      <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-zinc-950 px-4 text-zinc-200">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
        <p className="text-sm text-zinc-400">Menghubungkan ke grup...</p>
      </main>
    );
  }

  if (!bootstrapped && error) {
    return (
      <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-zinc-950 px-4 text-center">
        <p className="max-w-sm text-sm text-red-400">{error}</p>
        <button
          type="button"
          onClick={() => void bootstrap()}
          className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
        >
          Coba Lagi
        </button>
      </main>
    );
  }

  if (authMode === "guest_allowed" && !user) {
    return (
      <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-zinc-950 px-4 text-zinc-200">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
        <p className="text-sm text-zinc-400">Menghubungkan ke grup...</p>
      </main>
    );
  }

  if (user || authMode === "dev_bypass") {
    return <ChatShell />;
  }

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-zinc-950 px-4 py-8 text-zinc-100">
      <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6 shadow-xl">
        <div className="mb-6 text-center">
          <h1 className="text-xl font-semibold tracking-tight">Nideai</h1>
          <p className="mt-1 text-xs text-zinc-400">
            Masuk untuk ngobrol di grup bareng 5 teman AI kamu
          </p>
        </div>

        <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-zinc-950 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              clearError();
              setMode("login");
            }}
            className={`rounded-lg py-2 transition ${
              mode === "login"
                ? "bg-zinc-800 text-white"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Masuk
          </button>
          <button
            type="button"
            onClick={() => {
              clearError();
              setMode("register");
            }}
            className={`rounded-lg py-2 transition ${
              mode === "register"
                ? "bg-zinc-800 text-white"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Daftar
          </button>
        </div>

        <form onSubmit={handleAuthSubmit} className="space-y-3">
          {mode === "register" && (
            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Nama Panggilan
              </label>
              <input
                type="text"
                required
                maxLength={60}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Nama kamu"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs text-zinc-400">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="kamu@email.com"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-zinc-400">Password</label>
            <input
              type="password"
              required
              minLength={mode === "register" ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={isAuthenticating}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {isAuthenticating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : mode === "login" ? (
              <LogIn className="h-4 w-4" />
            ) : (
              <UserPlus className="h-4 w-4" />
            )}
            <span>{mode === "login" ? "Masuk" : "Buat Akun"}</span>
          </button>
        </form>

        {(features?.google_oauth_enabled ?? true) && (
          <>
            <div className="my-4 flex items-center gap-3 text-xs text-zinc-500">
              <div className="h-px flex-1 bg-zinc-800" />
              <span>atau</span>
              <div className="h-px flex-1 bg-zinc-800" />
            </div>

            <a
              href={getGoogleOAuthStartUrl()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-950 py-2.5 text-sm font-medium text-zinc-200 hover:bg-zinc-800"
            >
              Lanjutkan dengan Google
            </a>
          </>
        )}
      </div>
    </main>
  );
}
