import { create } from "zustand";
import type {
  AuthMode,
  AuthTokensResponse,
  BootstrapFeatures,
  BootstrapResponse,
  ClaimGuestRequest,
  GuestAuthRequest,
  LoginRequest,
  PersonaPublic,
  RegisterRequest,
  RoomSummary,
  UserPublic,
} from "@app/shared-contracts";
import {
  ApiClientError,
  apiPost,
  apiRequest,
  configureApiClientAuth,
} from "@/lib/api-client";

const SESSION_STORAGE_KEY = "nideai_session_v1";
const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // fallback 30 days

let inflightBootstrap: Promise<BootstrapResponse | null> | null = null;

type PersistedDeviceSession = {
  user: UserPublic;
  accessToken: string;
  accessExpiresAt: number;
  refreshToken: string | null;
  sessionExpiresAt: number;
  defaultRoomId: string | null;
};

function readPersistedSession(): PersistedDeviceSession | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedDeviceSession>;
    if (
      !parsed ||
      typeof parsed.accessToken !== "string" ||
      typeof parsed.sessionExpiresAt !== "number" ||
      !parsed.user ||
      typeof parsed.user.id !== "string"
    ) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }

    // Expire cleanly after 3 days without login
    if (parsed.sessionExpiresAt <= Date.now()) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }

    return {
      user: parsed.user,
      accessToken: parsed.accessToken,
      accessExpiresAt:
        typeof parsed.accessExpiresAt === "number" ? parsed.accessExpiresAt : 0,
      refreshToken:
        typeof parsed.refreshToken === "string" ? parsed.refreshToken : null,
      sessionExpiresAt: parsed.sessionExpiresAt,
      defaultRoomId:
        typeof parsed.defaultRoomId === "string" ? parsed.defaultRoomId : null,
    };
  } catch {
    return null;
  }
}

function writePersistedSession(
  tokens: AuthTokensResponse,
  fallbackDefaultRoomId: string | null,
  existingRefreshToken: string | null,
): PersistedDeviceSession | null {
  if (typeof window === "undefined") {
    return null;
  }
  const now = Date.now();
  const refreshTtlMs = tokens.refresh_expires_in
    ? tokens.refresh_expires_in * 1000
    : DEFAULT_SESSION_TTL_MS;

  const session: PersistedDeviceSession = {
    user: tokens.user,
    accessToken: tokens.access_token,
    accessExpiresAt: now + tokens.expires_in * 1000,
    refreshToken: tokens.refresh_token ?? existingRefreshToken,
    sessionExpiresAt: now + refreshTtlMs,
    defaultRoomId: tokens.default_room_id ?? fallbackDefaultRoomId,
  };

  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore quota / private mode storage errors
  }

  return session;
}

