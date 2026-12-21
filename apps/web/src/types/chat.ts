export type RoomType = "board_meeting" | "tongkrongan";

export type RoleId =
  | "chairman"
  | "moderator"
  | "ceo"
  | "cmo"
  | "cto"
  | "cfo"
  | "ciso"
  | "coo"
  | "secretary";

export type BoardAiRoleId = Exclude<RoleId, "chairman">;

export interface Message {
  id: string;
  roomId: string;
  senderId: RoleId | string;
  senderName: string;
  content: string;
  timestamp: number;
  isStreaming?: boolean;
}

export type BoardMeetingPhase = "planning" | "in_progress" | "paused" | "ended";

export interface RoomState {
  roomId: string;
  name: string;
  type: RoomType;
  agenda: string;
  agendas?: string[];
  phase?: BoardMeetingPhase;
  timerStartedAt?: number | null;
  timerElapsedMs?: number;
  timerRunning?: boolean;
  messages: Message[];
  isProcessing: boolean;
  unreadCount: number;
  currentRebuttalRound: number;
  maxRebuttalRounds: number;
  activeSpeakers: RoleId[];
  abortController?: AbortController | null;
}

export type RoomsStateMap = Record<string, RoomState>;

export const DEFAULT_BOARD_MEETING_REBUTTAL_ROUND = 0;
export const DEFAULT_BOARD_MEETING_MAX_REBUTTAL_ROUNDS = 2;
export const DEFAULT_UNREAD_COUNT = 0;

export function createInitialRoomState(params: {
  roomId: string;
  name: string;
  type: RoomType;
  agenda?: string;
}): RoomState {
  const isBoard = params.type === "board_meeting";
  return {
    roomId: params.roomId,
    name: params.name,
    type: params.type,
    agenda: params.agenda ?? "",
    agendas: [],
    phase: isBoard ? "planning" : undefined,
    timerStartedAt: null,
    timerElapsedMs: 0,
    timerRunning: false,
    messages: [],
    isProcessing: false,
    unreadCount: DEFAULT_UNREAD_COUNT,
    currentRebuttalRound: isBoard ? DEFAULT_BOARD_MEETING_REBUTTAL_ROUND : 0,
    maxRebuttalRounds: isBoard ? DEFAULT_BOARD_MEETING_MAX_REBUTTAL_ROUNDS : 0,
    activeSpeakers: [],
    abortController: null,
  };
}

/**
 * Append a message strictly to its target roomId without mutating other rooms.
 * Increments unreadCount by 1 when the message arrives in an inactive room.
 */
export function appendRoomMessage(
  rooms: RoomsStateMap,
  message: Message,
  activeRoomId: string | null,
): RoomsStateMap {
  const target = rooms[message.roomId];
  if (!target) {
    return rooms;
  }

  const alreadyExists = target.messages.some((m) => m.id === message.id);
  const nextMessages = alreadyExists
    ? target.messages
    : [...target.messages, message];
  const shouldIncrementUnread =
    !alreadyExists && message.roomId !== activeRoomId;

  return {
    ...rooms,
    [message.roomId]: {
      ...target,
      messages: nextMessages,
      unreadCount: shouldIncrementUnread
        ? target.unreadCount + 1
        : target.unreadCount,
    },
  };
}

/**
 * Update an existing message strictly inside its target roomId (e.g., streaming chunks).
 */
export function updateRoomMessage(
  rooms: RoomsStateMap,
  roomId: string,
  messageId: string,
  updater: (existing: Message) => Message,
): RoomsStateMap {
  const target = rooms[roomId];
  if (!target) {
    return rooms;
  }

  let changed = false;
  const nextMessages = target.messages.map((msg) => {
    if (msg.id !== messageId) {
      return msg;
    }
    changed = true;
    return updater(msg);
  });

  if (!changed) {
    return rooms;
  }

  return {
    ...rooms,
    [roomId]: {
      ...target,
      messages: nextMessages,
    },
  };
}

/**
 * Reset unreadCount to 0 for the selected room only.
 */
export function markRoomAsRead(
  rooms: RoomsStateMap,
  roomId: string,
): RoomsStateMap {
  const target = rooms[roomId];
  if (!target || target.unreadCount === 0) {
    return rooms;
  }

  return {
    ...rooms,
    [roomId]: {
      ...target,
      unreadCount: 0,
    },
  };
}
