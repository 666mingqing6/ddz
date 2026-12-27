import { afterEach, expect, it, vi } from "vitest";
import * as ai from "../../shared/ai";
import { createDeck } from "../../shared/cards";
import { VARIANTS, type ServerMessage } from "../../shared/types";
import { listRooms, type Env } from "../../worker/db";
import { GameRoom } from "../../worker/room";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function connection(uid: string, seat: number) {
  const messages: ServerMessage[] = [];
  const socket = {
    readyState: WebSocket.OPEN,
    deserializeAttachment: () => ({ uid, seat, spectator: seat < 0 }),
    send: (data: string) => messages.push(JSON.parse(data)),
    close: vi.fn()
  } as unknown as WebSocket;
  return { socket, messages };
}

async function setup(init = true) {
  const host = connection("host", 0);
  const sockets: WebSocket[] = [];
  let stored: GameRoom["room"] = null;
  const storage = {
    get: async () => structuredClone(stored),
    put: vi.fn(async (_: string, value: GameRoom["room"]) => { stored = structuredClone(value); }),
    setAlarm: vi.fn(), deleteAlarm: vi.fn(), deleteAll: vi.fn(() => { stored = null; })
  };
  const state = {
    storage, blockConcurrencyWhile: (fn: () => Promise<void>) => fn(),
    getWebSockets: () => sockets, acceptWebSocket: (socket: WebSocket) => sockets.push(socket)
  } as unknown as DurableObjectState;
  const db = {
    prepare: vi.fn().mockReturnThis(), bind: vi.fn().mockReturnThis(),
    run: vi.fn(), batch: vi.fn(), first: vi.fn()
  };
  const env = { DB: db } as unknown as Env;
  const game = new GameRoom(state, env);
  if (init) {
    await game.fetch(new Request("https://room/init", { headers: { "x-user-id": "host", "x-room-code": "ABCD" } }));
    game.room!.seats[0].online = true;
    sockets.push(host.socket);
  }
  const send = (msg: object, socket = host.socket) => game.webSocketMessage(socket, JSON.stringify(msg));
  return { game, send, host, sockets, storage, db, state, env };
}

it("uses the shared bid, passes on ties, and only times out humans", async () => {
  const { game, send, host, storage } = await setup();
  const choose = vi.spyOn(ai, "chooseBid").mockReturnValue(2);
  await send({ t: "start" });
  const r = game.room!;
  expect(host.messages.pop()).toMatchObject({ events: [{ t: "deal" }, { t: "turn", seat: r.turn }] });
  r.turn = 1;
  r.deadline = 1;
  await game.alarm();
  expect(choose).toHaveBeenCalledWith(r.seats[1].hand, {
    mySeat: 1, handCounts: [17, 17, 17], landlordSeat: null, lastPlaySeat: null, variant: VARIANTS[3]
  });
  expect(r.highestBid).toBe(2);
  expect(host.messages.splice(0)).toMatchObject([{ events: [{ t: "bid", score: 2 }, { t: "turn", seat: 2 }] }]);
  expect(storage.setAlarm).toHaveBeenLastCalledWith(r.deadline + 120);
  r.deadline = 1;
  await game.alarm();
  expect(r.seats[2].bid).toBe(0);
  expect(r.log.join(" ")).not.toContain("超时");
  for (const score of [4, 2, 1, null]) {
    await send({ t: "bid", score });
    expect(host.messages.at(-1)?.t).toBe("error");
    expect(r.bidCount).toBe(2);
  }
  r.deadline = 1;
  await game.alarm();
  expect(choose).toHaveBeenCalledTimes(2);
  expect(r.log.join(" ")).toContain("超时未叫分");
  expect(r.landlordSeat).toBe(1);
  expect(host.messages.at(-1)).toMatchObject({
    events: [{ t: "bid", seat: 0, score: 0 }, { t: "system" }, { t: "turn", seat: 1 }]
  });
});

it("redeals once when nobody bids and resets the round counter for bombs", async () => {
  const { game, host, send, storage } = await setup();
  await send({ t: "start" });
  const r = game.room!;
  Object.assign(r, { turn: 0, bidCount: 2, bombCount: 3 });
  storage.setAlarm.mockClear();
  host.messages.length = 0;
  await send({ t: "bid", score: 0 });
  expect(r).toMatchObject({ round: 2, bombCount: 0, bidCount: 0, phase: "bidding" });
  expect(storage.setAlarm).toHaveBeenCalledTimes(1);
  expect(host.messages).toMatchObject([{
    events: [{ t: "bid" }, { t: "system" }, { t: "deal" }, { t: "turn", seat: r.turn }]
  }]);
});

it("preserves the stored turn on chat, hint, and early alarms, and only shortens it for auto", async () => {
  const { game, host, send, storage } = await setup();
  const now = vi.spyOn(Date, "now").mockReturnValue(100000);
  await send({ t: "start" });
  const r = game.room!;
  r.turn = 0;
  await send({ t: "bid", score: 3 });
  expect(r.deadline).toBe(125000);
  now.mockReturnValue(102000);
  await send({ t: "chat", text: "hi" });
  await send({ t: "hint" });
  await game.alarm();
  expect(r.deadline).toBe(125000);
  expect(storage.setAlarm).toHaveBeenLastCalledWith(125120);
  await send({ t: "auto", on: true });
  expect(r.deadline).toBe(102800);
  expect(host.messages.at(-1)).toMatchObject({ state: { deadline: 102800 } });
  now.mockReturnValue(102100);
  await send({ t: "auto", on: true });
  expect(storage.setAlarm).toHaveBeenLastCalledWith(102920);
  await game.webSocketClose(host.socket);
  expect(r.seats[0]).toMatchObject({ auto: true, autoByDisconnect: true });
  expect(r.deadline).toBe(102400);
  expect((await storage.get())?.deadline).toBe(102400);
});

