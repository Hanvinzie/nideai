import { create } from "zustand";
import type {
  AnySpeakerId,
  AttachmentUploadResponse,
  BoardAgendaResponse,
  BoardMinutesArchiveItem,
  BoardMinutesListResponse,
  BoardMinutesResponse,
  BoardStopResponse,
  BoardTimerAction,
  BoardTimerControlResponse,
  BoardVoteResponse,
  CreateRoomRequest,
  DeleteRoomMemoryResponse,
  DeleteRoomResponse,
  GetMessagesResponse,
  LocationSyncRequest,
  Message,
  MessageAttachment,
  RoomMemoryResponse,
  RoomSummary,
  SearchMessagesResponse,
  ToggleReactionResponse,
  UpdateRoomMemoryRequest,
  WsServerEvent,
} from "@app/shared-contracts";
import { BOARD_CHAIRMAN, BOARD_PERSONAS } from "@/config/boardPersonas";
import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  apiPut,
  apiUploadForm,
} from "@/lib/api-client";
import { ChatWsClient, type WsConnectionStatus } from "@/lib/ws-client";
import {
  appendRoomMessage,
  createInitialRoomState,
  markRoomAsRead,
  updateRoomMessage,
  type Message as RoomMessage,
  type RoleId,
  type RoomsStateMap,
  type RoomState,
} from "@/types/chat";

export type ChatMessageItem = Message & {
  client_msg_id?: string;
  delivery_status?: "sending" | "sent" | "failed";
  isStreaming?: boolean;
};

type RoomCursorState = {
  nextCursor: string | null;
  hasMore: boolean;
  isLoadingHistory: boolean;
  isLoadingMore: boolean;
};

type LocationSyncApiResponse = {
  synced: boolean;
  updated: boolean;
  distance_meters: number | null;
  geohash6: string;
  updated_at: string;
};

const EMPTY_CURSOR: RoomCursorState = {
  nextCursor: null,
  hasMore: false,
  isLoadingHistory: false,
  isLoadingMore: false,
};

export type ChatState = {
  rooms: RoomsStateMap;
  roomOrder: string[];
  activeRoomId: string | null;
  roomMessages: Record<string, ChatMessageItem[]>;
  roomCursors: Record<string, RoomCursorState>;
  roomTyping: Record<string, AnySpeakerId[]>;
  roomWaveIds: Record<string, string | null>;
  roomConnectionStatus: Record<string, WsConnectionStatus>;
  replyTarget: ChatMessageItem | null;
  locationEnabled: boolean;
  isSyncingLocation: boolean;
  lastLocationGeohash: string | null;
  error: string | null;
  isGeneratingMinutes: Record<string, boolean>;
  isVoting: Record<string, boolean>;
  isManagingRoom: boolean;
  minutesArchive: Record<string, BoardMinutesArchiveItem[]>;
  isLoadingMinutesArchive: Record<string, boolean>;
  roomMemory: Record<string, RoomMemoryResponse>;
  isLoadingMemory: Record<string, boolean>;
  isSavingMemory: Record<string, boolean>;
  isUploadingAttachment: Record<string, boolean>;

  initRooms: (summaries: readonly RoomSummary[], isDesktop: boolean) => Promise<void>;
  selectRoom: (roomId: string | null) => void;
  disconnectAllRooms: () => void;
  loadMessages: (roomId: string) => Promise<void>;
  loadMoreMessages: (roomId: string) => Promise<void>;
  sendMessage: (
    roomId: string,
    text: string,
    userId: string,
    attachment?: MessageAttachment | null,
  ) => void;
  uploadAttachment: (
    roomId: string,
    file: File,
    previewDataUrl?: string | null,
  ) => Promise<MessageAttachment | null>;
  toggleReaction: (
    roomId: string,
    messageId: string,
    emoji: string,
  ) => Promise<void>;
  searchMessages: (
    roomId: string,
    query: string,
    senderId?: string,
  ) => Promise<Message[]>;
  loadRoomMemory: (roomId: string) => Promise<RoomMemoryResponse | null>;
  updateRoomMemory: (
    roomId: string,
    payload: UpdateRoomMemoryRequest,
  ) => Promise<RoomMemoryResponse | null>;
  clearRoomMemory: (roomId: string) => Promise<boolean>;
  interruptTurn: (roomId: string) => void;
  createBoardRoom: (payload: CreateRoomRequest) => Promise<RoomSummary | null>;
  renameRoom: (roomId: string, name: string) => Promise<boolean>;
  deleteRoom: (roomId: string) => Promise<boolean>;
  resetRoom: (roomId: string) => Promise<boolean>;
  updateAgenda: (roomId: string, agenda: string) => Promise<void>;
  updateAgendas: (roomId: string, agendas: string[]) => Promise<void>;
  controlBoardTimer: (roomId: string, action: BoardTimerAction) => Promise<void>;
  requestBoardVote: (
    roomId: string,
    topic?: string,
  ) => Promise<BoardVoteResponse | null>;
  stopBoardRoom: (roomId: string) => Promise<void>;
  requestMinutes: (roomId: string) => Promise<BoardMinutesResponse | null>;
  loadMinutesArchive: (roomId: string) => Promise<BoardMinutesArchiveItem[]>;
  setReplyTarget: (message: ChatMessageItem | null) => void;
  clearError: () => void;
  syncLocation: (coords: LocationSyncRequest) => Promise<void>;
  clearLocation: () => Promise<void>;
  handleServerEvent: (roomId: string, event: WsServerEvent) => void;
  reset: () => void;
};

const wsClients = new Map<string, ChatWsClient>();

function getClientTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Jakarta";
  } catch {
    return "Asia/Jakarta";
  }
}

const BOARD_SHORT_ROLES: Record<string, string> = {
  moderator: "Moderator",
  ceo: "CEO",
  cmo: "CMO",
  cto: "CTO",
  cfo: "CFO",
  ciso: "CISO",
  coo: "COO",
  secretary: "Sekretaris",
};

