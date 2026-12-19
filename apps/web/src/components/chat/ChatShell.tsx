"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ShieldCheck, WifiOff } from "lucide-react";
import { useMobileViewport } from "@/hooks/useMobileViewport";
import { useAuthStore } from "@/stores/auth.store";
import { useChatStore } from "@/stores/chat.store";
import { ChatComposer } from "./ChatComposer";
import { ChatHeader } from "./ChatHeader";
import { GroupInfoDrawer, GroupInfoPanelContent } from "./GroupInfoDrawer";
import { MessageList } from "./MessageList";
import { getPersonaVisualMap, resolvePersonaVisuals } from "./persona-meta";

export function ChatShell() {
  const {
    user,
    defaultRoomId,
    authMode,
    personas: rawPersonas,
    isAuthenticating,
    error: authError,
    claimGuest,
    logout,
    clearError: clearAuthError,
  } = useAuthStore();

  const {
    messages,
    typingSpeakers,
    connectionStatus,
    replyTarget,
    hasMore,
    isLoadingHistory,
    isLoadingMore,
    locationEnabled,
    isSyncingLocation,
    lastLocationGeohash,
    error: chatError,
    connectRoom,
    disconnectRoom,
    loadMoreMessages,
    sendMessage,
    setReplyTarget,
    syncLocation,
    clearLocation,
  } = useChatStore();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);
  const [hasConnectedOnce, setHasConnectedOnce] = useState(false);
  const [composerFocusTick, setComposerFocusTick] = useState(0);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const { isKeyboardOpen } = useMobileViewport(shellRef);

  const personas = useMemo(
    () => resolvePersonaVisuals(rawPersonas),
    [rawPersonas],
  );
  const personaMap = useMemo(
    () => getPersonaVisualMap(rawPersonas),
    [rawPersonas],
  );

  useEffect(() => {
    if (!defaultRoomId) {
      return;
    }
    void connectRoom(defaultRoomId);
    return () => {
      disconnectRoom();
    };
  }, [defaultRoomId, connectRoom, disconnectRoom]);

  useEffect(() => {
    if (connectionStatus === "connected") {
      setHasConnectedOnce(true);
    }
  }, [connectionStatus]);

  useEffect(() => {
    if (!geoNotice) return;
    const timer = setTimeout(() => setGeoNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [geoNotice]);

  const handleToggleLocation = useCallback(() => {
    if (locationEnabled) {
      setGeoNotice(null);
      void clearLocation();
      return;
    }

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoNotice("Browser ini tidak mendukung akses lokasi.");
      return;
    }

    setGeoNotice(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        void syncLocation({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGeoNotice("Izin lokasi ditolak. Aktifkan di pengaturan browser.");
        } else {
          setGeoNotice("Tidak dapat membaca lokasi saat ini.");
        }
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 300000,
      },
    );
  }, [locationEnabled, clearLocation, syncLocation]);

  const handleSend = useCallback(
    (text: string) => {
      if (!user) return;
      sendMessage(text, user.id);
    },
    [sendMessage, user],
  );

  const handleOpenDrawer = useCallback(() => {
    clearAuthError();
    setDrawerOpen(true);
  }, [clearAuthError]);

  const handleOpenClaimAccount = useCallback(() => {
    clearAuthError();
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 1024px)").matches
    ) {
      document
        .getElementById("sidebar-claim-guest-section")
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setDrawerOpen(true);
  }, [clearAuthError]);

  const showConnectionBanner =
    connectionStatus === "reconnecting" ||
    connectionStatus === "connecting" ||
    (connectionStatus === "disconnected" && hasConnectedOnce);

  const bannerText =
    connectionStatus === "connecting"
      ? "Menghubungkan ke ruang obrolan..."
      : connectionStatus === "reconnecting"
        ? "Koneksi terputus, menyambung ulang..."
        : "Offline — memeriksa koneksi...";

  const isGuest = user?.account_type === "guest";
  const currentUserId = user?.id ?? "";
  const currentUserName = user?.display_name ?? "Kamu";

  const handleComposerFocus = useCallback(() => {
    setComposerFocusTick((tick) => tick + 1);
  }, []);

  return (
    <div
      ref={shellRef}
      className="mobile-viewport-shell flex h-[100dvh] w-full max-w-[100vw] overflow-hidden overflow-x-hidden overscroll-none bg-zinc-50 text-zinc-900 lg:h-screen dark:bg-zinc-950 dark:text-zinc-100"
    >
      {/* Desktop (>= lg): permanent left sidebar ala WhatsApp Web / Telegram Desktop */}
      <aside
        aria-label="Panel Info Grup"
        className="hidden h-full shrink-0 flex-col overflow-hidden border-r border-zinc-200 bg-white lg:flex lg:w-[310px] xl:w-[320px] dark:border-zinc-800 dark:bg-zinc-950"
      >
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-zinc-200 px-4 dark:border-zinc-800">
          <div className="flex shrink-0 -space-x-2" aria-hidden="true">
            {personas.slice(0, 5).map((persona) => (
              <div
                key={persona.id}
                className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-[10px] font-bold text-zinc-950 shadow-xs dark:border-zinc-950"
                style={{ backgroundColor: persona.accentColor }}
              >
                {persona.initial}
              </div>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Grup Tongkrongan
            </h2>
            <p className="truncate text-[11.5px] text-zinc-500 dark:text-zinc-400">
              {personas.length} teman AI aktif
            </p>
          </div>
        </div>

        <GroupInfoPanelContent
          personas={personas}
          typingSpeakers={typingSpeakers}
          user={user}
          authMode={authMode}
          locationEnabled={locationEnabled}
          isSyncingLocation={isSyncingLocation}
          lastLocationGeohash={lastLocationGeohash}
          onToggleLocation={handleToggleLocation}
          isAuthenticating={isAuthenticating}
          authError={authError}
          onClaimGuest={claimGuest}
          onLogout={logout}
          idPrefix="sidebar"
        />
      </aside>

      {/* Main chat pane: bounded full width on mobile, fills remaining right width on desktop */}
      <main className="flex h-full min-w-0 flex-1 flex-col overflow-hidden overflow-x-hidden overscroll-none bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
        <ChatHeader
          personas={personas}
          personaMap={personaMap}
          typingSpeakers={typingSpeakers}
          locationEnabled={locationEnabled}
          onOpenInfo={handleOpenDrawer}
        />

        {/* Thin WS status banner */}
        {showConnectionBanner && (
          <div
            role="status"
            aria-live="polite"
            className="flex min-w-0 shrink-0 items-center justify-center gap-1.5 border-b border-amber-500/25 bg-amber-500/15 px-3 py-1 text-[11.5px] font-medium text-amber-800 lg:px-6 xl:px-10 dark:text-amber-300"
          >
            <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{bannerText}</span>
          </div>
        )}

        {/* Subtle optional guest account upgrade badge */}
        {isGuest && (
          <div className="flex min-w-0 shrink-0 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3 py-1.5 text-[11.5px] lg:px-6 xl:px-10 dark:border-zinc-800 dark:bg-zinc-900/70">
            <span className="min-w-0 truncate text-zinc-600 dark:text-zinc-300">
              Mode tamu aktif — riwayat chat belum tersimpan permanen.
            </span>
            <button
              type="button"
              onClick={handleOpenClaimAccount}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-600/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
            >
              <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Simpan Akun</span>
            </button>
          </div>
        )}

        {/* Geolocation or chat error toast bar */}
        {(geoNotice || chatError) && (
          <div
            role="alert"
            className="min-w-0 shrink-0 break-words border-b border-red-500/20 bg-red-500/10 px-3 py-1.5 text-center text-[11.5px] font-medium text-red-700 lg:px-6 xl:px-10 dark:text-red-300"
          >
            {geoNotice ?? chatError}
          </div>
        )}

        {/* Message area + floating WhatsApp iOS composer overlay */}
        <div className="relative flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden">
          <MessageList
            messages={messages}
            typingSpeakers={typingSpeakers}
            personaMap={personaMap}
            currentUserId={currentUserId}
            currentUserName={currentUserName}
            isLoadingHistory={isLoadingHistory}
            isLoadingMore={isLoadingMore}
            hasMore={hasMore}
            isKeyboardOpen={isKeyboardOpen}
            hasReplyTarget={Boolean(replyTarget)}
            composerFocusTick={composerFocusTick}
            onLoadMore={loadMoreMessages}
            onReply={setReplyTarget}
          />

          <ChatComposer
            disabled={!user || !defaultRoomId}
            replyTarget={replyTarget}
            personaMap={personaMap}
            currentUserName={currentUserName}
            locationEnabled={locationEnabled}
            isSyncingLocation={isSyncingLocation}
            isKeyboardOpen={isKeyboardOpen}
            onSend={handleSend}
            onCancelReply={() => setReplyTarget(null)}
            onToggleLocation={handleToggleLocation}
            onInputFocus={handleComposerFocus}
          />
        </div>
      </main>

      {/* Mobile (< lg): overlay drawer/sheet */}
      <GroupInfoDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        personas={personas}
        typingSpeakers={typingSpeakers}
        user={user}
        authMode={authMode}
        locationEnabled={locationEnabled}
        isSyncingLocation={isSyncingLocation}
        lastLocationGeohash={lastLocationGeohash}
        onToggleLocation={handleToggleLocation}
        isAuthenticating={isAuthenticating}
        authError={authError}
        onClaimGuest={claimGuest}
        onLogout={logout}
      />
    </div>
  );
}