it.each(["bomb", "rocket", "kingbomb"])("counts a finishing %s once without a new turn", async (type) => {
  const { game, host, send } = await setup();
  if (type === "kingbomb") await send({ t: "settings", patch: { players: 4 } });
  await send({ t: "start" });
  const r = game.room!;
  r.turn = 0;
  await send({ t: "bid", score: 3 });
  const hand = createDeck(type === "kingbomb" ? 2 : 1).filter(card => type === "bomb" ? card.rank === 3 : card.rank >= 16);
  r.seats[0].hand = hand;
  host.messages.length = 0;
  await send({ t: "play", cards: hand.map(card => card.id) });
  expect(host.messages).toMatchObject([{
    state: { phase: "settled", deadline: 0, result: { bombCount: 1, multiplier: 12 } },
    events: [{ t: "play", bomb: true, combo: { type } }, { t: "settle" }]
  }]);
  expect(r.turnKey).toBe("");
});

it("restores missing fields from legacy storage and ignores a superseded connection closing", async () => {
  const { game, send, host, sockets, storage, state, env } = await setup();
  await send({ t: "start" });
  const r = game.room!;
  r.turn = 0;
  await send({ t: "bid", score: 3 });
  const legacy = structuredClone(r);
  Reflect.deleteProperty(legacy, "turnKey");
  Reflect.deleteProperty(legacy, "bombCount");
  for (const seat of legacy.seats) Reflect.deleteProperty(seat, "autoByDisconnect");
  legacy.history.push({
    action: "play", seat: 0, cards: createDeck().filter(card => card.rank >= 16),
    combo: { type: "rocket", rank: 17, size: 2, len: 1 }
  });
  await storage.put("room", legacy);
  const restored = new GameRoom(state, env);
  await restored.fetch(new Request("https://room/info"));
  expect(restored.room).toMatchObject({ bombCount: 1, turnKey: "" });
  sockets.push(connection("host", 0).socket);
  await restored.webSocketClose(host.socket);
  expect(restored.room!.seats[0]).toMatchObject({ online: true, auto: false, autoByDisconnect: false });
});

it("returns errors to the requesting seat and checks the live host before destroying", async () => {
  const { game, send, host, sockets, storage } = await setup();
  const guest = connection("guest", 1);
  sockets.push(guest.socket);
  game.room!.settings.botFill = false;
  game.room!.seats[1].userId = "guest";
  await send({ t: "start" });
  expect(host.messages).toContainEqual({ t: "error", message: "人数不足，无法开始" });
  guest.messages.length = 0;
  await send({ t: "kick", seat: 0 }, guest.socket);
  await send({ t: "addBot" }, guest.socket);
  expect(guest.messages).toEqual(Array(2).fill({ t: "error", message: "只有房主可以操作" }));
  const destroy = (id: string) => game.fetch(new Request("https://room/destroy", {
    method: "POST", headers: { "x-user-id": id }
  }));
  expect((await destroy("guest")).status).toBe(403);
  expect(storage.deleteAll).not.toHaveBeenCalled();
  await game.webSocketClose(host.socket);
  expect(game.room!.hostSeat).toBe(1);
  expect((await destroy("host")).status).toBe(403);
  expect((await destroy("guest")).status).toBe(200);
  expect(game.room).toBeNull();
  expect(storage.deleteAll).toHaveBeenCalledOnce();
  expect((await destroy("guest")).status).toBe(200);
});

it("rebuilds from D1 with the offline host reserved even when a guest connects first", async () => {
  const { game, db } = await setup(false);
  db.first.mockResolvedValue({ code: "ABCD", capacity: 4, base_score: 50, host_id: "host", host_name: "房主" });
  const messages: ServerMessage[] = [];
  let attachment: unknown;
  const server = {
    serializeAttachment: (value: unknown) => { attachment = value; },
    deserializeAttachment: () => attachment,
    send: (data: string) => messages.push(JSON.parse(data))
  };
  // Node's Response constructor does not support a Worker WebSocket upgrade.
  const request = new Request("https://room/ws?players=2&base=5", {
    headers: { Upgrade: "websocket", "x-room-code": "ABCD", "x-user-id": "guest" }
  });
  vi.stubGlobal("WebSocketPair", class { 0 = {}; 1 = server; });
  vi.stubGlobal("Response", class {});
  await game.fetch(request);
  expect(game.room?.settings).toEqual({ players: 4, baseScore: 50, turnSeconds: 25, botFill: true, allowSpectator: true });
  expect(game.room?.seats[0]).toMatchObject({ userId: "host", name: "房主", online: false, ready: false });
  expect(messages).toMatchObject([{ t: "state", seat: 1, state: { hostSeat: 0, roomCode: "ABCD" } }]);
});

it("throttles even overlapping or failed cleanup attempts without skipping lobby reads", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(0);
  const db = {
    prepare: vi.fn().mockReturnThis(), bind: vi.fn().mockReturnThis(),
    batch: vi.fn().mockRejectedValueOnce(new Error("busy")), all: vi.fn().mockResolvedValue({ results: [] })
  };
  const env = { DB: db } as unknown as Env;
  await Promise.all([listRooms(env), listRooms(env)]);
  now.mockReturnValue(299999);
  await listRooms(env);
  expect(db.batch).toHaveBeenCalledOnce();
  now.mockReturnValue(300000);
  await listRooms(env);
  expect(db.batch).toHaveBeenCalledTimes(2);
  expect(db.all).toHaveBeenCalledTimes(4);
  expect(db.bind).toHaveBeenLastCalledWith(300000 - 6 * 60 * 60 * 1000);
});