function resolveSenderName(senderId: string, senderType: "user" | "ai"): string {
  if (senderType === "user" || senderId === "chairman") {
    return BOARD_CHAIRMAN.name;
  }
  const boardPersona = BOARD_PERSONAS[senderId as keyof typeof BOARD_PERSONAS];
  if (boardPersona) {
    const shortRole = BOARD_SHORT_ROLES[senderId];
    return shortRole ? `${boardPersona.name} - ${shortRole}` : boardPersona.name;
  }
  return senderId.replace(/^ai_/, "");
}

function ensureWsClient(roomId: string): ChatWsClient {
  let client = wsClients.get(roomId);
  if (!client) {
    client = new ChatWsClient({
      onEvent: (event) => {
        useChatStore.getState().handleServerEvent(roomId, event);
      },
      onStatusChange: (status) => {
        useChatStore.setState((state) => ({
          roomConnectionStatus: {
            ...state.roomConnectionStatus,
            [roomId]: status,
          },
        }));
      },
    });
    wsClients.set(roomId, client);
  }
  return client;
}

function sortChronological(items: readonly ChatMessageItem[]): ChatMessageItem[] {
  return [...items].sort((a, b) => {
    const timeDiff =
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return a.id.localeCompare(b.id);
  });
}

function mergeMessages(
  existing: readonly ChatMessageItem[],
  incoming: readonly ChatMessageItem[],
): ChatMessageItem[] {
  const byId = new Map<string, ChatMessageItem>();
  for (const msg of existing) {
    byId.set(msg.id, msg);
  }
  for (const msg of incoming) {
    byId.set(msg.id, msg);
  }
  return sortChronological(Array.from(byId.values()));
}

function toRoomMessage(msg: ChatMessageItem): RoomMessage {
  return {
    id: msg.id,
    roomId: msg.room_id,
    senderId: msg.sender_id,
    senderName: resolveSenderName(msg.sender_id, msg.sender_type),
    content: msg.canonical_text,
    timestamp: new Date(msg.created_at).getTime(),
    isStreaming: msg.isStreaming,
  };
}

function updateSingleRoom(
  rooms: RoomsStateMap,
  roomId: string,
  updater: (room: RoomState) => RoomState,
): RoomsStateMap {
  const current = rooms[roomId];
  if (!current) {
    return rooms;
  }
  return {
    ...rooms,
    [roomId]: updater(current),
  };
}

