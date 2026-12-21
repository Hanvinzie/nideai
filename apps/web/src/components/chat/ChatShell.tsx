"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ShieldCheck, WifiOff } from "lucide-react";
import { useMobileViewport } from "@/hooks/useMobileViewport";
import { useAuthStore } from "@/stores/auth.store";
import { useChatStore } from "@/stores/chat.store";
import { AppSettingsDrawer } from "./AppSettingsDrawer";
import { ChatComposer } from "./ChatComposer";
import { ChatHeader } from "./ChatHeader";
import { FloatingMinutesButton } from "./FloatingMinutesButton";
import { GroupInfoDrawer } from "./GroupInfoDrawer";
import { GroupMembersDrawer } from "./GroupMembersDrawer";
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
    bootstrap,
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
    isGeneratingMinutes,
    error: chatError,
    initRooms,
    selectRoom,
    disconnectAllRooms,
    loadMoreMessages,
    sendMessage,
    requestMinutes,
    setReplyTarget,
    syncLocation,
    clearLocation,
  } = useChatStore();

  const [activeDrawer, setActiveDrawer] = useState<
    "info" | "members" | "settings" | null
  >(null);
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

  const [hasRequestedRoomsSync, setHasRequestedRoomsSync] = useState(false);

  // Reset safety-sync flag when user changes (e.g., logout -> login)
  useEffect(() => {
    if (!user) {
      setHasRequestedRoomsSync(false);
    }
  }, [user]);

  // Safety sync: if authenticated (e.g. mobile login/OAuth/guest) and rooms list is missing Board Meeting, re-fetch bootstrap once.
  useEffect(() => {
    if (user && roomSummaries.length < 2 && !hasRequestedRoomsSync) {
      setHasRequestedRoomsSync(true);
      void bootstrap();
    }
  }, [user, roomSummaries.length, hasRequestedRoomsSync, bootstrap]);

  // Initialize parallel rooms from bootstrap (fallback keeps room list intact even if empty)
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomsInitKey]);

  useEffect(() => {
    return () => {
      disconnectAllRooms();
    };
  }, [disconnectAllRooms]);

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

  const handleOpenSettings = useCallback(() => {
    clearAuthError();
    setActiveDrawer("settings");
  }, [clearAuthError]);

  const handleOpenInfo = useCallback(() => {
    setActiveDrawer("info");
  }, []);

  const handleOpenMembers = useCallback(() => {
    setActiveDrawer("members");
  }, []);

  const handleCloseDrawer = useCallback(() => {
    setActiveDrawer(null);
  }, []);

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
      ? "Menghubungkan..."
      : connectionStatus === "reconnecting"
        ? "Menyambung ulang..."
        : "Offline";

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
        onSelectRoom={(roomId) => selectRoom(roomId)}
        onOpenSettings={handleOpenSettings}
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
              meetingPhase={activeRoom.phase}
              timerStartedAt={activeRoom.timerStartedAt}
              timerElapsedMs={activeRoom.timerElapsedMs}
              timerRunning={activeRoom.timerRunning}
              onBack={() => selectRoom(null)}
              onOpenMembers={handleOpenMembers}
              onOpenInfo={handleOpenInfo}
            />

            {/* Thin WS status banner */}
            {showConnectionBanner && (
              <div
                role="status"
                aria-live="polite"
                className="flex min-w-0 shrink-0 items-center justify-center gap-1.5 border-b border-amber-500/20 bg-amber-500/12 px-2.5 py-1 text-[11.5px] font-medium text-amber-800 md:px-3.5 dark:text-amber-300"
              >
                <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{bannerText}</span>
              </div>
            )}

            {/* Subtle optional guest account upgrade badge */}
            {isGuest && (
              <div className="flex min-w-0 shrink-0 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-2.5 py-1.5 text-[11.5px] md:px-3.5 dark:border-zinc-800 dark:bg-zinc-900/70">
                <span className="min-w-0 truncate text-zinc-600 dark:text-zinc-300">
                  Mode tamu
                </span>
                <button
                  type="button"
                  onClick={handleOpenSettings}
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
                className="min-w-0 shrink-0 break-words border-b border-red-500/20 bg-red-500/10 px-2.5 py-1.5 text-center text-[11.5px] font-medium text-red-700 md:px-3.5 dark:text-red-300"
              >
                {geoNotice ?? chatError}
              </div>
            )}

            {/* Message area + floating Notulen & composer overlays */}
            <div className="relative flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden">
              {isBoardRoom && (
                <FloatingMinutesButton
                  isGenerating={Boolean(isGeneratingMinutes[activeRoom.roomId])}
                  onGenerateMinutes={() => requestMinutes(activeRoom.roomId)}
                />
              )}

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
                mentionCandidates={activePersonas}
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
          <div className="flex h-full flex-col items-center justify-center px-6 text-center text-zinc-500 dark:text-zinc-400">
            <p className="text-sm font-medium text-zinc-600 dark:text-zinc-300">
              Pilih obrolan
            </p>
          </div>
        )}
      </main>

      {/* Separated Drawers: App Settings (left), Group Info, Group Members */}
      <AppSettingsDrawer
        open={activeDrawer === "settings"}
        onClose={handleCloseDrawer}
        user={user}
        authMode={authMode}
        locationEnabled={locationEnabled}
        isSyncingLocation={isSyncingLocation}
        onToggleLocation={handleToggleLocation}
        isAuthenticating={isAuthenticating}
        authError={authError}
        onClaimGuest={claimGuest}
        onLogout={logout}
      />

      {activeRoom && (
        <>
          <GroupInfoDrawer
            open={activeDrawer === "info"}
            onClose={handleCloseDrawer}
            roomTitle={activeRoom.name}
            roomType={activeRoom.type}
            personas={activePersonas}
            onOpenMembers={handleOpenMembers}
          />

          <GroupMembersDrawer
            open={activeDrawer === "members"}
            onClose={handleCloseDrawer}
            roomTitle={activeRoom.name}
            personas={activePersonas}
            typingSpeakers={activeTyping}
          />
        </>
      )}
    </div>
  );
}
