export interface Env {
  DB: D1Database;
  ROOMS: DurableObjectNamespace;
  ASSETS: Fetcher;
  JWT_SECRET: string;
  EMPTY_GRACE_SECONDS?: string;
  EMPTY_TTL_SECONDS?: string;
  [key: string]: unknown;
}

export interface UserRow {
  id: string;
  username: string;
  nickname: string;
  avatar: string;
  pass_hash: string;
  salt: string;
  coins: number;
  wins: number;
  losses: number;
  draws: number;
  created_at: number;
  last_login_at: number;
}

export interface NewUser {
  id: string;
  username: string;
  nickname: string;
  avatar: string;
  hash: string;
  salt: string;
}

export async function getUserByName(env: Env, username: string): Promise<UserRow | null> {
  return env.DB.prepare("SELECT * FROM users WHERE username = ?").bind(username.toLowerCase()).first<UserRow>();
}

export async function getUserById(env: Env, id: string): Promise<UserRow | null> {
  return env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<UserRow>();
}

export async function createUser(env: Env, user: NewUser): Promise<void> {
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO users (id, username, nickname, avatar, pass_hash, salt, coins, wins, losses, draws, created_at, last_login_at)
     VALUES (?, ?, ?, ?, ?, ?, 10000, 0, 0, 0, ?, ?)`
  ).bind(user.id, user.username.toLowerCase(), user.nickname, user.avatar, user.hash, user.salt, now, now).run();
}

export async function touchLogin(env: Env, id: string): Promise<void> {
  await env.DB.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(Date.now(), id).run();
}

export async function removeRoom(env: Env, code: string): Promise<void> {
  await env.DB.prepare("DELETE FROM rooms WHERE code = ?").bind(code).run();
}

const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
let lastCleanupAt = -Infinity;

export async function listRooms(env: Env): Promise<Array<Record<string, unknown>>> {
  const now = Date.now();
  const cutoff = now - 6 * 60 * 60 * 1000;
  if (now - lastCleanupAt >= CLEANUP_INTERVAL_MS) {
    // Reserve the interval before yielding so concurrent lobby reads share it.
    lastCleanupAt = now;
    try {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM rooms WHERE updated_at < ?").bind(cutoff),
        env.DB.prepare("DELETE FROM rooms WHERE players = 0 AND updated_at < ?").bind(now - 5 * 60 * 1000)
      ]);
    } catch {
      // Cleanup is best-effort and must not make the lobby unavailable.
    }
  }
  const { results } = await env.DB.prepare(
    "SELECT code, host_name, players, capacity, status, base_score, updated_at FROM rooms WHERE updated_at > ? ORDER BY updated_at DESC LIMIT 40"
  ).bind(cutoff).all<Record<string, unknown>>();
  return (results ?? []).map((row) => ({
    code: row.code,
    hostName: row.host_name,
    players: row.players,
    capacity: row.capacity,
    status: row.status === "playing" ? "playing" : "waiting",
    baseScore: row.base_score,
    updatedAt: row.updated_at
  }));
}

export async function roomExists(env: Env, code: string): Promise<boolean> {
  const row = await env.DB.prepare("SELECT code FROM rooms WHERE code = ?").bind(code).first<{ code: string }>();
  return !!row;
}

export async function recentMatches(env: Env, userId: string): Promise<Array<Record<string, unknown>>> {
  const { results } = await env.DB.prepare(
    `SELECT m.round, m.winner_role, m.base_score, m.multiplier, m.created_at, m.payload
     FROM matches m WHERE m.payload LIKE ? ORDER BY m.created_at DESC LIMIT 20`
  ).bind(`%"${userId}"%`).all<Record<string, unknown>>();
  return results ?? [];
}
