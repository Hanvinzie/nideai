import {
  WsServerEventSchema,
  type WsClientEvent,
  type WsMessageSendPayload,
  type WsServerEvent,
  type WsTicketResponse,
} from "@app/shared-contracts";
import { apiPost } from "./api-client";

export const WS_BASE_URL = (
  process.env.NEXT_PUBLIC_WS_BASE_URL || "ws://localhost:8080"
).replace(/\/+$/, "");

export const WS_PING_INTERVAL_MS = 25_000;
const INITIAL_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 15_000;

export type WsConnectionStatus =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting";

export type WsClientCallbacks = {
  onEvent: (event: WsServerEvent) => void;
  onStatusChange?: (status: WsConnectionStatus) => void;
  onError?: (error: unknown) => void;
};

export class ChatWsClient {
  private socket: WebSocket | null = null;
  private roomId: string | null = null;
  private manualDisconnect = false;
  private reconnectAttempt = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private callbacks: WsClientCallbacks;

  constructor(callbacks: WsClientCallbacks) {
    this.callbacks = callbacks;
  }

  async connect(roomId: string): Promise<void> {
    this.roomId = roomId;
    this.manualDisconnect = false;
    this.clearReconnectTimer();

    if (
      this.socket &&
      (this.socket.readyState === WebSocket.OPEN ||
        this.socket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.callbacks.onStatusChange?.(
      this.reconnectAttempt > 0 ? "reconnecting" : "connecting",
    );

    try {
      const ticketRes = await apiPost<WsTicketResponse>("/v1/auth/ws-ticket");
      if (this.manualDisconnect || this.roomId !== roomId) {
        return;
      }

      const wsUrl = `${WS_BASE_URL}/v1/ws?ticket=${encodeURIComponent(ticketRes.ticket)}&room_id=${encodeURIComponent(roomId)}`;
      const ws = new WebSocket(wsUrl);
      this.socket = ws;

      ws.onopen = () => {
        if (this.socket !== ws) {
          return;
        }
        this.reconnectAttempt = 0;
        this.callbacks.onStatusChange?.("connected");
        this.startPingLoop();
      };

      ws.onmessage = (event) => {
        if (typeof event.data !== "string") {
          return;
        }
        try {
          const parsedJson: unknown = JSON.parse(event.data);
          const parsed = WsServerEventSchema.safeParse(parsedJson);
          if (parsed.success) {
            this.callbacks.onEvent(parsed.data);
          }
        } catch (error) {
          this.callbacks.onError?.(error);
        }
      };

      ws.onerror = (event) => {
        this.callbacks.onError?.(event);
      };

      ws.onclose = () => {
        if (this.socket === ws) {
          this.socket = null;
        }
        this.stopPingLoop();

        if (this.manualDisconnect || !this.roomId) {
          this.callbacks.onStatusChange?.("disconnected");
          return;
        }

        this.scheduleReconnect();
      };
    } catch (error) {
      this.callbacks.onError?.(error);
      if (!this.manualDisconnect && this.roomId) {
        this.scheduleReconnect();
      } else {
        this.callbacks.onStatusChange?.("disconnected");
      }
    }
  }

  disconnect(): void {
    this.manualDisconnect = true;
    this.roomId = null;
    this.reconnectAttempt = 0;
    this.stopPingLoop();
    this.clearReconnectTimer();

    if (this.socket) {
      const active = this.socket;
      this.socket = null;
      active.close(1000, "Client disconnect");
    }
    this.callbacks.onStatusChange?.("disconnected");
  }

  sendEvent(event: WsClientEvent): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.socket.send(JSON.stringify(event));
    return true;
  }

  sendMessage(payload: WsMessageSendPayload): boolean {
    return this.sendEvent({
      type: "message.send",
      payload,
    });
  }

  interruptTurn(waveId: string): boolean {
    return this.sendEvent({
      type: "turn.interrupt",
      payload: { wave_id: waveId },
    });
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = setInterval(() => {
      this.sendEvent({ type: "ping" });
    }, WS_PING_INTERVAL_MS);
  }

  private stopPingLoop(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    const delayMs = Math.min(
      MAX_RECONNECT_DELAY_MS,
      INITIAL_RECONNECT_DELAY_MS * 2 ** this.reconnectAttempt,
    );
    this.reconnectAttempt += 1;
    this.callbacks.onStatusChange?.("reconnecting");

    const targetRoomId = this.roomId;
    this.reconnectTimer = setTimeout(() => {
      if (!this.manualDisconnect && targetRoomId) {
        void this.connect(targetRoomId);
      }
    }, delayMs);
  }
}
