import { authUser, CORS_HEADERS as CORS } from "./auth-http";
import {
  createUser,
  getUserById,
  getUserByName,
  listRooms,
  recentMatches,
  roomExists,
  touchLogin,
  type Env,
  type UserRow
} from "./db";
import { hashPassword, signToken, uid, verifyPassword, verifyToken } from "./auth";
import { GameRoom } from "./room";
import { randomInt } from "../shared/cards";
import {
  AVATARS,
  DEFAULT_SETTINGS,
  VARIANTS,
  type AvatarId,
  type GameSettings,
  type UserProfile
} from "../shared/types";

const DAY_MS = 24 * 60 * 60 * 1000;
const TOKEN_TTL = 30 * DAY_MS;
const GUEST_TTL = 7 * DAY_MS;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

type JsonBody = Record<string, unknown>;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS }
  });
}

function err(message: string, status = 400): Response {
  return json({ ok: false, error: message }, status);
}

function profile(row: UserRow): UserProfile {
  return {
    id: row.id,
    username: row.username,
    nickname: row.nickname,
    avatar: row.avatar,
    coins: row.coins,
    wins: row.wins,
    losses: row.losses,
    draws: row.draws,
    createdAt: row.created_at
  };
}

async function session(env: Env, user: UserProfile, ttl = TOKEN_TTL): Promise<Response> {
  const token = await signToken({ uid: user.id, name: user.nickname, exp: Date.now() + ttl }, env.JWT_SECRET);
  return json({ ok: true, token, user });
}

function isJsonBody(value: unknown): value is JsonBody {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJson(req: Request): Promise<JsonBody | null> {
  try {
    const value: unknown = await req.json();
    return isJsonBody(value) ? value : null;
  } catch {
    return null;
  }
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function avatarValue(value: unknown): AvatarId {
  return AVATARS.find((avatar) => avatar === value) ?? AVATARS[randomInt(AVATARS.length)];
}

function roomCode(): string {
  let code = "";
  for (let index = 0; index < 5; index += 1) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

function allowedNumber(value: unknown, allowed: readonly number[], fallback: number): number {
  const number = Number(value);
  return allowed.includes(number) ? number : fallback;
}

function roomSettings(body: JsonBody | null): GameSettings {
  const players = Number(body?.players);
  return {
    ...DEFAULT_SETTINGS,
    players: VARIANTS[players] ? players as GameSettings["players"] : DEFAULT_SETTINGS.players,
    baseScore: allowedNumber(body?.baseScore, [5, 10, 20, 50], DEFAULT_SETTINGS.baseScore),
    turnSeconds: allowedNumber(body?.turnSeconds, [15, 25, 40], DEFAULT_SETTINGS.turnSeconds),
    botFill: body?.botFill !== false,
    allowSpectator: body?.allowSpectator !== false
  };
}

const worker_default = {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "OPTIONS" && url.pathname.startsWith("/api/")) {
      return new Response(null, { status: 204, headers: CORS });
    }
    if (url.pathname === "/ws") {
      const token = url.searchParams.get("token") ?? "";
      const payload = await verifyToken(token, env.JWT_SECRET);
      if (!payload) return new Response("unauthorized", { status: 401 });
      const userId = typeof payload.uid === "string" ? payload.uid : "";
      const name = typeof payload.name === "string" ? payload.name : "玩家";
      if (!userId) return new Response("unauthorized", { status: 401 });
      const code = (url.searchParams.get("room") ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!code) return new Response("room required", { status: 400 });
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      const headers = new Headers(request.headers);
      headers.set("x-user-id", userId);
      headers.set("x-user-name", encodeURIComponent(name));
      headers.set("x-user-avatar", encodeURIComponent(url.searchParams.get("avatar") ?? "panda"));
      headers.set("x-room-code", code);
      return stub.fetch(new Request(`https://room/ws?${url.searchParams.toString()}`, { headers }));
    }
    if (url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env, url);
      } catch (error) {
        const message = error instanceof Error ? error.message : "服务器错误";
        return err(message, 500);
      }
    }
    return env.ASSETS.fetch(request);
  }
} satisfies ExportedHandler<Env>;