function clearPersistedSession(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export type AuthState = {
  authMode: AuthMode | null;
  features: BootstrapFeatures | null;
  user: UserPublic | null;
  defaultRoomId: string | null;
  rooms: RoomSummary[];
  personas: PersonaPublic[];
  accessToken: string | null;
  refreshToken: string | null;
  bootstrapped: boolean;
  isBootstrapping: boolean;
  isAuthenticating: boolean;
  error: string | null;

  bootstrap: () => Promise<BootstrapResponse | null>;
  login: (payload: LoginRequest) => Promise<void>;
  register: (payload: RegisterRequest) => Promise<void>;
  startGuest: (payload?: GuestAuthRequest) => Promise<void>;
  exchangeOAuth: (code: string) => Promise<void>;
  claimGuest: (payload: ClaimGuestRequest) => Promise<void>;
  logout: (allDevices?: boolean) => Promise<void>;
  clearError: () => void;
};

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiClientError) {
    return error.message;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

export const useAuthStore = create<AuthState>((set, get) => {
  const applyAuthTokens = (tokens: AuthTokensResponse) => {
    const prev = get();
    const persisted = writePersistedSession(
      tokens,
      prev.defaultRoomId,
      prev.refreshToken,
    );
    set((state) => ({
      user: tokens.user,
      accessToken: tokens.access_token,
      refreshToken: persisted?.refreshToken ?? tokens.refresh_token ?? state.refreshToken,
      defaultRoomId: tokens.default_room_id ?? state.defaultRoomId,
      error: null,
    }));
  };

  return {
    authMode: null,
    features: null,
    user: null,
    defaultRoomId: null,
    rooms: [],
    personas: [],
    accessToken: null,
    refreshToken: null,
    bootstrapped: false,
    isBootstrapping: false,
    isAuthenticating: false,
    error: null,

    bootstrap: async () => {
      if (inflightBootstrap) {
        return inflightBootstrap;
      }

      inflightBootstrap = (async () => {
        set({ isBootstrapping: true, error: null });
        try {
          // Hydrate persisted browser/device session before hitting /v1/bootstrap
          const stored = readPersistedSession();
          if (stored && !get().accessToken) {
            const isAccessStillValid = stored.accessExpiresAt > Date.now() + 30_000;
            set({
              user: stored.user,
              accessToken: isAccessStillValid ? stored.accessToken : null,
              refreshToken: stored.refreshToken,
              defaultRoomId: stored.defaultRoomId,
            });
          }

          let data = await apiRequest<BootstrapResponse>("/v1/bootstrap", {
            method: "GET",
          });

          if (!data.user && data.auth_mode !== "dev_bypass") {
            const storedRefresh = get().refreshToken ?? stored?.refreshToken ?? null;
            try {
              const refreshed = await apiPost<AuthTokensResponse>(
                "/v1/auth/refresh",
                storedRefresh ? { refresh_token: storedRefresh } : {},
                { skipAuthRefresh: true },
              );
              applyAuthTokens(refreshed);
              data = await apiRequest<BootstrapResponse>("/v1/bootstrap", {
                method: "GET",
              });
            } catch (refreshError) {
              const isAuthRejection =
                refreshError instanceof ApiClientError &&
                (refreshError.status === 401 || refreshError.status === 403);
              if (isAuthRejection) {
                clearPersistedSession();
                set({
                  user: null,
                  accessToken: null,
                  refreshToken: null,
                });
              } else {
                throw refreshError;
              }
            }
          }

          set((state) => ({
            authMode: data.auth_mode,
            features: data.features,
            user: data.user ?? (data.auth_mode === "dev_bypass" ? state.user : null),
            defaultRoomId: data.default_room_id ?? state.defaultRoomId,
            rooms: data.rooms ?? state.rooms,
            personas: data.personas,
            bootstrapped: true,
            isBootstrapping: false,
          }));

          return data;
        } catch (error) {
          set({
            isBootstrapping: false,
            bootstrapped: false,
            error: getErrorMessage(error, "Gagal terhubung ke server."),
          });
          return null;
        } finally {
          inflightBootstrap = null;
        }
      })();

      return inflightBootstrap;
    },

    login: async (payload) => {
      set({ isAuthenticating: true, error: null });
      try {
        const tokens = await apiPost<AuthTokensResponse>(
          "/v1/auth/login",
          payload,
          { skipAuthRefresh: true },
        );
        applyAuthTokens(tokens);
        if (get().rooms.length < 2) {
          await get().bootstrap();
        }
      } catch (error) {
        const message = getErrorMessage(error, "Email atau password salah.");
        set({ error: message });
        throw error;
      } finally {
        set({ isAuthenticating: false });
      }
    },

    register: async (payload) => {
      set({ isAuthenticating: true, error: null });
      try {
        const tokens = await apiPost<AuthTokensResponse>(
          "/v1/auth/register",
          payload,
          { skipAuthRefresh: true },
        );
        applyAuthTokens(tokens);
        if (get().rooms.length < 2) {
          await get().bootstrap();
        }
      } catch (error) {
        const message = getErrorMessage(error, "Gagal membuat akun baru.");
        set({ error: message });
        throw error;
      } finally {
        set({ isAuthenticating: false });
      }
    },

    startGuest: async (payload = {}) => {
      set({ isAuthenticating: true, error: null });
      try {
        const tokens = await apiPost<AuthTokensResponse>(
          "/v1/auth/guest",
          payload,
          { skipAuthRefresh: true },
        );
        applyAuthTokens(tokens);
        if (get().rooms.length < 2) {
          await get().bootstrap();
        }
      } catch (error) {
        const message = getErrorMessage(error, "Gagal memulai sesi tamu.");
        set({ error: message });
        throw error;
      } finally {
        set({ isAuthenticating: false });
      }
    },

    exchangeOAuth: async (code) => {
      set({ isAuthenticating: true, error: null });
      try {
        const tokens = await apiPost<AuthTokensResponse>(
          "/v1/auth/oauth/exchange",
          { code },
          { skipAuthRefresh: true },
        );
        applyAuthTokens(tokens);
        if (get().rooms.length < 2) {
          await get().bootstrap();
        }
      } catch (error) {
        const message = getErrorMessage(error, "Gagal memverifikasi login Google.");
        set({ error: message });
        throw error;
      } finally {
        set({ isAuthenticating: false });
      }
    },

    claimGuest: async (payload) => {
      set({ isAuthenticating: true, error: null });
      try {
        const tokens = await apiPost<AuthTokensResponse>(
          "/v1/auth/claim-guest",
          payload,
        );
        applyAuthTokens(tokens);
      } catch (error) {
        const message = getErrorMessage(error, "Gagal menyimpan akun.");
        set({ error: message });
        throw error;
      } finally {
        set({ isAuthenticating: false });
      }
    },

    logout: async (allDevices = false) => {
      set({ isAuthenticating: true, error: null });
      try {
        const query = allDevices ? "?all_devices=true" : "";
        await apiPost<unknown>(`/v1/auth/logout${query}`, {});
      } catch {
        // Clear local auth state regardless of network outcome
      } finally {
        clearPersistedSession();
        set({
          user: null,
          accessToken: null,
          refreshToken: null,
          defaultRoomId: null,
          rooms: [],
          isAuthenticating: false,
        });
      }
    },

    clearError: () => set({ error: null }),
  };
});

configureApiClientAuth({
  getAccessToken: () => useAuthStore.getState().accessToken,
  getRefreshToken: () =>
    useAuthStore.getState().refreshToken ?? readPersistedSession()?.refreshToken ?? null,
  setAccessToken: (token) => {
    useAuthStore.setState({ accessToken: token });
  },
  onRefreshSuccess: (tokens) => {
    const prev = useAuthStore.getState();
    const persisted = writePersistedSession(
      tokens,
      prev.defaultRoomId,
      prev.refreshToken,
    );
    useAuthStore.setState((state) => ({
      user: tokens.user,
      accessToken: tokens.access_token,
      refreshToken:
        persisted?.refreshToken ?? tokens.refresh_token ?? state.refreshToken,
      defaultRoomId: tokens.default_room_id ?? state.defaultRoomId,
    }));
  },
  onAuthFailure: () => {
    clearPersistedSession();
    useAuthStore.setState({
      user: null,
      accessToken: null,
      refreshToken: null,
    });
  },
});