export const useChatStore = create<ChatState>((set, get) => ({
  rooms: {},
  roomOrder: [],
  activeRoomId: null,
  roomMessages: {},
  roomCursors: {},
  roomTyping: {},
  roomWaveIds: {},
  roomConnectionStatus: {},
  replyTarget: null,
  locationEnabled: false,
  isSyncingLocation: false,
  lastLocationGeohash: null,
  error: null,
  isGeneratingMinutes: {},
  isVoting: {},
  isManagingRoom: false,
  minutesArchive: {},
  isLoadingMinutesArchive: {},
  roomMemory: {},
  isLoadingMemory: {},
  isSavingMemory: {},
  isUploadingAttachment: {},

  initRooms: async (summaries, isDesktop) => {
    if (summaries.length === 0) {
      return;
    }

    set((state) => {
      const nextRooms: RoomsStateMap = { ...state.rooms };
      const nextMessages = { ...state.roomMessages };
      const nextCursors = { ...state.roomCursors };
      const nextTyping = { ...state.roomTyping };
      const nextOrder: string[] = [];
      const sortedSummaries = [...summaries].sort((a, b) => {
        if (a.type === b.type) return 0;
        return a.type === "board_meeting" ? -1 : 1;
      });

      for (const summary of sortedSummaries) {
        nextOrder.push(summary.id);
        const existing = nextRooms[summary.id];
        if (!existing) {
          const initial = createInitialRoomState({
            roomId: summary.id,
            name: summary.name,
            type: summary.type,
            agenda: summary.agenda ?? "",
          });
          initial.currentRebuttalRound = summary.current_rebuttal_round ?? 0;
          initial.maxRebuttalRounds =
            summary.max_rebuttal_rounds ??
            (summary.type === "board_meeting" ? 2 : 0);
          if (summary.type === "board_meeting") {
            initial.agendas = summary.agendas ?? [];
            initial.phase = summary.phase ?? "planning";
            initial.timerStartedAt = summary.timer_started_at ?? null;
            initial.timerElapsedMs = summary.timer_elapsed_ms ?? 0;
            initial.timerRunning = summary.timer_running ?? false;
          }
          if (summary.last_message_preview) {
            initial.messages = [
              {
                id: `preview_${summary.id}`,
                roomId: summary.id,
                senderId: "system",
                senderName: summary.name,
                content: summary.last_message_preview,
                timestamp: new Date(summary.last_message_at).getTime(),
              },
            ];
          }
          nextRooms[summary.id] = initial;
        } else if (!existing.agenda && summary.agenda) {
          nextRooms[summary.id] = {
            ...existing,
            agenda: summary.agenda,
          };
        }

        if (!nextMessages[summary.id]) {
          nextMessages[summary.id] = [];
        }
        if (!nextCursors[summary.id]) {
          nextCursors[summary.id] = { ...EMPTY_CURSOR };
        }
        if (!nextTyping[summary.id]) {
          nextTyping[summary.id] = [];
        }
      }

      const boardRoom = summaries.find((s) => s.type === "board_meeting");
      const defaultActiveId = isDesktop
        ? (boardRoom?.id ?? summaries[0]!.id)
        : null;
      const nextActiveId =
        state.activeRoomId && nextRooms[state.activeRoomId]
          ? state.activeRoomId
          : defaultActiveId;

      return {
        rooms: nextActiveId ? markRoomAsRead(nextRooms, nextActiveId) : nextRooms,
        roomOrder: nextOrder,
        activeRoomId: nextActiveId,
        roomMessages: nextMessages,
        roomCursors: nextCursors,
        roomTyping: nextTyping,
      };
    });

    // Connect and load ALL rooms in parallel so background rooms keep working
    await Promise.all(
      summaries.map(async (summary) => {
        const client = ensureWsClient(summary.id);
        await Promise.all([
          get().loadMessages(summary.id),
          client.connect(summary.id),
        ]);
      }),
    );
  },

  selectRoom: (roomId) => {
    set((state) => ({
      activeRoomId: roomId,
      replyTarget: null,
      rooms: roomId ? markRoomAsRead(state.rooms, roomId) : state.rooms,
    }));
  },

  disconnectAllRooms: () => {
    for (const client of wsClients.values()) {
      client.disconnect();
    }
    wsClients.clear();
  },

  loadMessages: async (roomId) => {
    set((state) => ({
      roomCursors: {
        ...state.roomCursors,
        [roomId]: {
          ...(state.roomCursors[roomId] ?? EMPTY_CURSOR),
          isLoadingHistory: true,
        },
      },
      error: null,
    }));

    try {
      const data = await apiGet<GetMessagesResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/messages?limit=30`,
      );
      set((state) => {
        const merged = mergeMessages(state.roomMessages[roomId] ?? [], data.messages);
        return {
          roomMessages: {
            ...state.roomMessages,
            [roomId]: merged,
          },
          rooms: updateSingleRoom(state.rooms, roomId, (room) => ({
            ...room,
            messages: merged.map(toRoomMessage),
          })),
          roomCursors: {
            ...state.roomCursors,
            [roomId]: {
              nextCursor: data.next_cursor,
              hasMore: Boolean(data.next_cursor),
              isLoadingHistory: false,
              isLoadingMore: false,
            },
          },
        };
      });
    } catch (error) {
      set((state) => ({
        roomCursors: {
          ...state.roomCursors,
          [roomId]: {
            ...(state.roomCursors[roomId] ?? EMPTY_CURSOR),
            isLoadingHistory: false,
          },
        },
        error:
          error instanceof Error
            ? error.message
            : "Gagal memuat riwayat percakapan.",
      }));
    }
  },

  loadMoreMessages: async (roomId) => {
    const cursorState = get().roomCursors[roomId];
    if (
      !cursorState ||
      !cursorState.nextCursor ||
      cursorState.isLoadingMore ||
      !cursorState.hasMore
    ) {
      return;
    }

    set((state) => ({
      roomCursors: {
        ...state.roomCursors,
        [roomId]: {
          ...cursorState,
          isLoadingMore: true,
        },
      },
    }));

    try {
      const data = await apiGet<GetMessagesResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/messages?cursor=${encodeURIComponent(cursorState.nextCursor)}&limit=30`,
      );
      set((state) => {
        const merged = mergeMessages(state.roomMessages[roomId] ?? [], data.messages);
        return {
          roomMessages: {
            ...state.roomMessages,
            [roomId]: merged,
          },
          rooms: updateSingleRoom(state.rooms, roomId, (room) => ({
            ...room,
            messages: merged.map(toRoomMessage),
          })),
          roomCursors: {
            ...state.roomCursors,
            [roomId]: {
              nextCursor: data.next_cursor,
              hasMore: Boolean(data.next_cursor),
              isLoadingHistory: false,
              isLoadingMore: false,
            },
          },
        };
      });
    } catch {
      set((state) => ({
        roomCursors: {
          ...state.roomCursors,
          [roomId]: {
            ...(state.roomCursors[roomId] ?? EMPTY_CURSOR),
            isLoadingMore: false,
          },
        },
      }));
    }
  },

  sendMessage: (roomId, rawText, userId, attachment = null) => {
    const trimmedText = rawText.trim();
    const room = get().rooms[roomId];
    if ((!trimmedText && !attachment) || !room) {
      return;
    }
    const text =
      trimmedText || (attachment ? `[Lampiran: ${attachment.file_name}]` : "");

    const { replyTarget } = get();
    const clientMsgId = `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const replyToId =
      replyTarget &&
      replyTarget.room_id === roomId &&
      replyTarget.delivery_status !== "sending"
        ? replyTarget.id
        : null;

    const senderId = room.type === "board_meeting" ? "chairman" : userId;
    const optimisticMessage: ChatMessageItem = {
      id: clientMsgId,
      room_id: roomId,
      sender_type: "user",
      sender_id: senderId,
      reply_to_message_id: replyToId,
      display_bubbles: [text.slice(0, 280)],
      canonical_text: text,
      place_card: null,
      attachment: attachment ?? null,
      reactions: [],
      created_at: new Date().toISOString(),
      client_msg_id: clientMsgId,
      delivery_status: "sending",
    };

    const client = ensureWsClient(roomId);
    const sent = client.sendMessage({
      client_msg_id: clientMsgId,
      text: trimmedText,
      reply_to_message_id: replyToId,
      attachment_id: attachment?.id ?? null,
      timezone: getClientTimezone(),
    });

    const isTimerOrEndCmd =
      room.type === "board_meeting" &&
      (/\b(?:reset|ulang(?:i)?|nolkan)\s*(?:timer|waktu)(?:\s*rapat)?\b/i.test(
        text,
      ) ||
        /\b(?:pause|jeda)\s*(?:timer|waktu|rapat|diskusi)?\b/i.test(text) ||
        /\bistirahat\s+(?:dulu|sebentar)\b/i.test(text) ||
        /\b(?:resume|lanjut(?:kan)?)\s*(?:timer|waktu|rapat|diskusi)\b/i.test(
          text,
        ) ||
        /\b(?:tutup\s+rapat|selesai(?:kan)?\s+rapat|akhiri\s+rapat|rapat\s+selesai|sudahi\s+rapat)\b/i.test(
          text,
        ));

    const isConcluding =
      room.type === "board_meeting" &&
      !isTimerOrEndCmd &&
      (/^(?:stop|cukup|sudahi|veto|batal|selesai|oke\s+fix|deal)[.!\s]*$/i.test(
        text,
      ) ||
        /\b(?:saya\s+putuskan|chairman\s+putuskan|keputusan\s+akhir|sudahi\s+pembahasan|hentikan\s+diskusi|cukup\s+sampai\s+sini|saya\s+veto)\b/i.test(
          text,
        ));

    // Automatic Chairman veto: abort any ongoing AI discussion immediately on interrupt
    if (room.type === "board_meeting" && room.abortController) {
      room.abortController.abort();
    }

    const controller =
      room.type === "board_meeting" && sent && !isConcluding
        ? new AbortController()
        : null;

    set((state) => {
      const nextMsg: ChatMessageItem = {
        ...optimisticMessage,
        delivery_status: sent ? "sending" : "failed",
      };
      const existingList = state.roomMessages[roomId] ?? [];
      return {
        roomMessages: {
          ...state.roomMessages,
          [roomId]: [...existingList, nextMsg],
        },
        rooms: updateSingleRoom(
          appendRoomMessage(state.rooms, toRoomMessage(nextMsg), roomId),
          roomId,
          (curr) => ({
            ...curr,
            ...(room.type === "board_meeting"
              ? {
                  isProcessing: Boolean(controller),
                  currentRebuttalRound: 0,
                  activeSpeakers: [],
                  abortController: controller,
                }
              : {}),
          }),
        ),
        replyTarget: null,
        roomTyping: {
          ...state.roomTyping,
          [roomId]: [],
        },
      };
    });
  },

  uploadAttachment: async (roomId, file, previewDataUrl = null) => {
    set((state) => ({
      isUploadingAttachment: {
        ...state.isUploadingAttachment,
        [roomId]: true,
      },
      error: null,
    }));
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (previewDataUrl) {
        formData.append("preview_data_url", previewDataUrl);
      }
      const res = await apiUploadForm<AttachmentUploadResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/attachments`,
        formData,
      );
      return res.attachment;
    } catch (error) {
      set({
        error:
          error instanceof Error ? error.message : "Gagal mengunggah lampiran.",
      });
      return null;
    } finally {
      set((state) => ({
        isUploadingAttachment: {
          ...state.isUploadingAttachment,
          [roomId]: false,
        },
      }));
    }
  },

  toggleReaction: async (roomId, messageId, rawEmoji) => {
    const emoji = rawEmoji.trim();
    if (!emoji) return;

    const prevList = get().roomMessages[roomId] ?? [];
    const targetMsg = prevList.find((m) => m.id === messageId);
    if (!targetMsg || targetMsg.delivery_status === "sending") return;

    const previousReactions = targetMsg.reactions;
    const exists = previousReactions.some(
      (r) => r.speaker_id === "user" && r.emoji === emoji,
    );
    const optimisticReactions = exists
      ? previousReactions.filter(
          (r) => !(r.speaker_id === "user" && r.emoji === emoji),
        )
      : [
          ...previousReactions,
          {
            emoji,
            speaker_id: "user" as const,
            created_at: new Date().toISOString(),
          },
        ];

    // Optimistic update
    set((state) => ({
      roomMessages: {
        ...state.roomMessages,
        [roomId]: (state.roomMessages[roomId] ?? []).map((m) =>
          m.id === messageId ? { ...m, reactions: optimisticReactions } : m,
        ),
      },
    }));

    try {
      const data = await apiPost<ToggleReactionResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(messageId)}/reactions`,
        { emoji },
      );
      set((state) => ({
        roomMessages: {
          ...state.roomMessages,
          [roomId]: (state.roomMessages[roomId] ?? []).map((m) =>
            m.id === messageId ? { ...m, reactions: data.reactions } : m,
          ),
        },
      }));
    } catch {
      // Rollback on failure
      set((state) => ({
        roomMessages: {
          ...state.roomMessages,
          [roomId]: (state.roomMessages[roomId] ?? []).map((m) =>
            m.id === messageId ? { ...m, reactions: previousReactions } : m,
          ),
        },
      }));
    }
  },

  searchMessages: async (roomId, rawQuery, senderId) => {
    const q = rawQuery.trim();
    const sender = senderId?.trim() ?? "";
    if (!q && !sender) return [];

    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (sender) params.set("sender_id", sender);
    params.set("limit", "30");

    try {
      const data = await apiGet<SearchMessagesResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/messages/search?${params.toString()}`,
      );
      return data.messages;
    } catch {
      return [];
    }
  },

  loadRoomMemory: async (roomId) => {
    set((state) => ({
      isLoadingMemory: { ...state.isLoadingMemory, [roomId]: true },
    }));
    try {
      const data = await apiGet<RoomMemoryResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/memory`,
      );
      set((state) => ({
        roomMemory: { ...state.roomMemory, [roomId]: data },
        isLoadingMemory: { ...state.isLoadingMemory, [roomId]: false },
      }));
      return data;
    } catch {
      set((state) => ({
        isLoadingMemory: { ...state.isLoadingMemory, [roomId]: false },
      }));
      return get().roomMemory[roomId] ?? null;
    }
  },

  updateRoomMemory: async (roomId, payload) => {
    set((state) => ({
      isSavingMemory: { ...state.isSavingMemory, [roomId]: true },
      error: null,
    }));
    try {
      const data = await apiPut<RoomMemoryResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/memory`,
        payload,
      );
      set((state) => ({
        roomMemory: { ...state.roomMemory, [roomId]: data },
        isSavingMemory: { ...state.isSavingMemory, [roomId]: false },
      }));
      return data;
    } catch (error) {
      set((state) => ({
        isSavingMemory: { ...state.isSavingMemory, [roomId]: false },
        error:
          error instanceof Error ? error.message : "Gagal menyimpan memori AI.",
      }));
      return null;
    }
  },

  clearRoomMemory: async (roomId) => {
    set((state) => ({
      isSavingMemory: { ...state.isSavingMemory, [roomId]: true },
      error: null,
    }));
    try {
      await apiDelete<DeleteRoomMemoryResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/memory`,
      );
      set((state) => ({
        roomMemory: {
          ...state.roomMemory,
          [roomId]: {
            room_id: roomId,
            summary_text: "",
            user_facts: {
              preferences: [],
              recent_concerns: [],
              personal_notes: [],
              timeline_events: [],
            },
            updated_at: null,
          },
        },
        isSavingMemory: { ...state.isSavingMemory, [roomId]: false },
      }));
      return true;
    } catch (error) {
      set((state) => ({
        isSavingMemory: { ...state.isSavingMemory, [roomId]: false },
        error:
          error instanceof Error ? error.message : "Gagal menghapus memori AI.",
      }));
      return false;
    }
  },

  interruptTurn: (roomId) => {
    const waveId = get().roomWaveIds[roomId];
    if (!waveId) {
      return;
    }
    wsClients.get(roomId)?.interruptTurn(waveId);
    set((state) => ({
      roomTyping: { ...state.roomTyping, [roomId]: [] },
      roomWaveIds: { ...state.roomWaveIds, [roomId]: null },
      rooms: updateSingleRoom(state.rooms, roomId, (room) => ({
        ...room,
        isProcessing: false,
        activeSpeakers: [],
      })),
    }));
  },

  createBoardRoom: async (payload) => {
    set({ isManagingRoom: true, error: null });
    try {
      const summary = await apiPost<RoomSummary>("/v1/rooms", payload);
      const initial = createInitialRoomState({
        roomId: summary.id,
        name: summary.name,
        type: summary.type,
        agenda: summary.agenda ?? "",
      });
      initial.agendas = summary.agendas ?? [];
      initial.phase = summary.phase ?? "planning";
      initial.timerStartedAt = summary.timer_started_at ?? null;
      initial.timerElapsedMs = summary.timer_elapsed_ms ?? 0;
      initial.timerRunning = summary.timer_running ?? false;

      set((state) => ({
        rooms: { ...state.rooms, [summary.id]: initial },
        roomOrder: [
          summary.id,
          ...state.roomOrder.filter((id) => id !== summary.id),
        ],
        activeRoomId: summary.id,
        roomMessages: { ...state.roomMessages, [summary.id]: [] },
        roomCursors: { ...state.roomCursors, [summary.id]: { ...EMPTY_CURSOR } },
        roomTyping: { ...state.roomTyping, [summary.id]: [] },
        replyTarget: null,
        isManagingRoom: false,
      }));

      const client = ensureWsClient(summary.id);
      await Promise.all([get().loadMessages(summary.id), client.connect(summary.id)]);
      return summary;
    } catch (error) {
      set({
        isManagingRoom: false,
        error:
          error instanceof Error ? error.message : "Gagal membuat ruang rapat baru.",
      });
      return null;
    }
  },

  renameRoom: async (roomId, rawName) => {
    const name = rawName.trim().slice(0, 100);
    if (!name) return false;
    set({ isManagingRoom: true, error: null });
    try {
      const updated = await apiPatch<RoomSummary>(
        `/v1/rooms/${encodeURIComponent(roomId)}`,
        { name },
      );
      set((state) => ({
        rooms: updateSingleRoom(state.rooms, roomId, (room) => ({
          ...room,
          name: updated.name,
        })),
        isManagingRoom: false,
      }));
      return true;
    } catch (error) {
      set({
        isManagingRoom: false,
        error:
          error instanceof Error ? error.message : "Gagal mengubah nama rapat.",
      });
      return false;
    }
  },

  deleteRoom: async (roomId) => {
    set({ isManagingRoom: true, error: null });
    try {
      await apiDelete<DeleteRoomResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}`,
      );
      const client = wsClients.get(roomId);
      if (client) {
        client.disconnect();
        wsClients.delete(roomId);
      }

      set((state) => {
        const nextRooms = { ...state.rooms };
        delete nextRooms[roomId];
        const nextMessages = { ...state.roomMessages };
        delete nextMessages[roomId];
        const nextCursors = { ...state.roomCursors };
        delete nextCursors[roomId];
        const nextTyping = { ...state.roomTyping };
        delete nextTyping[roomId];
        const nextArchive = { ...state.minutesArchive };
        delete nextArchive[roomId];

        const nextOrder = state.roomOrder.filter((id) => id !== roomId);
        const nextActiveId =
          state.activeRoomId === roomId ? (nextOrder[0] ?? null) : state.activeRoomId;

        return {
          rooms: nextRooms,
          roomOrder: nextOrder,
          activeRoomId: nextActiveId,
          roomMessages: nextMessages,
          roomCursors: nextCursors,
          roomTyping: nextTyping,
          minutesArchive: nextArchive,
          replyTarget: state.activeRoomId === roomId ? null : state.replyTarget,
          isManagingRoom: false,
        };
      });
      return true;
    } catch (error) {
      set({
        isManagingRoom: false,
        error:
          error instanceof Error ? error.message : "Gagal menghapus ruang rapat.",
      });
      return false;
    }
  },

  resetRoom: async (roomId) => {
    set({ isManagingRoom: true, error: null });
    try {
      await apiPost<{ reset: true; room_id: string; deleted_messages: number }>(
        `/v1/rooms/${encodeURIComponent(roomId)}/reset`,
        {},
      );
      set((state) => ({
        roomMessages: { ...state.roomMessages, [roomId]: [] },
        roomCursors: {
          ...state.roomCursors,
          [roomId]: { ...EMPTY_CURSOR },
        },
        roomTyping: { ...state.roomTyping, [roomId]: [] },
        minutesArchive: { ...state.minutesArchive, [roomId]: [] },
        replyTarget: state.activeRoomId === roomId ? null : state.replyTarget,
        rooms: updateSingleRoom(state.rooms, roomId, (room) => ({
          ...room,
          messages: [],
          agenda: "",
          agendas: [],
          phase: room.type === "board_meeting" ? "planning" : undefined,
          timerStartedAt: null,
          timerElapsedMs: 0,
          timerRunning: false,
          isProcessing: false,
          currentRebuttalRound: 0,
          activeSpeakers: [],
          abortController: null,
        })),
        isManagingRoom: false,
      }));
      return true;
    } catch (error) {
      set({
        isManagingRoom: false,
        error:
          error instanceof Error ? error.message : "Gagal membersihkan obrolan.",
      });
      return false;
    }
  },

  updateAgenda: async (roomId, rawAgenda) => {
    const agenda = rawAgenda.trim().slice(0, 500);
    set((state) => ({
      rooms: updateSingleRoom(state.rooms, roomId, (room) => ({
        ...room,
        agenda,
      })),
    }));

    try {
      const data = await apiPost<BoardAgendaResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/agenda`,
        { agenda },
      );
      set((state) => ({
        rooms: updateSingleRoom(state.rooms, roomId, (room) => ({
          ...room,
          agenda: data.agenda,
          ...(data.agendas ? { agendas: data.agendas } : {}),
        })),
      }));
    } catch (error) {
      set({
        error:
          error instanceof Error ? error.message : "Gagal menyimpan agenda rapat.",
      });
    }
  },

  updateAgendas: async (roomId, rawAgendas) => {
    const agendas = rawAgendas
      .map((item) => item.trim().slice(0, 200))
      .filter((item) => item.length > 0)
      .slice(0, 8);
    set((state) => ({
      rooms: updateSingleRoom(state.rooms, roomId, (room) => ({
        ...room,
        agendas,
        agenda: agendas.join("; ").slice(0, 500),
      })),
    }));

    try {
      const data = await apiPost<BoardAgendaResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/agendas`,
        { agendas },
      );
      set((state) => ({
        rooms: updateSingleRoom(state.rooms, roomId, (room) => ({
          ...room,
          agenda: data.agenda,
          agendas: data.agendas ?? agendas,
        })),
      }));
    } catch (error) {
      set({
        error:
          error instanceof Error
            ? error.message
            : "Gagal memperbarui daftar agenda.",
      });
    }
  },

  controlBoardTimer: async (roomId, action) => {
    set({ error: null });
    try {
      const data = await apiPost<BoardTimerControlResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/timer`,
        { action },
      );
      set((state) => ({
        rooms: updateSingleRoom(state.rooms, roomId, (room) => ({
          ...room,
          phase: data.phase,
          timerStartedAt: data.timer_started_at,
          timerElapsedMs: data.timer_elapsed_ms,
          timerRunning: data.timer_running,
          ...(action === "end" ? { isProcessing: false, activeSpeakers: [] } : {}),
        })),
      }));
    } catch (error) {
      set({
        error:
          error instanceof Error
            ? error.message
            : "Gagal mengubah status timer rapat.",
      });
    }
  },

  requestBoardVote: async (roomId, topic) => {
    set((state) => ({
      isVoting: { ...state.isVoting, [roomId]: true },
      error: null,
    }));

    try {
      const data = await apiPost<BoardVoteResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/vote`,
        topic?.trim() ? { topic: topic.trim() } : {},
      );

      // Ensure message appears even if WS event hasn't arrived yet (idempotent by id)
      set((state) => {
        const existingList = state.roomMessages[roomId] ?? [];
        if (existingList.some((m) => m.id === data.message_id)) {
          return state;
        }
        const vc = data.vote_card;
        const text = `Hasil Voting Direksi (${vc.topic}): ${vc.counts.approve} Setuju, ${vc.counts.conditional} Bersyarat, ${vc.counts.reject} Tidak Setuju. ${vc.summary}`;
        const voteMsg: ChatMessageItem = {
          id: data.message_id,
          room_id: roomId,
          sender_type: "ai",
          sender_id: "moderator",
          reply_to_message_id: null,
          display_bubbles: [text.slice(0, 280)],
          canonical_text: text,
          place_card: null,
          vote_card: vc,
          reactions: [],
          created_at: data.created_at,
          delivery_status: "sent",
        };
        return {
          roomMessages: {
            ...state.roomMessages,
            [roomId]: [...existingList, voteMsg],
          },
          rooms: appendRoomMessage(
            state.rooms,
            toRoomMessage(voteMsg),
            state.activeRoomId,
          ),
        };
      });

      return data;
    } catch (error) {
      set({
        error:
          error instanceof Error
            ? error.message
            : "Gagal meminta voting direksi.",
      });
      return null;
    } finally {
      set((state) => ({
        isVoting: { ...state.isVoting, [roomId]: false },
      }));
    }
  },

  stopBoardRoom: async (roomId) => {
    const room = get().rooms[roomId];
    room?.abortController?.abort();

    const waveId = get().roomWaveIds[roomId];
    if (waveId) {
      wsClients.get(roomId)?.interruptTurn(waveId);
    }

    set((state) => ({
      roomTyping: { ...state.roomTyping, [roomId]: [] },
      rooms: updateSingleRoom(state.rooms, roomId, (curr) => ({
        ...curr,
        isProcessing: false,
        activeSpeakers: [],
        abortController: null,
      })),
    }));

    try {
      await apiPost<BoardStopResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/stop`,
        {},
      );
    } catch {
      // Best-effort backend stop call
    }
  },

  requestMinutes: async (roomId) => {
    set((state) => ({
      isGeneratingMinutes: { ...state.isGeneratingMinutes, [roomId]: true },
      error: null,
    }));

    try {
      const data = await apiPost<BoardMinutesResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/minutes`,
        {},
      );
      set((state) => {
        const existing = state.minutesArchive[roomId] ?? [];
        const newItem: BoardMinutesArchiveItem = {
          message_id: data.message_id,
          markdown: data.markdown,
          agenda: data.agenda ?? state.rooms[roomId]?.agenda ?? "",
          created_at: data.created_at,
        };
        const deduped = [
          newItem,
          ...existing.filter((item) => item.message_id !== data.message_id),
        ];
        return {
          minutesArchive: {
            ...state.minutesArchive,
            [roomId]: deduped,
          },
        };
      });
      return data;
    } catch (error) {
      set({
        error:
          error instanceof Error ? error.message : "Gagal menyusun notulen rapat.",
      });
      return null;
    } finally {
      set((state) => ({
        isGeneratingMinutes: { ...state.isGeneratingMinutes, [roomId]: false },
      }));
    }
  },

  loadMinutesArchive: async (roomId) => {
    set((state) => ({
      isLoadingMinutesArchive: {
        ...state.isLoadingMinutesArchive,
        [roomId]: true,
      },
    }));
    try {
      const data = await apiGet<BoardMinutesListResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/minutes`,
      );
      set((state) => ({
        minutesArchive: {
          ...state.minutesArchive,
          [roomId]: data.items,
        },
        isLoadingMinutesArchive: {
          ...state.isLoadingMinutesArchive,
          [roomId]: false,
        },
      }));
      return data.items;
    } catch {
      set((state) => ({
        isLoadingMinutesArchive: {
          ...state.isLoadingMinutesArchive,
          [roomId]: false,
        },
      }));
      return get().minutesArchive[roomId] ?? [];
    }
  },

  setReplyTarget: (message) => set({ replyTarget: message }),
  clearError: () => set({ error: null }),

  syncLocation: async (coords) => {
    set({ isSyncingLocation: true });
    try {
      const data = await apiPost<LocationSyncApiResponse>(
        "/v1/location/sync",
        {
          ...coords,
          timezone: coords.timezone ?? getClientTimezone(),
        },
      );
      set({
        locationEnabled: true,
        lastLocationGeohash: data.geohash6,
        isSyncingLocation: false,
      });
    } catch (error) {
      set({
        isSyncingLocation: false,
        error:
          error instanceof Error ? error.message : "Gagal menyinkronkan lokasi.",
      });
    }
  },

  clearLocation: async () => {
    set({ isSyncingLocation: true });
    try {
      await apiDelete<{ cleared: boolean }>("/v1/location/sync");
      set({
        locationEnabled: false,
        lastLocationGeohash: null,
        isSyncingLocation: false,
      });
    } catch {
      set({ isSyncingLocation: false });
    }
  },

  handleServerEvent: (roomId, event) => {
    switch (event.type) {
      case "pong":
        return;

      case "message.ack": {
        const { client_msg_id, message_id, created_at } = event.payload;
        set((state) => {
          const list = (state.roomMessages[roomId] ?? []).map((msg) =>
            msg.client_msg_id === client_msg_id || msg.id === client_msg_id
              ? {
                  ...msg,
                  id: message_id,
                  created_at,
                  delivery_status: "sent" as const,
                }
              : msg,
          );
          return {
            roomMessages: {
              ...state.roomMessages,
              [roomId]: list,
            },
            rooms: updateSingleRoom(state.rooms, roomId, (room) => ({
              ...room,
              messages: room.messages.map((m) =>
                m.id === client_msg_id
                  ? { ...m, id: message_id, timestamp: new Date(created_at).getTime() }
                  : m,
              ),
            })),
          };
        });
        return;
      }

      case "ai.typing": {
        const { wave_id, speaker_id, is_typing } = event.payload;
        set((state) => {
          const nextSet = new Set<AnySpeakerId>(state.roomTyping[roomId] ?? []);
          if (is_typing) {
            nextSet.add(speaker_id);
          } else {
            nextSet.delete(speaker_id);
          }
          const typingList = Array.from(nextSet);
          return {
            roomWaveIds: { ...state.roomWaveIds, [roomId]: wave_id },
            roomTyping: { ...state.roomTyping, [roomId]: typingList },
            rooms: updateSingleRoom(state.rooms, roomId, (room) => ({
              ...room,
              isProcessing:
                room.type === "tongkrongan"
                  ? typingList.length > 0
                  : room.isProcessing || typingList.length > 0,
              activeSpeakers:
                room.type === "board_meeting"
                  ? (typingList as RoleId[])
                  : room.activeSpeakers,
            })),
          };
        });
        return;
      }

      case "message.bubble": {
        const {
          wave_id,
          message_id,
          bubble_index,
          speaker_id,
          reply_to_message_id,
          text,
          place_card,
          created_at,
        } = event.payload;

        set((state) => {
          const existingList = state.roomMessages[roomId] ?? [];
          const existingIndex = existingList.findIndex((m) => m.id === message_id);

          if (existingIndex === -1) {
            const newMessage: ChatMessageItem = {
              id: message_id,
              room_id: roomId,
              sender_type: "ai",
              sender_id: speaker_id,
              reply_to_message_id,
              display_bubbles: [text],
              canonical_text: text,
              place_card,
              reactions: [],
              created_at,
              delivery_status: "sent",
            };
            return {
              roomWaveIds: { ...state.roomWaveIds, [roomId]: wave_id },
              roomMessages: {
                ...state.roomMessages,
                [roomId]: [...existingList, newMessage],
              },
              rooms: appendRoomMessage(
                state.rooms,
                toRoomMessage(newMessage),
                state.activeRoomId,
              ),
            };
          }

          const updated = existingList.map((msg, idx) => {
            if (idx !== existingIndex) {
              return msg;
            }
            const nextBubbles = [...msg.display_bubbles];
            nextBubbles[bubble_index] = text;
            return {
              ...msg,
              display_bubbles: nextBubbles,
              canonical_text: nextBubbles.join(" "),
              place_card: place_card ?? msg.place_card,
            };
          });

          const targetMsg = updated[existingIndex];
          return {
            roomWaveIds: { ...state.roomWaveIds, [roomId]: wave_id },
            roomMessages: {
              ...state.roomMessages,
              [roomId]: updated,
            },
            rooms: targetMsg
              ? updateRoomMessage(state.rooms, roomId, message_id, (curr) => ({
                  ...curr,
                  content: targetMsg.canonical_text,
                }))
              : state.rooms,
          };
        });
        return;
      }

      case "message.chunk": {
        const {
          wave_id,
          message_id,
          speaker_id,
          speaker_name,
          content,
          is_done,
          created_at,
        } = event.payload;

        set((state) => {
          const existingList = state.roomMessages[roomId] ?? [];
          const existingIndex = existingList.findIndex((m) => m.id === message_id);

          if (existingIndex === -1) {
            const newMessage: ChatMessageItem = {
              id: message_id,
              room_id: roomId,
              sender_type: "ai",
              sender_id: speaker_id,
              reply_to_message_id: null,
              display_bubbles: [content.slice(0, 280) || "..."],
              canonical_text: content,
              place_card: null,
              reactions: [],
              created_at,
              delivery_status: "sent",
              isStreaming: !is_done,
            };
            const roomMsg: RoomMessage = {
              id: message_id,
              roomId,
              senderId: speaker_id,
              senderName: resolveSenderName(speaker_id, "ai") || speaker_name,
              content,
              timestamp: new Date(created_at).getTime(),
              isStreaming: !is_done,
            };
            return {
              roomWaveIds: { ...state.roomWaveIds, [roomId]: wave_id },
              roomMessages: {
                ...state.roomMessages,
                [roomId]: [...existingList, newMessage],
              },
              rooms: appendRoomMessage(
                state.rooms,
                roomMsg,
                state.activeRoomId,
              ),
            };
          }

          const updatedList = existingList.map((msg, idx) =>
            idx === existingIndex
              ? {
                  ...msg,
                  display_bubbles: [content.slice(0, 280) || "..."],
                  canonical_text: content,
                  isStreaming: !is_done,
                }
              : msg,
          );

          return {
            roomWaveIds: { ...state.roomWaveIds, [roomId]: wave_id },
            roomMessages: {
              ...state.roomMessages,
              [roomId]: updatedList,
            },
            rooms: updateRoomMessage(state.rooms, roomId, message_id, (curr) => ({
              ...curr,
              content,
              isStreaming: !is_done,
            })),
          };
        });
        return;
      }

      case "board.state": {
        const {
          is_processing,
          current_rebuttal_round,
          max_rebuttal_rounds,
          active_speakers,
          agenda,
          agendas,
          phase,
          timer_started_at,
          timer_elapsed_ms,
          timer_running,
        } = event.payload;

        set((state) => ({
          rooms: updateSingleRoom(state.rooms, roomId, (room) => ({
            ...room,
            isProcessing: is_processing,
            currentRebuttalRound: current_rebuttal_round,
            maxRebuttalRounds: max_rebuttal_rounds,
            activeSpeakers: active_speakers as RoleId[],
            agenda: agenda !== undefined ? agenda : room.agenda,
            agendas: agendas !== undefined ? agendas : room.agendas,
            phase: phase !== undefined ? phase : room.phase,
            timerStartedAt:
              timer_started_at !== undefined
                ? timer_started_at
                : room.timerStartedAt,
            timerElapsedMs:
              timer_elapsed_ms !== undefined
                ? timer_elapsed_ms
                : room.timerElapsedMs,
            timerRunning:
              timer_running !== undefined ? timer_running : room.timerRunning,
            abortController: is_processing ? room.abortController : null,
          })),
        }));
        return;
      }

      case "board.vote": {
        const {
          message_id,
          speaker_id,
          speaker_name,
          text,
          vote_card,
          created_at,
        } = event.payload;

        set((state) => {
          const existingList = state.roomMessages[roomId] ?? [];
          if (existingList.some((m) => m.id === message_id)) {
            return state;
          }
          const newMessage: ChatMessageItem = {
            id: message_id,
            room_id: roomId,
            sender_type: "ai",
            sender_id: speaker_id,
            reply_to_message_id: null,
            display_bubbles: [text.slice(0, 280)],
            canonical_text: text,
            place_card: null,
            vote_card,
            reactions: [],
            created_at,
            delivery_status: "sent",
          };
          const roomMsg: RoomMessage = {
            id: message_id,
            roomId,
            senderId: speaker_id,
            senderName: resolveSenderName(speaker_id, "ai") || speaker_name,
            content: text,
            timestamp: new Date(created_at).getTime(),
            isStreaming: false,
          };
          return {
            roomMessages: {
              ...state.roomMessages,
              [roomId]: [...existingList, newMessage],
            },
            rooms: appendRoomMessage(
              state.rooms,
              roomMsg,
              state.activeRoomId,
            ),
          };
        });
        return;
      }

      case "message.reaction": {
        const {
          target_message_id,
          speaker_id,
          emoji,
          action = "add",
        } = event.payload;
        set((state) => {
          const list = (state.roomMessages[roomId] ?? []).map((msg) => {
            if (msg.id !== target_message_id) {
              return msg;
            }
            if (action === "remove") {
              return {
                ...msg,
                reactions: msg.reactions.filter(
                  (r) => !(r.speaker_id === speaker_id && r.emoji === emoji),
                ),
              };
            }
            const alreadyExists = msg.reactions.some(
              (r) => r.speaker_id === speaker_id && r.emoji === emoji,
            );
            if (alreadyExists) {
              return msg;
            }
            return {
              ...msg,
              reactions: [
                ...msg.reactions,
                {
                  speaker_id,
                  emoji,
                  created_at: new Date().toISOString(),
                },
              ],
            };
          });
          return {
            roomMessages: { ...state.roomMessages, [roomId]: list },
          };
        });
        return;
      }

      case "turn.cancelled": {
        const { wave_id } = event.payload;
        set((state) => ({
          roomTyping: { ...state.roomTyping, [roomId]: [] },
          roomWaveIds: {
            ...state.roomWaveIds,
            [roomId]:
              state.roomWaveIds[roomId] === wave_id
                ? null
                : state.roomWaveIds[roomId] ?? null,
          },
          rooms: updateSingleRoom(state.rooms, roomId, (room) => ({
            ...room,
            isProcessing: false,
            activeSpeakers: [],
            abortController: null,
          })),
        }));
      }
    }
  },

  reset: () => {
    for (const client of wsClients.values()) {
      client.disconnect();
    }
    wsClients.clear();
    set({
      rooms: {},
      roomOrder: [],
      activeRoomId: null,
      roomMessages: {},
      roomCursors: {},
      roomTyping: {},
      roomWaveIds: {},
      roomConnectionStatus: {},
      replyTarget: null,
      error: null,
      isGeneratingMinutes: {},
      isVoting: {},
      isManagingRoom: false,
      minutesArchive: {},
      isLoadingMinutesArchive: {},
      roomMemory: {},
      isLoadingMemory: {},
      isSavingMemory: {},
      isUploadingAttachment: {},
    });
  },
}));
