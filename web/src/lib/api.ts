import type { GameSettings, Role, RoomInfo, RoomListItem, UserProfile } from "@shared/types";
import { apiFetch } from "./auth-fetch";

type Credentials = { username: string; password: string };
type ProfileOptions = { nickname?: string; avatar?: string };
type AuthResult = { token: string; user: UserProfile };
type RoomDetails = Omit<RoomListItem, "updatedAt">;

export interface MatchRow {
  round: number;
  winner_role: Role;
  base_score: number;
  multiplier: number;
  created_at: number;
  payload: string;
  spring?: boolean | number;
}

function post<T>(path: string, body: object) {
  return apiFetch<{ ok: true } & T>(path, { method: "POST", body: JSON.stringify(body) });
}

async function authenticate(path: string, body: Credentials | ProfileOptions): Promise<AuthResult> {
  const { token, user } = await post<AuthResult>(path, body);
  return { token, user };
}

export const auth = {
  register: (body: Credentials & ProfileOptions) => authenticate("/api/auth/register", body),
  login: (body: Credentials) => authenticate("/api/auth/login", body),
  guest: (body: ProfileOptions = {}) => authenticate("/api/auth/guest", body)
};

export async function me(): Promise<UserProfile> {
  const { user } = await apiFetch<{ ok: true; user: UserProfile }>("/api/me");
  return user;
}

export async function listRooms(): Promise<RoomListItem[]> {
  const { rooms } = await apiFetch<{ ok: true; rooms: RoomListItem[] }>("/api/rooms");
  return rooms;
}

export async function createRoom(options: GameSettings) {
  const { code, settings } = await post<{ code: string; settings: GameSettings }>("/api/rooms", options);
  return { code, settings };
}

export async function getRoom(code: string): Promise<RoomDetails> {
  const { room } = await apiFetch<{ ok: true; room: RoomDetails }>(`/api/rooms/${encodeURIComponent(code)}`);
  return room;
}

export async function getRoomState(code: string): Promise<RoomInfo> {
  const { state } = await apiFetch<{ ok: true; state: RoomInfo }>(`/api/rooms/${encodeURIComponent(code)}/state`);
  return state;
}

export async function deleteRoom(code: string): Promise<void> {
  await apiFetch<{ ok: true }>(`/api/rooms/${encodeURIComponent(code)}`, { method: "DELETE" });
}

export async function history(): Promise<MatchRow[]> {
  const { matches } = await apiFetch<{ ok: true; matches: MatchRow[] }>("/api/history");
  return matches;
}

export function parseRoomCode(value: string | null): string | null {
  const code = value?.trim();
  return code && /^[A-Za-z0-9]{4,8}$/.test(code) ? code.toUpperCase() : null;
}
