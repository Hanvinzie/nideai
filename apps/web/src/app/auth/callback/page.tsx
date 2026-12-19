"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAuthStore } from "@/stores/auth.store";

function OAuthCallbackHandler() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const exchangeOAuth = useAuthStore((state) => state.exchangeOAuth);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const exchangedRef = useRef(false);

  useEffect(() => {
    if (exchangedRef.current) {
      return;
    }

    const code = searchParams.get("code")?.trim();
    const oauthError = searchParams.get("error")?.trim();

    if (oauthError) {
      setErrorMessage("Login Google dibatalkan atau ditolak.");
      return;
    }

    if (!code) {
      setErrorMessage("Kode otorisasi OAuth tidak ditemukan.");
      return;
    }

    exchangedRef.current = true;
    void exchangeOAuth(code)
      .then(() => {
        router.replace("/");
      })
      .catch((error: unknown) => {
        const message =
          error instanceof Error
            ? error.message
            : "Gagal menyelesaikan login Google.";
        setErrorMessage(message);
      });
  }, [searchParams, exchangeOAuth, router]);

  if (errorMessage) {
    return (
      <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-zinc-950 px-4 text-center text-zinc-100">
        <p className="max-w-sm text-sm text-red-400">{errorMessage}</p>
        <Link
          href="/"
          className="rounded-xl bg-zinc-800 px-4 py-2 text-sm font-medium text-zinc-100 hover:bg-zinc-700"
        >
          Kembali ke Beranda
        </Link>
      </main>
    );
  }

  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-zinc-950 px-4 text-zinc-200">
      <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
      <p className="text-sm text-zinc-400">Menyelesaikan login Google...</p>
    </main>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-zinc-950 px-4 text-zinc-200">
          <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
          <p className="text-sm text-zinc-400">Menyelesaikan login Google...</p>
        </main>
      }
    >
      <OAuthCallbackHandler />
    </Suspense>
  );
}
