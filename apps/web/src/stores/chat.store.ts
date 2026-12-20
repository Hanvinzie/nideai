import { create } from "zustand";
import type {
  GetMessagesResponse,
  LocationSyncRequest,
  Message,
  PersonaId,
  WsServerEvent,
} from "@app/shared-contracts";
import { apiDelete, apiGet, apiPost } from "@/lib/api-client";
import { ChatWsClient, type WsConnectionStatus } from "@/lib/ws-client";

export type ChatMessageItem = Message & {
  client_msg_id?: string;
  delivery_status?: "sending" | "sent" | "failed";
};

type LocationSyncApiResponse = {
  synced: boolean;
  updated: boolean;
  distance_meters: number | null;
  geohash6: string;
  updated_at: string;
};

export type ChatState = {
  roomId: string | null;
  messages: ChatMessageItem[];
  nextCursor: string | null;
  hasMore: boolean;
  isLoadingHistory: boolean;
  isLoadingMore: boolean;
  typingSpeakers: PersonaId[];
  connectionStatus: WsConnectionStatus;
  replyTarget: ChatMessageItem | null;
  activeWaveId: string | null;
  locationEnabled: boolean;
  isSyncingLocation: boolean;
  lastLocationGeohash: string | null;
  error: string | null;

  connectRoom: (roomId: string) => Promise<void>;
  disconnectRoom: () => void;
  loadMessages: (roomId: string) => Promise<void>;
  loadMoreMessages: () => Promise<void>;
  sendMessage: (text: string, userId: string) => void;
  interruptTurn: () => void;
  setReplyTarget: (message: ChatMessageItem | null) => void;
  syncLocation: (coords: LocationSyncRequest) => Promise<void>;
  clearLocation: () => Promise<void>;
  handleServerEvent: (event: WsServerEvent) => void;
  reset: () => void;
};

let wsClientInstance: ChatWsClient | null = null;

function getClientTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Jakarta";
  } catch {
    return "Asia/Jakarta";
  }
}

