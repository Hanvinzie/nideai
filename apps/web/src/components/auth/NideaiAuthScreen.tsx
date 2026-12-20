"use client";

import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Loader2, LogIn, UserPlus } from "lucide-react";
import { NideaiMark, NideaiPattern } from "@/components/brand/NideaiPattern";
import { getGoogleOAuthStartUrl } from "@/lib/api-client";

type NideaiAuthScreenProps = {
  googleOAuthEnabled: boolean;
  isAuthenticating: boolean;
  error: string | null;
  onLogin: (payload: { email: string; password: string }) => Promise<void>;
  onRegister: (payload: {
    email: string;
    password: string;
    display_name: string;
  }) => Promise<void>;
  onClearError: () => void;
  onReplayOnboarding?: () => void;
};

function GoogleMark() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export function NideaiAuthScreen({
  googleOAuthEnabled,
  isAuthenticating,
  error,
  onLogin,
  onRegister,
  onClearError,
  onReplayOnboarding,
}: NideaiAuthScreenProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onClearError();
    try {
      if (mode === "login") {
        await onLogin({ email, password });
      } else {
        await onRegister({
          email,
          password,
          display_name: displayName,
        });
      }
    } catch {
      // Error surfaced via props
    }
  };

  return (
    <div className="flex min-h-[100dvh] w-full flex-col bg-zinc-50 text-zinc-900 lg:grid lg:grid-cols-12 dark:bg-zinc-950 dark:text-zinc-100">
      {/* Left signature Nideai showcase panel (Desktop >= lg) */}
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-zinc-200 bg-zinc-50 p-10 lg:col-span-6 lg:flex xl:p-14 dark:border-zinc-800 dark:bg-zinc-950">
        <NideaiPattern intensity="medium" />

        <div className="relative z-10 flex items-center gap-2.5">
          <NideaiMark size={28} />
          <span className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Nideai
          </span>
        </div>

        <div className="relative z-10 my-auto max-w-md space-y-6 py-10">
          <h1 className="text-5xl leading-[0.95] font-bold tracking-[-0.055em] text-zinc-900 xl:text-6xl dark:text-zinc-50">
            Nideai
            <span className="ml-1.5 inline-flex align-super">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-indigo-500" />
              <span className="-ml-1 inline-block h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-zinc-50 dark:ring-zinc-950" />
            </span>
          </h1>

          {/* Signature understated dialogue preview */}
          <div className="space-y-2.5 pt-2">
            <div className="max-w-xs rounded-2xl rounded-bl-sm border border-zinc-200/90 bg-white/95 px-3.5 py-2.5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/95">
              <p className="text-[11px] font-semibold text-[#6E7CE0]">
                Alexander - CEO
              </p>
              <p className="mt-0.5 text-[13px] leading-snug text-zinc-700 dark:text-zinc-300">
                Keputusan akhir tetap ada di tangan Chairman.
              </p>
            </div>
            <div className="ml-8 max-w-xs rounded-2xl rounded-bl-sm border border-zinc-200/90 bg-white/95 px-3.5 py-2.5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/95">
              <p className="text-[11px] font-semibold text-[#2DB88B]">
                Doni
              </p>
              <p className="mt-0.5 text-[13px] leading-snug text-zinc-700 dark:text-zinc-300">
                Kalau udah beres rapat, santai dulu di sini.
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
          <span>Board Meeting & Tongkrongan</span>
          {onReplayOnboarding && (
            <button
              type="button"
              onClick={onReplayOnboarding}
              className="font-medium underline-offset-4 hover:text-zinc-900 hover:underline dark:hover:text-zinc-100"
            >
              Lihat intro
            </button>
          )}
        </div>
      </aside>

      {/* Right / Mobile Auth Form Panel */}
      <main className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-5 py-10 sm:px-8 lg:col-span-6 lg:bg-white lg:px-12 dark:lg:bg-zinc-900/60">
        {/* Mobile signature pattern header backdrop */}
        <div className="lg:hidden">
          <NideaiPattern intensity="subtle" />
        </div>

        <div className="relative z-10 w-full max-w-[380px]">
          {/* Mobile brand mark & heading */}
          <div className="mb-7 flex flex-col items-center text-center lg:items-start lg:text-left">
            <div className="mb-3 flex items-center gap-2 lg:hidden">
              <NideaiMark size={30} />
              <span className="text-3xl font-bold tracking-[-0.05em] text-zinc-900 dark:text-zinc-50">
                Nideai
              </span>
            </div>
            <h2 className="text-xl font-semibold tracking-[-0.02em] text-zinc-900 lg:text-2xl dark:text-zinc-50">
              {mode === "login" ? "Masuk ke akunmu" : "Buat akun baru"}
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {mode === "login"
                ? "Lanjutkan diskusi dan obrolanmu."
                : "Mulai dua ruang obrolan dalam satu tempat."}
            </p>
          </div>

          {/* Card wrapper on mobile for crisp contrast over pattern; flat on desktop split panel */}
          <div className="rounded-2xl border border-zinc-200 bg-white/95 p-5 shadow-sm backdrop-blur-sm sm:p-6 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none lg:backdrop-blur-none dark:border-zinc-800 dark:bg-zinc-900/95 dark:lg:bg-transparent">
            {/* Segmented switcher */}
            <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-zinc-100 p-1 text-xs font-semibold dark:bg-zinc-800/80">
              <button
                type="button"
                onClick={() => {
                  onClearError();
                  setMode("login");
                }}
                className={`rounded-lg py-2 transition-all ${
                  mode === "login"
                    ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-950 dark:text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
              >
                Masuk
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearError();
                  setMode("register");
                }}
                className={`rounded-lg py-2 transition-all ${
                  mode === "register"
                    ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-950 dark:text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
              >
                Daftar
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {mode === "register" && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Nama
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Nama panggilan"
                    className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 text-base text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-emerald-500 focus:bg-white focus:outline-none sm:text-sm dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-emerald-400 dark:focus:bg-zinc-950"
                  />
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 text-base text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-emerald-500 focus:bg-white focus:outline-none sm:text-sm dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-emerald-400 dark:focus:bg-zinc-950"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={mode === "register" ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === "register" ? "Min. 8 karakter" : "••••••••"}
                    className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 pr-11 pl-3.5 text-base text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-emerald-500 focus:bg-white focus:outline-none sm:text-sm dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-emerald-400 dark:focus:bg-zinc-950"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Sembunyikan password" : "Lihat password"}
                    className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:text-zinc-700 dark:hover:text-zinc-200"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-xl bg-red-500/10 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={isAuthenticating}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white shadow-sm transition-all hover:bg-emerald-500 active:scale-[0.99] disabled:opacity-55 dark:bg-emerald-500 dark:hover:bg-emerald-400"
              >
                {isAuthenticating ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : mode === "login" ? (
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{mode === "login" ? "Masuk" : "Buat Akun"}</span>
              </button>
            </form>

            {googleOAuthEnabled && (
              <>
                <div className="my-5 flex items-center gap-3 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                  <div className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
                  <span>atau</span>
                  <div className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
                </div>

                <a
                  href={getGoogleOAuthStartUrl()}
                  className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50 text-sm font-medium text-zinc-800 transition-colors hover:bg-zinc-100 active:scale-[0.99] dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <GoogleMark />
                  <span>Lanjutkan dengan Google</span>
                </a>
              </>
            )}
          </div>

          {onReplayOnboarding && (
            <div className="mt-5 text-center lg:hidden">
              <button
                type="button"
                onClick={onReplayOnboarding}
                className="text-xs font-medium text-zinc-500 underline-offset-4 hover:text-zinc-900 hover:underline dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                Lihat intro
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
