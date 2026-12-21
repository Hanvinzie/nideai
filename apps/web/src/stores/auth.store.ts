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

export type AuthState = {
  authMode: AuthMode | null;
  features: BootstrapFeatures | null;
  user: UserPublic | null;
  defaultRoomId: string | null;
  rooms: RoomSummary[];
  personas: PersonaPublic[];
  accessToken: string | null;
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
    set((state) => ({
      user: tokens.user,
      accessToken: tokens.access_token,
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
    bootstrapped: false,
    isBootstrapping: false,
    isAuthenticating: false,
    error: null,

    bootstrap: async () => {
      set({ isBootstrapping: true, error: null });
      try {
        let data = await apiRequest<BootstrapResponse>("/v1/bootstrap", {
          method: "GET",
        });

        if (
          !data.user &&
          data.auth_mode !== "dev_bypass" &&
          !get().accessToken
        ) {
          try {
            const refreshed = await apiPost<AuthTokensResponse>(
              "/v1/auth/refresh",
              {},
              { skipAuthRefresh: true },
            );
            applyAuthTokens(refreshed);
            data = await apiRequest<BootstrapResponse>("/v1/bootstrap", {
              method: "GET",
            });
          } catch {
            // No active refresh session cookie; proceed with unauthenticated bootstrap
          }
        }

        set((state) => ({
          authMode: data.auth_mode,
          features: data.features,
          user: data.user ?? state.user,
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
      }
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
        set({
          user: null,
          accessToken: null,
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
  setAccessToken: (token) => {
    useAuthStore.setState({ accessToken: token });
  },
  onRefreshSuccess: (tokens) => {
    useAuthStore.setState((state) => ({
      user: tokens.user,
      accessToken: tokens.access_token,
      defaultRoomId: tokens.default_room_id ?? state.defaultRoomId,
    }));
  },
  onAuthFailure: () => {
    useAuthStore.setState({
      user: null,
      accessToken: null,
    });
  },
});
