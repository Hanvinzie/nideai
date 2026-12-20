"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Briefcase, FileText, Layers, MessageCircle, Users } from "lucide-react";
import { NideaiMark, NideaiPattern } from "@/components/brand/NideaiPattern";

type NideaiOnboardingProps = {
  onComplete: () => void;
};

const TOTAL_STEPS = 3;

export function NideaiOnboarding({ onComplete }: NideaiOnboardingProps) {
  const [step, setStep] = useState(0);

  const goNext = useCallback(() => {
    if (step >= TOTAL_STEPS - 1) {
      onComplete();
      return;
    }
    setStep((s) => Math.min(TOTAL_STEPS - 1, s + 1));
  }, [step, onComplete]);

  const goBack = useCallback(() => {
    setStep((s) => Math.max(0, s - 1));
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight" || event.key === "Enter") {
        goNext();
      } else if (event.key === "ArrowLeft") {
        goBack();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [goNext, goBack]);

  return (
    <div className="relative flex min-h-[100dvh] w-full flex-col overflow-hidden bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <NideaiPattern intensity={step === 0 ? "medium" : "subtle"} />

      {/* Top minimal chrome */}
      <header className="relative z-10 flex w-full shrink-0 items-center justify-between px-5 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-8 md:px-10 md:pt-7">
        <div className="flex items-center gap-2">
          <NideaiMark size={24} />
          <span
            className={`text-sm font-semibold tracking-tight transition-opacity duration-300 ${
              step === 0 ? "opacity-0" : "opacity-100"
            }`}
          >
            Nideai
          </span>
        </div>

        <button
          type="button"
          onClick={onComplete}
          className="rounded-full px-3 py-1.5 text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100"
        >
          Lewati
        </button>
      </header>

      {/* Main content */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 py-8 sm:px-8 md:px-12">
        {step === 0 && (
          <div
            key="step-0"
            className="animate-onboard-in flex w-full max-w-3xl flex-col items-center text-center"
          >
            <h1 className="text-[clamp(4.5rem,17vw,9.75rem)] leading-[0.9] font-bold tracking-[-0.06em] text-zinc-900 select-none dark:text-zinc-50">
              Nideai
              <span className="inline-flex align-super ml-1 sm:ml-2">
                <span className="inline-block h-3 w-3 rounded-full bg-indigo-500 sm:h-4 sm:w-4" />
                <span className="-ml-1 inline-block h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-zinc-50 sm:h-4 sm:w-4 dark:ring-zinc-950" />
              </span>
            </h1>

            <p className="mt-6 max-w-md text-[15px] leading-relaxed font-normal text-zinc-600 sm:text-base dark:text-zinc-400">
              Dua ruang diskusi. Banyak sudut pandang.
            </p>
          </div>
        )}

        {step === 1 && (
          <div
            key="step-1"
            className="animate-onboard-in flex w-full max-w-3xl flex-col items-center"
          >
            <h2 className="text-center text-2xl font-semibold tracking-[-0.03em] text-zinc-900 sm:text-3xl md:text-4xl dark:text-zinc-50">
              Pindah ruang tanpa memutus obrolan.
            </h2>

            {/* Two clean miniature room preview cards */}
            <div className="mt-8 grid w-full max-w-2xl grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4">
              {/* Board Meeting card */}
              <div className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white/95 p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/95">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-600 text-white dark:bg-indigo-500">
                    <Briefcase className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Board Meeting
                    </p>
                    <p className="text-[11px] text-indigo-600 dark:text-indigo-400">
                      Diskusi terarah
                    </p>
                  </div>
                </div>

                <div className="space-y-2 text-[12px] leading-snug">
                  <div className="rounded-xl rounded-bl-sm border border-zinc-200/80 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950/60">
                    <p className="text-[10.5px] font-semibold text-[#2DB88B]">
                      Margaret - CFO
                    </p>
                    <p className="mt-0.5 text-zinc-700 dark:text-zinc-300">
                      Untuk anggaran itu, opsi kedua jauh lebih hemat jangka panjang.
                    </p>
                  </div>
                  <div className="rounded-xl rounded-bl-sm border border-zinc-200/80 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950/60">
                    <p className="text-[10.5px] font-semibold text-[#6E7CE0]">
                      Alexander - CEO
                    </p>
                    <p className="mt-0.5 text-zinc-700 dark:text-zinc-300">
                      Saya setuju dengan Margaret, keputusan akhir tetap di tangan Chairman.
                    </p>
                  </div>
                </div>
              </div>

              {/* Tongkrongan card */}
              <div className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white/95 p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/95">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 text-white dark:bg-emerald-500">
                    <MessageCircle className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Grup Tongkrongan
                    </p>
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      Ngobrol santai
                    </p>
                  </div>
                </div>

                <div className="space-y-2 text-[12px] leading-snug">
                  <div className="rounded-xl rounded-bl-sm border border-zinc-200/80 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950/60">
                    <p className="text-[10.5px] font-semibold text-[#5B9CE6]">
                      Raka
                    </p>
                    <p className="mt-0.5 text-zinc-700 dark:text-zinc-300">
                      Makan dulu baru mikir, kepala kalau kosong suka ngaco.
                    </p>
                  </div>
                  <div className="rounded-xl rounded-bl-sm border border-zinc-200/80 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950/60">
                    <p className="text-[10.5px] font-semibold text-[#E06D9F]">
                      Sari
                    </p>
                    <p className="mt-0.5 text-zinc-700 dark:text-zinc-300">
                      Iya bener, mau cerita santai dulu juga boleh kok.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div
            key="step-2"
            className="animate-onboard-in flex w-full max-w-xl flex-col items-center text-center"
          >
            <h2 className="text-2xl font-semibold tracking-[-0.03em] text-zinc-900 sm:text-3xl md:text-4xl dark:text-zinc-50">
              Kendali penuh di tanganmu.
            </h2>

            <div className="mt-8 grid w-full grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex flex-row items-center gap-3 rounded-2xl border border-zinc-200 bg-white/95 p-4 text-left sm:flex-col sm:text-center dark:border-zinc-800 dark:bg-zinc-900/95">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-400">
                  <Users className="h-5 w-5" aria-hidden="true" />
                </div>
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Beragam perspektif
                </span>
              </div>

              <div className="flex flex-row items-center gap-3 rounded-2xl border border-zinc-200 bg-white/95 p-4 text-left sm:flex-col sm:text-center dark:border-zinc-800 dark:bg-zinc-900/95">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400">
                  <Layers className="h-5 w-5" aria-hidden="true" />
                </div>
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Jalan paralel
                </span>
              </div>

              <div className="flex flex-row items-center gap-3 rounded-2xl border border-zinc-200 bg-white/95 p-4 text-left sm:flex-col sm:text-center dark:border-zinc-800 dark:bg-zinc-900/95">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-400">
                  <FileText className="h-5 w-5" aria-hidden="true" />
                </div>
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Notulen siap ekspor
                </span>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Bottom navigation bar */}
      <footer className="relative z-10 flex w-full shrink-0 flex-col items-center gap-5 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-8 md:pb-10">
        {/* Progress indicator */}
        <div
          className="flex items-center gap-2"
          role="tablist"
          aria-label="Langkah onboarding"
        >
          {Array.from({ length: TOTAL_STEPS }).map((_, idx) => (
            <button
              key={idx}
              type="button"
              role="tab"
              aria-selected={step === idx}
              aria-label={`Langkah ${idx + 1}`}
              onClick={() => setStep(idx)}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                step === idx
                  ? "w-7 bg-emerald-600 dark:bg-emerald-500"
                  : "w-1.5 bg-zinc-300 hover:bg-zinc-400 dark:bg-zinc-700 dark:hover:bg-zinc-600"
              }`}
            />
          ))}
        </div>

        {/* Controls */}
        <div className="flex w-full max-w-sm items-center gap-2.5 sm:justify-center">
          {step > 0 && (
            <button
              type="button"
              onClick={goBack}
              aria-label="Kembali"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-700 shadow-xs transition-colors hover:bg-zinc-100 active:scale-95 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={goNext}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-7 text-sm font-semibold text-white shadow-md transition-all hover:bg-emerald-500 active:scale-[0.98] sm:flex-none sm:min-w-[190px] dark:bg-emerald-500 dark:hover:bg-emerald-400"
          >
            <span>{step === TOTAL_STEPS - 1 ? "Masuk ke Nideai" : step === 0 ? "Mulai" : "Lanjut"}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </footer>
    </div>
  );
}
