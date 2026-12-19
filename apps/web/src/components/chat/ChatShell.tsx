"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ShieldCheck, WifiOff } from "lucide-react";
import { useAuthStore } from "@/stores/auth.store";
import { useChatStore } from "@/stores/chat.store";
import { ChatComposer } from "./ChatComposer";
import { ChatHeader } from "./ChatHeader";
import { GroupInfoDrawer } from "./GroupInfoDrawer";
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

  return (
    <div className="min-h-[100dvh] w-full bg-zinc-200/70 dark:bg-black">
      <main className="mx-auto flex h-[100dvh] w-full max-w-2xl flex-col overflow-hidden overscroll-none border-x border-zinc-200 bg-zinc-50 text-zinc-900 shadow-sm dark:border-zinc-800/80 dark:bg-zinc-950 dark:text-zinc-100">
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
            className="flex shrink-0 items-center justify-center gap-1.5 border-b border-amber-500/25 bg-amber-500/15 px-3 py-1 text-[11.5px] font-medium text-amber-800 dark:text-amber-300"
          >
            <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{bannerText}</span>
          </div>
        )}

        {/* Subtle optional guest account upgrade badge */}
        {isGuest && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3 py-1.5 text-[11.5px] dark:border-zinc-800 dark:bg-zinc-900/70">
            <span className="truncate text-zinc-600 dark:text-zinc-300">
              Mode tamu aktif — riwayat chat belum tersimpan permanen.
            </span>
            <button
              type="button"
              onClick={handleOpenDrawer}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-600/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
            >
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
              <span>Simpan Akun</span>
            </button>
          </div>
        )}

        {/* Geolocation or chat error toast bar */}
        {(geoNotice || chatError) && (
          <div
            role="alert"
            className="shrink-0 border-b border-red-500/20 bg-red-500/10 px-3 py-1.5 text-center text-[11.5px] font-medium text-red-700 dark:text-red-300"
          >
            {geoNotice ?? chatError}
          </div>
        )}

        <MessageList
          messages={messages}
          typingSpeakers={typingSpeakers}
          personaMap={personaMap}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          isLoadingHistory={isLoadingHistory}
          isLoadingMore={isLoadingMore}
          hasMore={hasMore}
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
          onSend={handleSend}
          onCancelReply={() => setReplyTarget(null)}
          onToggleLocation={handleToggleLocation}
        />

        <GroupInfoDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          personas={personas}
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
      </main>
    </div>
  );
}