async function handleApi(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;
  if (path === "/api/health") {
    return json({ ok: true, time: Date.now() });
  }

  if (path === "/api/auth/register" && req.method === "POST") {
    const body = await readJson(req);
    const username = stringValue(body?.username).trim().toLowerCase();
    const password = stringValue(body?.password);
    if (!/^[a-z0-9_]{3,16}$/.test(username)) {
      return err("用户名需为 3-16 位字母、数字或下划线");
    }
    if (password.length < 6) return err("密码至少 6 位");
    if (await getUserByName(env, username)) return err("该用户名已被注册", 409);
    const { hash, salt } = await hashPassword(password);
    const id = uid();
    const nickname = stringValue(body?.nickname ?? username).trim().slice(0, 12) || username;
    const avatar = avatarValue(body?.avatar);
    await createUser(env, { id, username, nickname, avatar, hash, salt });
    const row = await getUserById(env, id);
    if (!row) return err("用户创建失败", 500);
    return session(env, profile(row));
  }

  if (path === "/api/auth/login" && req.method === "POST") {
    const body = await readJson(req);
    const username = stringValue(body?.username).trim().toLowerCase();
    const password = stringValue(body?.password);
    const row = await getUserByName(env, username);
    if (!row) return err("用户名或密码错误", 401);
    const valid = await verifyPassword(password, row.pass_hash, row.salt);
    if (!valid) return err("用户名或密码错误", 401);
    await touchLogin(env, row.id);
    return session(env, profile(row));
  }

  if (path === "/api/auth/guest" && req.method === "POST") {
    const body = await readJson(req);
    const suppliedNickname = stringValue(body?.nickname).trim().slice(0, 12);
    const nickname = suppliedNickname || `游客${randomInt(9000) + 1000}`;
    const id = `guest_${uid()}`;
    const avatar = avatarValue(body?.avatar);
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO users (id, username, nickname, avatar, pass_hash, salt, coins, wins, losses, draws, created_at, last_login_at)
       VALUES (?, ?, ?, ?, '', '', 5000, 0, 0, 0, ?, ?)`
    ).bind(id, `guest_${id.slice(6, 16)}`, nickname, avatar, now, now).run();
    return session(env, {
      id, username: "", nickname, avatar, coins: 5000, wins: 0, losses: 0, draws: 0, createdAt: now
    }, GUEST_TTL);
  }

  if (path === "/api/me" && req.method === "GET") {
    const row = await authUser(req, env);
    if (!row) return err("未登录", 401);
    return json({ ok: true, user: profile(row) });
  }
  if (path === "/api/history" && req.method === "GET") {
    const row = await authUser(req, env);
    if (!row) return err("未登录", 401);
    return json({ ok: true, matches: await recentMatches(env, row.id) });
  }
  if (path === "/api/rooms" && req.method === "GET") {
    return json({ ok: true, rooms: await listRooms(env) });
  }

  if (path === "/api/rooms" && req.method === "POST") {
    const row = await authUser(req, env);
    if (!row) return err("未登录", 401);
    const settings = roomSettings(await readJson(req));
    const { players, baseScore, turnSeconds } = settings;
    let code = roomCode();
    for (let attempt = 0; attempt < 6 && await roomExists(env, code); attempt += 1) {
      code = roomCode();
    }
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO rooms (code, host_id, host_name, capacity, players, status, base_score, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, 'waiting', ?, ?, ?)`
    ).bind(code, row.id, row.nickname, players, baseScore, now, now).run();
    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    await stub.fetch(
      new Request(`https://room/init?players=${players}&base=${baseScore}&turn=${turnSeconds}&bot=${settings.botFill ? 1 : 0}&spectate=${settings.allowSpectator ? 1 : 0}`, {
        headers: {
          "x-user-id": row.id,
          "x-user-name": encodeURIComponent(row.nickname),
          "x-user-avatar": encodeURIComponent(row.avatar),
          "x-room-code": code
        }
      })
    );
    return json({ ok: true, code, settings });
  }

  const stateMatch = path.match(/^\/api\/rooms\/([A-Z0-9]{4,8})\/state$/);
  if (stateMatch && req.method === "GET") {
    const stub = env.ROOMS.get(env.ROOMS.idFromName(stateMatch[1]));
    const response = await stub.fetch(new Request("https://room/info"));
    return json({ ok: true, state: await response.json() });
  }

  const roomMatch = path.match(/^\/api\/rooms\/([A-Z0-9]{4,8})$/);
  if (roomMatch && req.method === "GET") {
    const code = roomMatch[1];
    const row = await env.DB.prepare(
      "SELECT code, host_name, players, capacity, status, base_score FROM rooms WHERE code = ?"
    ).bind(code).first<{
      code: string;
      host_name: string;
      players: number;
      capacity: number;
      status: string;
      base_score: number;
    }>();
    if (!row) return err("房间不存在或已关闭", 404);
    return json({
      ok: true,
      room: {
        code: row.code,
        hostName: row.host_name,
        players: row.players,
        capacity: row.capacity,
        status: row.status,
        baseScore: row.base_score
      }
    });
  }
  if (roomMatch && req.method === "DELETE") {
    const row = await authUser(req, env);
    if (!row) return err("未登录", 401);
    const code = roomMatch[1];
    const room = await env.DB.prepare("SELECT host_id FROM rooms WHERE code = ?").bind(code).first<{ host_id: string | null }>();
    if (!room) return err("房间不存在或已关闭", 404);
    if (room.host_id !== row.id) return err("只有房主可以解散房间", 403);
    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    const response = await stub.fetch(new Request("https://room/destroy", {
      method: "POST",
      headers: { "x-user-id": row.id, "x-room-code": code }
    }));
    if (response.status === 403) return err("只有房主可以解散房间", 403);
    if (!response.ok) return err("解散房间失败", response.status);
    return json({ ok: true });
  }
  return err("接口不存在", 404);
}

export { GameRoom };
export default worker_default;
