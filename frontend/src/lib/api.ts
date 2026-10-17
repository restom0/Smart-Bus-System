import type { FieldIssue } from "./types";

/** Base URL of the backend. Empty means same origin: Vite proxy in dev, nginx in Docker, rewrites on Vercel. */
const BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
const SESSION_KEY = "smartbus.session";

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
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as { accessToken: string }).accessToken : null;
  } catch {
    return null;
  }
}

type Options = {
  method?: string;
  body?: unknown;
  form?: FormData;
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
  const response = await fetch(`${BASE}${path}`, { method: options.method ?? (body ? "POST" : "GET"), headers, body });
  const text = await response.text();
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
      const raw = sessionStorage.getItem(SESSION_KEY);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  },
  write(value: unknown) {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(value));
    } catch {
      // private mode: the session lives only in memory for this tab
    }
  },
  clear() {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
  },
};
