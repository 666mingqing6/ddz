import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientMessage, ServerMessage } from "../../shared/types";
import type { Env } from "../../worker/db";
import worker, { GameRoom } from "../../worker/index";

// Exercise the routes with a resolved identity, without loading the HTTP adapter.
type Viewer = { id: string; nickname: string; avatar: string };
const identity = vi.hoisted(() => vi.fn<() => Promise<Viewer | null>>());
const host = { id: "host", nickname: "房主", avatar: "panda" };
vi.mock("../../worker/auth-http", () => ({ authUser: identity, CORS_HEADERS: {} }));

beforeEach(() => {
  identity.mockReset().mockResolvedValue(null);
});

function api() {
  const db = {
    prepare: vi.fn().mockReturnThis(),
    bind: vi.fn().mockReturnThis(),
    first: vi.fn().mockResolvedValue(null),
    run: vi.fn()
  };
  const roomFetch = vi.fn().mockResolvedValue(Response.json({ ok: true }));
  const rooms = { idFromName: vi.fn(), get: vi.fn(() => ({ fetch: roomFetch })) };
  const assets = { fetch: vi.fn().mockResolvedValue(new Response("asset")) };
  const env = { DB: db, ROOMS: rooms, ASSETS: assets } as unknown as Env;
  const request = (path: string, init?: RequestInit) =>
    worker.fetch(new Request(`https://game.test${path}`, init), env, {} as ExecutionContext);
  return { db, rooms, roomFetch, assets, request };
}

describe("Worker request boundaries", () => {
  it("separates API preflight, unknown API routes and public asset requests", async () => {
    const { request, assets } = api();
    const preflight = await request("/api/rooms", { method: "OPTIONS" });
    expect(preflight.status).toBe(204);
    expect(await preflight.text()).toBe("");
    const missing = await request("/api/unknown");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ ok: false });
    expect(assets.fetch).not.toHaveBeenCalled();
    expect(await (await request("/index.html")).text()).toBe("asset");
    expect(assets.fetch).toHaveBeenCalledOnce();
  });

  it("rejects incomplete registration before any database access", async () => {
    const { request, db } = api();
    for (const [body, field] of [["[]", "用户名"], ['{"username":"ab"}', "用户名"], ['{"username":"player"}', "密码"]]) {
      const response = await request("/api/auth/register", { method: "POST", body });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ ok: false, error: expect.stringContaining(field) });
    }
    expect(db.prepare).not.toHaveBeenCalled();
  });

  it.each(["ABC", "ABCDEFGHI", "ab12", "AB-CD"])("rejects invalid REST room code %s", async (code) => {
    const { request, db, rooms, assets } = api();
    for (const suffix of ["", "/state"]) {
      const response = await request(`/api/rooms/${code}${suffix}`);
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ ok: false });
    }
    expect(db.prepare).not.toHaveBeenCalled();
    expect(rooms.idFromName).not.toHaveBeenCalled();
    expect(assets.fetch).not.toHaveBeenCalled();
  });

  it.each(["AB12", "A1B2C3D4"])("routes valid boundary code %s to the intended room", async (code) => {
    const { request, rooms, roomFetch } = api();
    expect((await request(`/api/rooms/${code}/state`)).status).toBe(200);
    expect(rooms.idFromName).toHaveBeenCalledWith(code);
    expect(roomFetch).toHaveBeenCalledOnce();
  });

  it("rechecks an occupied code and creates a room with the allowed alphabet and settings", async () => {
    const { request, db, rooms } = api();
    identity.mockResolvedValue(host);
    db.first.mockResolvedValueOnce({ code: "taken" });
    const response = await request("/api/rooms", {
      method: "POST", body: JSON.stringify({ players: 5, baseScore: -1, turnSeconds: 0 })
    });
    expect(response.status).toBe(200);
    const body = await response.json() as { code: string };
    expect(body).toMatchObject({
      ok: true, code: expect.stringMatching(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/),
      settings: { players: 3, baseScore: 10, turnSeconds: 25 }
    });
    expect(db.first).toHaveBeenCalledTimes(2);
    expect(db.bind).toHaveBeenNthCalledWith(2, body.code);
    expect(db.run).toHaveBeenCalledOnce();
    expect(rooms.idFromName).toHaveBeenCalledWith(body.code);
  });

  it("stops unauthenticated requests before invoking the room", async () => {
    const { request, db, rooms } = api();
    expect((await request("/api/rooms/AB12", { method: "DELETE" })).status).toBe(401);
    expect((await request("/ws?room=AB12")).status).toBe(401);
    expect(db.prepare).not.toHaveBeenCalled();
    expect(rooms.idFromName).not.toHaveBeenCalled();
  });

  it.each([
    { row: null, status: 404 },
    { row: { host_id: host.id }, status: 403 }
  ])("stops a delete at the D1 ownership check ($status)", async ({ row, status }) => {
    const { request, db, roomFetch } = api();
    identity.mockResolvedValue({ id: "guest", nickname: "玩家", avatar: "fox" });
    db.first.mockResolvedValue(row);
    const response = await request("/api/rooms/AB12", { method: "DELETE" });
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ ok: false });
    expect(db.bind).toHaveBeenCalledWith("AB12");
    expect(roomFetch).not.toHaveBeenCalled();
    expect(db.run).not.toHaveBeenCalled();
  });

  it.each([200, 403])("honors the live room's decision (%i) after the D1 check", async (status) => {
    const { request, db, roomFetch } = api();
    identity.mockResolvedValue(host);
    db.first.mockResolvedValue({ host_id: host.id });
    roomFetch.mockResolvedValue(new Response(null, { status }));
    const response = await request("/api/rooms/AB12", { method: "DELETE" });
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ ok: status === 200 });
    expect(roomFetch).toHaveBeenCalledOnce();
    expect(roomFetch).toHaveBeenCalledWith(expect.objectContaining({ method: "POST", url: "https://room/destroy" }));
  });
});

