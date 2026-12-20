"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { NideaiAuthScreen } from "@/components/auth/NideaiAuthScreen";
import { ChatShell } from "@/components/chat/ChatShell";
import { NideaiOnboarding } from "@/components/onboarding/NideaiOnboarding";
import { useAuthStore } from "@/stores/auth.store";

const ONBOARDING_STORAGE_KEY = "nideai_onboarding_done";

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

  const [onboardingChecked, setOnboardingChecked] = useState(false);
  const [onboardingDone, setOnboardingDone] = useState(true);
  const guestAutoTriggered = useRef(false);

  useEffect(() => {
    try {
      const done = window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === "1";
      setOnboardingDone(done);
    } catch {
      setOnboardingDone(true);
    } finally {
      setOnboardingChecked(true);
    }
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (
      onboardingChecked &&
      onboardingDone &&
      bootstrapped &&
      authMode === "guest_allowed" &&
      !user &&
      !isAuthenticating &&
      !guestAutoTriggered.current
    ) {
      guestAutoTriggered.current = true;
      void startGuest();
    }
  }, [
    onboardingChecked,
    onboardingDone,
    bootstrapped,
    authMode,
    user,
    isAuthenticating,
    startGuest,
  ]);

  const handleCompleteOnboarding = useCallback(() => {
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
    } catch {
      // ignore storage errors
    }
    setOnboardingDone(true);
  }, []);

  const handleReplayOnboarding = useCallback(() => {
    setOnboardingDone(false);
  }, []);

  if (!onboardingChecked) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-zinc-50 text-zinc-500 dark:bg-zinc-950 dark:text-zinc-400">
        <Loader2 className="h-5 w-5 animate-spin text-emerald-500" />
      </main>
    );
  }

  if (!onboardingDone) {
    return <NideaiOnboarding onComplete={handleCompleteOnboarding} />;
  }

  if (isBootstrapping || (!bootstrapped && !error)) {
    return (
      <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-zinc-50 px-4 text-zinc-600 dark:bg-zinc-950 dark:text-zinc-300">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-500" />
        <p className="text-sm">Memuat...</p>
      </main>
    );
  }

  if (!bootstrapped && error) {
    return (
      <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-zinc-50 px-4 text-center dark:bg-zinc-950">
        <p className="max-w-sm text-sm text-red-600 dark:text-red-400">{error}</p>
        <button
          type="button"
          onClick={() => void bootstrap()}
          className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400"
        >
          Coba Lagi
        </button>
      </main>
    );
  }

  if (authMode === "guest_allowed" && !user) {
    return (
      <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-zinc-50 px-4 text-zinc-600 dark:bg-zinc-950 dark:text-zinc-300">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-500" />
        <p className="text-sm">Memuat...</p>
      </main>
    );
  }

  if (user || authMode === "dev_bypass") {
    return <ChatShell />;
  }

  return (
    <NideaiAuthScreen
      googleOAuthEnabled={features?.google_oauth_enabled ?? true}
      isAuthenticating={isAuthenticating}
      error={error}
      onLogin={login}
      onRegister={register}
      onClearError={clearError}
      onReplayOnboarding={handleReplayOnboarding}
    />
  );
}
