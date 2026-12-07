import type { FieldIssue } from "./types";

/** Base URL of the backend. Empty means same origin: Vite proxy in dev, nginx in Docker, rewrites on Vercel. */
const BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
const SESSION_KEY = "smartbus.session";
let memorySession: string | null = null;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors: FieldIssue[];
  readonly body: unknown;

  constructor(status: number, code: string, message: string, errors: FieldIssue[], body: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.body = body;
  }

  fieldError(field: string): string | undefined {
    return this.errors.find((issue) => issue.field === field)?.message;
  }
}

export function storedToken(): string | null {
  const session = sessionStore.read<{ accessToken?: string; expiresAt?: string }>();
  if (!session?.accessToken) return null;
  if (session.expiresAt) {
    const exp = Date.parse(session.expiresAt);
    if (Number.isFinite(exp) && exp <= Date.now()) {
      sessionStore.clear();
      return null;
    }
  }
  return session.accessToken;
}

type Options = {
  method?: string;
  body?: unknown;
  form?: FormData;
  signal?: AbortSignal;
  /** Return the body of these non-2xx statuses instead of throwing (e.g. 422 upload reports). */
  acceptStatuses?: number[];
};

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const token = storedToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (options.form) {
    body = options.form;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  const response = await fetch(`${BASE}${path}`, {
    method: options.method ?? (body ? "POST" : "GET"),
    headers,
    body,
    signal: options.signal,
  });
  const text = await response.text();
  const contentType = response.headers.get("content-type") ?? "";
  if (response.ok && text && contentType.includes("text/html")) {
    throw new ApiError(502, "INVALID_UPSTREAM_RESPONSE", "Máy chủ trả về HTML thay vì dữ liệu JSON", [], text);
  }
  const data: unknown = text ? safeJson(text) : null;
  if (response.ok || options.acceptStatuses?.includes(response.status)) {
    return data as T;
  }
  const error = (data ?? {}) as { code?: string; message?: string; errors?: FieldIssue[] };
  if (response.status === 401 && token) {
    window.dispatchEvent(new Event("smartbus:unauthorized"));
  }
  throw new ApiError(response.status, error.code ?? "HTTP_" + response.status,
    error.message ?? "Không kết nối được máy chủ", error.errors ?? [], data);
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export const sessionStore = {
  key: SESSION_KEY,
  read<T>(): T | null {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY) ?? memorySession;
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      if (!memorySession) return null;
      try {
        return JSON.parse(memorySession) as T;
      } catch {
        return null;
      }
    }
  },
  write(value: unknown) {
    const serialized = JSON.stringify(value);
    try {
      sessionStorage.setItem(SESSION_KEY, serialized);
      memorySession = null;
    } catch {
      // private mode: memorySession keeps the session alive for this tab when sessionStorage is blocked
      memorySession = serialized;
    }
  },
  clear() {
    memorySession = null;
    try {
      sessionStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem("smartbus.rejected-uploads");
    } catch {
      // ignore
    }
  },
};