function connection(seat: number) {
  const messages: ServerMessage[] = [];
  const uid = `player-${seat}`;
  const socket = {
    deserializeAttachment: () => ({ uid, seat, spectator: seat === -1 }),
    send: (data: string) => messages.push(JSON.parse(data))
  } as unknown as WebSocket;
  return { uid, socket, messages };
}

async function table() {
  const players = [connection(0), connection(1)];
  const spectator = connection(-1);
  const state = {
    blockConcurrencyWhile: (run: () => Promise<void>) => run(),
    storage: { get: vi.fn(), put: vi.fn(), setAlarm: vi.fn(), deleteAlarm: vi.fn() },
    getWebSockets: () => [...players, spectator].map((peer) => peer.socket)
  } as unknown as DurableObjectState;
  const db = { prepare: vi.fn().mockReturnThis(), bind: vi.fn().mockReturnThis(), run: vi.fn() };
  const game = new GameRoom(state, { DB: db } as unknown as Env);
  await game.fetch(new Request("https://room/init?players=2&bot=0"));
  const room = game.room!;
  players.forEach(({ uid }, seat) => Object.assign(room.seats[seat], { userId: uid, online: true }));
  const send = (peer: ReturnType<typeof connection>, message: ClientMessage) =>
    game.webSocketMessage(peer.socket, JSON.stringify(message));
  return { players, spectator, room, send };
}

describe("Room visibility and actions", () => {
  it("keeps unannounced bottom cards private and spectators out of the game", async () => {
    const { players, spectator, room, send } = await table();
    await send(players[0], { t: "start" });
    expect(room.bottom).toHaveLength(20);
    for (const [seat, player] of players.entries()) {
      expect(player.messages.at(-1)).toMatchObject({
        t: "state", seat, hand: room.seats[seat].hand, state: { bottom: [], bottomRevealed: false }
      });
    }
    const view = spectator.messages.at(-1);
    expect(view).toMatchObject({
      t: "state", seat: -1, hand: [], state: { bottom: [], bottomRevealed: false }
    });
    if (view?.t !== "state") throw new Error("Expected a spectator state");
    for (const player of view.state.players) {
      expect(player.handCount).toBe(17);
      expect(player).not.toHaveProperty("hand");
    }
    await send(spectator, { t: "bid", score: 3 });
    expect(spectator.messages.at(-1)).toEqual({ t: "error", message: "观战模式无法操作牌局" });
    expect(room.bidCount).toBe(0);
    await send(players[room.turn], { t: "bid", score: 3 });
    expect(spectator.messages.at(-1)).toMatchObject({
      t: "state", seat: -1, hand: [], state: { bottom: room.bottom, bottomRevealed: true }
    });
  });

  it("denies settings changes and manual start by a non-host", async () => {
    const { players, room, send } = await table();
    await send(players[1], { t: "settings", patch: { baseScore: 50 } });
    await send(players[1], { t: "start" });
    expect(players[1].messages).toMatchObject([{ t: "error" }, { t: "error" }]);
    expect(players[0].messages).toHaveLength(0);
    expect(room).toMatchObject({ phase: "waiting", settings: { baseScore: 10 } });
  });

  it("rejects missing, foreign and repeated card IDs without consuming the turn", async () => {
    const { players, room, send } = await table();
    await send(players[0], { t: "start" });
    const turn = room.turn;
    const leader = players[turn];
    await send(leader, { t: "bid", score: 3 });
    const hand = room.seats[turn].hand.slice();
    const own = hand[0].id;
    const other = room.seats[1 - turn].hand[0].id;
    for (const cards of [[], ["unknown"], [other], [own, own]]) {
      await send(leader, { t: "play", cards });
      expect(leader.messages.pop()).toMatchObject({ t: "error" });
      expect(room.seats[turn].hand).toEqual(hand);
      expect(room).toMatchObject({ turn, history: [], lastPlay: null, multiplier: 3, bombCount: 0 });
    }
    await send(leader, { t: "play", cards: [own] });
    expect(room.seats[turn].hand).toEqual(hand.slice(1));
    expect(room.history).toMatchObject([{ seat: turn, cards: [hand[0]] }]);
  });

  it("broadcasts only cleaned chat text up to 40 characters and ignores empty messages", async () => {
    const { players, spectator, send } = await table();
    await send(players[0], { t: "chat", text: "<>\u0000" });
    expect(spectator.messages).toHaveLength(0);
    await send(players[0], { t: "chat", text: "好<牌>\n" + "呀".repeat(45) });
    for (const peer of [...players, spectator]) {
      expect(peer.messages).toMatchObject([{
        t: "state", events: [{ t: "chat", seat: 0, text: "好牌" + "呀".repeat(38) }]
      }]);
    }
  });
});
