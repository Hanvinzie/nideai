import type {
  ApiErrorResponse,
  ApiSuccessResponse,
  AuthTokensResponse,
  ErrorCode,
} from "@app/shared-contracts";

export const API_TIMEOUT_MS = 45_000;

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080"
).replace(/\/+$/, "");

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ErrorCode | "NETWORK_ERROR" | "TIMEOUT";
  readonly requestId: string | null;

  constructor(
    status: number,
    code: ErrorCode | "NETWORK_ERROR" | "TIMEOUT",
    message: string,
    requestId: string | null = null,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

type ApiClientAuthBridge = {
  getAccessToken: () => string | null;
  getRefreshToken?: () => string | null;
  setAccessToken: (token: string | null, expiresIn?: number) => void;
  onRefreshSuccess?: (tokens: AuthTokensResponse) => void;
  onAuthFailure?: () => void;
};

let authBridge: ApiClientAuthBridge = {
  getAccessToken: () => null,
  setAccessToken: () => undefined,
};

export function configureApiClientAuth(bridge: ApiClientAuthBridge): void {
  authBridge = bridge;
}

let inflightRefresh: Promise<string | null> | null = null;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number = API_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init.signal;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    controller.abort(new Error("Request timeout"));
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      credentials: "include",
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted && !externalSignal?.aborted) {
      throw new ApiClientError(
        408,
        "TIMEOUT",
        "Koneksi ke server timeout, silakan coba lagi.",
      );
    }
    const message =
      error instanceof Error ? error.message : "Gagal terhubung ke server";
    throw new ApiClientError(0, "NETWORK_ERROR", message);
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  try {
    const json = (await response.json()) as Partial<ApiErrorResponse>;
    if (json?.error?.code && json?.error?.message) {
      return new ApiClientError(
        response.status,
        json.error.code,
        json.error.message,
        json.error.request_id ?? null,
      );
    }
  } catch {
    // Fallback to HTTP status text when body is not JSON
  }

  return new ApiClientError(
    response.status,
    response.status === 401 ? "UNAUTHORIZED" : "INTERNAL_ERROR",
    response.statusText || `HTTP ${response.status}`,
  );
}

async function refreshAccessTokenOnce(): Promise<string | null> {
  if (inflightRefresh) {
    return inflightRefresh;
  }

  inflightRefresh = (async () => {
    try {
      const storedRefreshToken = authBridge.getRefreshToken?.() ?? null;
      const response = await fetchWithTimeout(
        `${API_BASE_URL}/v1/auth/refresh`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(
            storedRefreshToken ? { refresh_token: storedRefreshToken } : {},
          ),
        },
      );

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          authBridge.setAccessToken(null);
          authBridge.onAuthFailure?.();
        }
        return null;
      }

      const payload =
        (await response.json()) as ApiSuccessResponse<AuthTokensResponse>;
      const tokens = payload.data;
      authBridge.setAccessToken(tokens.access_token, tokens.expires_in);
      authBridge.onRefreshSuccess?.(tokens);
      return tokens.access_token;
    } catch {
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();

  return inflightRefresh;
}

export type ApiRequestOptions = Omit<RequestInit, "body" | "credentials"> & {
  body?: unknown;
  skipAuthRefresh?: boolean;
};

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const { body, headers: customHeaders, skipAuthRefresh = false, ...rest } = options;

  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;

  const buildHeaders = (token: string | null): Headers => {
    const headers = new Headers(customHeaders);
    if (body !== undefined && !isFormData && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    return headers;
  };

  const url = path.startsWith("http")
    ? path
    : `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;

  const requestInit: RequestInit = {
    ...rest,
    headers: buildHeaders(authBridge.getAccessToken()),
    ...(body !== undefined
      ? { body: isFormData ? (body as FormData) : JSON.stringify(body) }
      : {}),
  };

  let response = await fetchWithTimeout(url, requestInit);

  if (response.status === 401 && !skipAuthRefresh) {
    const refreshedToken = await refreshAccessTokenOnce();
    if (refreshedToken) {
      response = await fetchWithTimeout(url, {
        ...requestInit,
        headers: buildHeaders(refreshedToken),
      });
    }
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const json = (await response.json()) as ApiSuccessResponse<T>;
  return json.data;
}

export function apiGet<T>(
  path: string,
  options?: Omit<ApiRequestOptions, "method" | "body">,
): Promise<T> {
  return apiRequest<T>(path, { ...options, method: "GET" });
}

export function apiPost<T>(
  path: string,
  body?: unknown,
  options?: Omit<ApiRequestOptions, "method" | "body">,
): Promise<T> {
  return apiRequest<T>(path, { ...options, method: "POST", body });
}

export function apiPut<T>(
  path: string,
  body?: unknown,
  options?: Omit<ApiRequestOptions, "method" | "body">,
): Promise<T> {
  return apiRequest<T>(path, { ...options, method: "PUT", body });
}

export function apiPatch<T>(
  path: string,
  body?: unknown,
  options?: Omit<ApiRequestOptions, "method" | "body">,
): Promise<T> {
  return apiRequest<T>(path, { ...options, method: "PATCH", body });
}

export function apiUploadForm<T>(
  path: string,
  formData: FormData,
  options?: Omit<ApiRequestOptions, "method" | "body">,
): Promise<T> {
  return apiRequest<T>(path, { ...options, method: "POST", body: formData });
}

export function apiDelete<T>(
  path: string,
  options?: Omit<ApiRequestOptions, "method" | "body">,
): Promise<T> {
  return apiRequest<T>(path, { ...options, method: "DELETE" });
}

export function getGoogleOAuthStartUrl(): string {
  return `${API_BASE_URL}/v1/auth/oauth/google`;
}
