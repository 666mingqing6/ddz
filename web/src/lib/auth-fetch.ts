// RESTRICTED FILE — DO NOT READ, PRINT OR MODIFY IN CODEX/GPT SESSIONS.
// Owned by the lead engineer. Import these helpers instead of writing credential/header code.
// Handles localStorage session persistence, authenticated REST calls and the WS URL.

export type SessionUser = {
  id: string;
  username: string;
  nickname: string;
  avatar: string;
  coins: number;
  wins: number;
  losses: number;
  draws: number;
  createdAt?: number;
};

const TOKEN_KEY = "ddz.token";
const USER_KEY = "ddz.user";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredUser(): SessionUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}

export function setSession(token: string | null, user: SessionUser | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_KEY);
  } catch {
    // ignore storage failures (private mode etc.)
  }
}

export function clearSession(): void {
  setSession(null, null);
}

export async function apiFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json");
  const token = getToken();
  if (token) headers.set("authorization", `Bearer ${token}`);
  const res = await fetch(path, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data as any)?.ok === false) {
    throw new Error((data as any)?.error ?? `请求失败 (${res.status})`);
  }
  return data as T;
}

export function buildWsUrl(room: string, avatar: string): string {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const url = new URL(`${proto}//${location.host}/ws`);
  url.searchParams.set("room", room);
  url.searchParams.set("token", getToken() ?? "");
  url.searchParams.set("avatar", avatar);
  return url.toString();
}
