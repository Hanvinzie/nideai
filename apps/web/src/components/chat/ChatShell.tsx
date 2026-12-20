"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ShieldCheck, WifiOff } from "lucide-react";
import { useMobileViewport } from "@/hooks/useMobileViewport";
import { useAuthStore } from "@/stores/auth.store";
import { useChatStore } from "@/stores/chat.store";
import { ChairmanControlsBar } from "./ChairmanControlsBar";
import { ChatComposer } from "./ChatComposer";
import { ChatHeader } from "./ChatHeader";
import { GroupInfoDrawer } from "./GroupInfoDrawer";
import { MessageList } from "./MessageList";
import {
  BOARD_PERSONA_VISUALS,
  getPersonaVisualMap,
  resolvePersonaVisuals,
} from "./persona-meta";
import { RoomListSidebar } from "./RoomListSidebar";

export function ChatShell() {
  const {
    user,
    defaultRoomId,
    rooms: roomSummaries,
    authMode,
    personas: rawPersonas,
    isAuthenticating,
    error: authError,
    claimGuest,
    logout,
    clearError: clearAuthError,
  } = useAuthStore();

  const {
    rooms,
    roomOrder,
    activeRoomId,
    roomMessages,
    roomCursors,
    roomTyping,
    roomConnectionStatus,
    replyTarget,
    locationEnabled,
    isSyncingLocation,
    lastLocationGeohash,
    isGeneratingMinutes,
    error: chatError,
    initRooms,
    selectRoom,
    disconnectAllRooms,
    loadMoreMessages,
    sendMessage,
    updateAgenda,
    stopBoardRoom,
    requestMinutes,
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

  const tongkronganPersonas = useMemo(
    () => resolvePersonaVisuals(rawPersonas),
    [rawPersonas],
  );
  const personaMap = useMemo(
    () => getPersonaVisualMap(rawPersonas),
    [rawPersonas],
  );

  // Initialize parallel rooms from bootstrap (fallback to single defaultRoomId if rooms array absent)
  const effectiveRoomSummaries = useMemo(() => {
    if (roomSummaries.length > 0) {
      return roomSummaries;
    }
    if (!defaultRoomId) {
      return [];
    }
    return [
      {
        id: defaultRoomId,
        name: "Grup Tongkrongan",
        type: "tongkrongan" as const,
        agenda: "",
        last_message_at: new Date().toISOString(),
        unread_count: 0,
        current_rebuttal_round: 0,
        max_rebuttal_rounds: 0,
      },
    ];
  }, [roomSummaries, defaultRoomId]);

  const roomsInitKey = effectiveRoomSummaries.map((r) => r.id).join(",");

  useEffect(() => {
    if (effectiveRoomSummaries.length === 0) {
      return;
    }
    const isDesktop =
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 768px)").matches;
    void initRooms(effectiveRoomSummaries, isDesktop);
    return () => {
      disconnectAllRooms();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomsInitKey]);

  const activeRoom = activeRoomId ? rooms[activeRoomId] ?? null : null;
  const activeMessages = activeRoomId ? roomMessages[activeRoomId] ?? [] : [];
  const activeTyping = activeRoomId ? roomTyping[activeRoomId] ?? [] : [];
  const activeCursor = activeRoomId ? roomCursors[activeRoomId] : undefined;
  const connectionStatus = activeRoomId
    ? roomConnectionStatus[activeRoomId] ?? "disconnected"
    : "disconnected";
  const isBoardRoom = activeRoom?.type === "board_meeting";
  const activePersonas = isBoardRoom ? BOARD_PERSONA_VISUALS : tongkronganPersonas;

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
      if (!user || !activeRoomId) return;
      sendMessage(activeRoomId, text, user.id);
    },
    [sendMessage, user, activeRoomId],
  );

  const handleLoadMore = useCallback(async () => {
    if (!activeRoomId) return;
    await loadMoreMessages(activeRoomId);
  }, [loadMoreMessages, activeRoomId]);

  const handleOpenDrawer = useCallback(() => {
    clearAuthError();
    setDrawerOpen(true);
  }, [clearAuthError]);

  const handleComposerFocus = useCallback(() => {
    setComposerFocusTick((tick) => tick + 1);
  }, []);

  const showConnectionBanner =
    Boolean(activeRoomId) &&
    (connectionStatus === "reconnecting" ||
      connectionStatus === "connecting" ||
      (connectionStatus === "disconnected" && hasConnectedOnce));

  const bannerText =
    connectionStatus === "connecting"
      ? "Menghubungkan ke ruang obrolan..."
      : connectionStatus === "reconnecting"
        ? "Koneksi terputus, menyambung ulang..."
        : "Offline — memeriksa koneksi...";

  const isGuest = user?.account_type === "guest";
  const currentUserId = isBoardRoom ? "chairman" : user?.id ?? "";
  const currentUserName = isBoardRoom
    ? "Chairman"
    : user?.display_name ?? "Kamu";

  return (
    <div
      ref={shellRef}
      className="mobile-viewport-shell flex h-[100dvh] w-full max-w-[100vw] overflow-hidden overflow-x-hidden overscroll-none bg-zinc-50 text-zinc-900 md:h-screen dark:bg-zinc-950 dark:text-zinc-100"
    >
      {/* Left Panel: Room List Sidebar (WA Mobile full-screen list / WA Web permanent left sidebar) */}
      <RoomListSidebar
        rooms={rooms}
        roomOrder={roomOrder}
        activeRoomId={activeRoomId}
        personas={tongkronganPersonas}
        onSelectRoom={(roomId) => selectRoom(roomId)}
        onOpenSettings={handleOpenDrawer}
      />

      {/* Right Panel: Active Chat Window (never cancels background room when hidden/switched) */}
      <main
        className={`${
          activeRoomId ? "flex w-full" : "hidden md:flex"
        } h-full min-w-0 flex-1 flex-col overflow-hidden overflow-x-hidden overscroll-none bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100`}
      >
        {activeRoom ? (
          <>
            <ChatHeader
              roomName={activeRoom.name}
              roomType={activeRoom.type}
              personas={activePersonas}
              personaMap={personaMap}
              typingSpeakers={activeTyping}
              isProcessing={activeRoom.isProcessing}
              locationEnabled={locationEnabled}
              onBack={() => selectRoom(null)}
              onOpenInfo={handleOpenDrawer}
            />

            {/* Chairman Controls Bar — ONLY visible in Board Meeting room */}
            {isBoardRoom && (
              <ChairmanControlsBar
                agenda={activeRoom.agenda}
                isProcessing={activeRoom.isProcessing}
                currentRebuttalRound={activeRoom.currentRebuttalRound}
                maxRebuttalRounds={activeRoom.maxRebuttalRounds}
                isGeneratingMinutes={Boolean(isGeneratingMinutes[activeRoom.roomId])}
                onSaveAgenda={(agenda) => updateAgenda(activeRoom.roomId, agenda)}
                onStop={() => stopBoardRoom(activeRoom.roomId)}
                onGenerateMinutes={() => requestMinutes(activeRoom.roomId)}
              />
            )}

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
                  onClick={handleOpenDrawer}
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
                key={activeRoom.roomId}
                roomType={activeRoom.type}
                messages={activeMessages}
                typingSpeakers={activeTyping}
                personaMap={personaMap}
                currentUserId={currentUserId}
                currentUserName={currentUserName}
                isLoadingHistory={Boolean(activeCursor?.isLoadingHistory)}
                isLoadingMore={Boolean(activeCursor?.isLoadingMore)}
                hasMore={Boolean(activeCursor?.hasMore)}
                isKeyboardOpen={isKeyboardOpen}
                hasReplyTarget={Boolean(replyTarget)}
                composerFocusTick={composerFocusTick}
                onLoadMore={handleLoadMore}
                onReply={setReplyTarget}
              />

              <ChatComposer
                disabled={!user || !activeRoomId}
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
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-zinc-500 dark:text-zinc-400">
            <p className="text-sm font-semibold text-zinc-700 dark:text-zinc-200">
              Pilih ruang percakapan
            </p>
            <p className="max-w-xs text-xs">
              Pilih Board Meeting atau Grup Tongkrongan di panel kiri untuk mulai berdiskusi.
            </p>
          </div>
        )}
      </main>

      {/* Info & Account Drawer (mobile & desktop) */}
      <GroupInfoDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        roomTitle={activeRoom?.name ?? "Grup Tongkrongan"}
        personas={activePersonas}
        typingSpeakers={activeTyping}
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
