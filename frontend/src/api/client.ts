import type {
  AuthResponse,
  BatchResponse,
  DriverData,
  HealthResponse,
  ModelsData,
  OverviewData,
  Prediction,
  PredictionHistory,
  PredictionOptions,
  ShipmentPayload,
  SliceData,
  User,
} from "../types";

export const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:8000/api").replace(/\/+$/, "");
export const TOKEN_KEY = "routepulse_token";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function getToken(): string | null {
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) {
    window.localStorage.setItem(TOKEN_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_KEY);
  }
}

function parseDetail(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "Request failed.";
  const detail = (payload as { detail?: unknown }).detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (item && typeof item === "object" && "msg" in item) {
          return String((item as { msg: unknown }).msg);
        }
        return String(item);
      })
      .join(" · ");
  }
  return "Request failed.";
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    throw new ApiError("Cannot reach the RoutePulse API. Confirm the backend is running.", 0);
  }
  if (!response.ok) {
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (response.status === 401) {
      window.dispatchEvent(new CustomEvent("routepulse:unauthorized"));
    }
    throw new ApiError(parseDetail(payload), response.status);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

async function download(path: string, filename: string): Promise<void> {
  const token = getToken();
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`${API_BASE}${path}`, { headers });
  if (!response.ok) {
    throw new ApiError("Download failed.", response.status);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function queryString(values: Record<string, string | number | undefined | null>): string {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  });
  const query = params.toString();
  return query ? `?${query}` : "";
}

export const api = {
  health: (): Promise<HealthResponse> => request("/health"),

  register: (payload: { full_name: string; email: string; password: string }): Promise<AuthResponse> =>
    request("/auth/register", { method: "POST", body: JSON.stringify(payload) }),

  login: (payload: { email: string; password: string }): Promise<AuthResponse> =>
    request("/auth/login", { method: "POST", body: JSON.stringify(payload) }),

  me: (): Promise<User> => request("/auth/me"),

  predict: (payload: ShipmentPayload, log = true): Promise<Prediction> =>
    request(`/predict${log ? "" : "?log=false"}`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  options: (): Promise<PredictionOptions> => request("/predict/options"),

  history: (): Promise<PredictionHistory[]> => request("/predict/history?limit=100"),

  batch: async (file: File): Promise<BatchResponse> => {
    const form = new FormData();
    form.append("file", file);
    return request("/predict/batch", { method: "POST", body: form });
  },

  sampleCsv: (): Promise<void> => download("/predict/sample-csv", "routepulse_batch_sample.csv"),

  overview: (filters: { supplier?: string; shipping_method?: string; route?: string }): Promise<OverviewData> =>
    request(`/analytics/overview${queryString(filters)}`),

  drivers: (): Promise<DriverData> => request("/analytics/drivers"),

  slices: (groupBy: "supplier" | "route", model?: string): Promise<SliceData> =>
    request(`/analytics/slices${queryString({ group_by: groupBy, model })}`),

  models: (): Promise<ModelsData> => request("/analytics/models"),

  retrain: (): Promise<{
    status: string;
    trained_at: string;
    best_model: string;
    best_model_f1: number;
    rows_train: number;
    rows_test: number;
  }> => request("/analytics/retrain", { method: "POST" }),
};