function ensureWsClient(): ChatWsClient {
  if (!wsClientInstance) {
    wsClientInstance = new ChatWsClient({
      onEvent: (event) => {
        useChatStore.getState().handleServerEvent(event);
      },
      onStatusChange: (status) => {
        useChatStore.setState({ connectionStatus: status });
      },
    });
  }
  return wsClientInstance;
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

export const useChatStore = create<ChatState>((set, get) => ({
  roomId: null,
  messages: [],
  nextCursor: null,
  hasMore: false,
  isLoadingHistory: false,
  isLoadingMore: false,
  typingSpeakers: [],
  connectionStatus: "disconnected",
  replyTarget: null,
  activeWaveId: null,
  locationEnabled: false,
  isSyncingLocation: false,
  lastLocationGeohash: null,
  error: null,

  connectRoom: async (roomId) => {
    const prevRoomId = get().roomId;
    if (prevRoomId !== roomId) {
      set({
        roomId,
        messages: [],
        nextCursor: null,
        hasMore: false,
        typingSpeakers: [],
        replyTarget: null,
        activeWaveId: null,
        error: null,
      });
    }

    await get().loadMessages(roomId);
    const client = ensureWsClient();
    await client.connect(roomId);
  },

  disconnectRoom: () => {
    wsClientInstance?.disconnect();
    set({
      connectionStatus: "disconnected",
      typingSpeakers: [],
      activeWaveId: null,
    });
  },

  loadMessages: async (roomId) => {
    set({ isLoadingHistory: true, error: null });
    try {
      const data = await apiGet<GetMessagesResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/messages?limit=30`,
      );
      set((state) => ({
        messages: mergeMessages(state.messages, data.messages),
        nextCursor: data.next_cursor,
        hasMore: Boolean(data.next_cursor),
        isLoadingHistory: false,
      }));
    } catch (error) {
      set({
        isLoadingHistory: false,
        error:
          error instanceof Error
            ? error.message
            : "Gagal memuat riwayat percakapan.",
      });
    }
  },

  loadMoreMessages: async () => {
    const { roomId, nextCursor, isLoadingMore, hasMore } = get();
    if (!roomId || !nextCursor || isLoadingMore || !hasMore) {
      return;
    }

    set({ isLoadingMore: true });
    try {
      const data = await apiGet<GetMessagesResponse>(
        `/v1/rooms/${encodeURIComponent(roomId)}/messages?cursor=${encodeURIComponent(nextCursor)}&limit=30`,
      );
      set((state) => ({
        messages: mergeMessages(state.messages, data.messages),
        nextCursor: data.next_cursor,
        hasMore: Boolean(data.next_cursor),
        isLoadingMore: false,
      }));
    } catch {
      set({ isLoadingMore: false });
    }
  },

  sendMessage: (rawText, userId) => {
    const text = rawText.trim();
    const { roomId, replyTarget } = get();
    if (!text || !roomId) {
      return;
    }

    const clientMsgId = `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const replyToId =
      replyTarget && replyTarget.delivery_status !== "sending"
        ? replyTarget.id
        : null;

    const optimisticMessage: ChatMessageItem = {
      id: clientMsgId,
      room_id: roomId,
      sender_type: "user",
      sender_id: userId,
      reply_to_message_id: replyToId,
      display_bubbles: [text],
      canonical_text: text,
      place_card: null,
      reactions: [],
      created_at: new Date().toISOString(),
      client_msg_id: clientMsgId,
      delivery_status: "sending",
    };

    const client = ensureWsClient();
    const sent = client.sendMessage({
      client_msg_id: clientMsgId,
      text,
      reply_to_message_id: replyToId,
      timezone: getClientTimezone(),
    });

    set((state) => ({
      messages: [
        ...state.messages,
        {
          ...optimisticMessage,
          delivery_status: sent ? "sending" : "failed",
        },
      ],
      replyTarget: null,
      typingSpeakers: [],
    }));
  },

  interruptTurn: () => {
    const { activeWaveId } = get();
    if (!activeWaveId) {
      return;
    }
    wsClientInstance?.interruptTurn(activeWaveId);
    set({ typingSpeakers: [], activeWaveId: null });
  },

  setReplyTarget: (message) => set({ replyTarget: message }),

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

  handleServerEvent: (event) => {
    switch (event.type) {
      case "pong":
        return;

      case "message.ack": {
        const { client_msg_id, message_id, created_at } = event.payload;
        set((state) => ({
          messages: state.messages.map((msg) =>
            msg.client_msg_id === client_msg_id || msg.id === client_msg_id
              ? {
                  ...msg,
                  id: message_id,
                  created_at,
                  delivery_status: "sent",
                }
              : msg,
          ),
        }));
        return;
      }

      case "ai.typing": {
        const { wave_id, speaker_id, is_typing } = event.payload;
        if (!speaker_id.startsWith("ai_")) {
          return;
        }
        const personaSpeakerId = speaker_id as PersonaId;
        set((state) => {
          const nextSet = new Set(state.typingSpeakers);
          if (is_typing) {
            nextSet.add(personaSpeakerId);
          } else {
            nextSet.delete(personaSpeakerId);
          }
          return {
            activeWaveId: wave_id,
            typingSpeakers: Array.from(nextSet),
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
          const roomId = state.roomId ?? "";
          const existingIndex = state.messages.findIndex(
            (m) => m.id === message_id,
          );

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
              activeWaveId: wave_id,
              messages: [...state.messages, newMessage],
            };
          }

          const updated = state.messages.map((msg, idx) => {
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

          return {
            activeWaveId: wave_id,
            messages: updated,
          };
        });
        return;
      }

      case "message.reaction": {
        const { target_message_id, speaker_id, emoji } = event.payload;
        set((state) => ({
          messages: state.messages.map((msg) => {
            if (msg.id !== target_message_id) {
              return msg;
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
          }),
        }));
        return;
      }

      case "turn.cancelled": {
        const { wave_id } = event.payload;
        set((state) => ({
          typingSpeakers: [],
          activeWaveId: state.activeWaveId === wave_id ? null : state.activeWaveId,
        }));
      }
    }
  },

  reset: () => {
    wsClientInstance?.disconnect();
    set({
      roomId: null,
      messages: [],
      nextCursor: null,
      hasMore: false,
      isLoadingHistory: false,
      isLoadingMore: false,
      typingSpeakers: [],
      connectionStatus: "disconnected",
      replyTarget: null,
      activeWaveId: null,
      error: null,
    });
  },
}));
