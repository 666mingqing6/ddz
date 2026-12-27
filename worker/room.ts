import { autoAction, chooseBid } from "../shared/ai";
import { createDeck, randomInt, shuffle, sortCards, takeCards } from "../shared/cards";
import { canBeat, detectCombo, isBomb } from "../shared/rules";
import { suggestPlay } from "../shared/hints";
import {
  AVATARS as BOT_AVATARS,
  DEFAULT_SETTINGS,
  type Card,
  type ClientMessage,
  type GameSettings,
  type GameView,
  type HistoryItem,
  type ResultView,
  type LastPlay,
  type Phase,
  type Role,
  type ServerEvent,
  type ServerMessage,
  VARIANTS
} from "../shared/types";
import { removeRoom, type Env } from "./db";
import { computeSettlement } from "./settle";

const BOT_NAMES = ["小美", "阿福", "老K", "豆豆", "阿呆", "花姐", "大龙", "小七"];
const EMPTY_GRACE_MS = 5_000;
const EMPTY_TTL_MS = 120_000;

interface RoomSeat {
  userId: string | null;
  name: string;
  avatar: string;
  isBot: boolean;
  ready: boolean;
  hand: Card[];
  role: Role | null;
  bid: number | null;
  score: number;
  auto: boolean;
  autoByDisconnect: boolean;
  passed: boolean;
  online: boolean;
  plays: number;
  lastSeen: number;
}

interface RoomState {
  code: string;
  hostSeat: number;
  settings: GameSettings;
  phase: Phase;
  seats: RoomSeat[];
  turn: number;
  landlordSeat: number | null;
  bottom: Card[];
  bottomRevealed: boolean;
  multiplier: number;
  bombCount: number;
  lastPlay: LastPlay | null;
  passCount: number;
  history: HistoryItem[];
  round: number;
  log: string[];
  result: ResultView | null;
  deadline: number;
  turnKey: string;
  bidCount: number;
  highestBid: number;
  highestBidSeat: number | null;
  emptySince: number;
  createdAt: number;
  updatedAt: number;
}

interface SocketAttachment {
  uid: string;
  name: string;
  avatar: string;
  seat: number;
  spectator: boolean;
}

function newSeat(): RoomSeat {
  return {
    userId: null,
    name: "",
    avatar: "",
    isBot: false,
    ready: false,
    hand: [],
    role: null,
    bid: null,
    score: 0,
    auto: false,
    autoByDisconnect: false,
    passed: false,
    online: false,
    plays: 0,
    lastSeen: 0
  };
}

function clean(text: unknown, max = 16): string {
  return String(text ?? "").replace(/[\u0000-\u001f<>]/g, "").slice(0, max);
}

function safeDecode(value: string | null, fallback: string): string {
  if (!value) return fallback;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export class GameRoom {
  state: DurableObjectState;
  env: Env;
  room: RoomState | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
    void this.state.blockConcurrencyWhile(() => this.load());
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private get emptyGraceMs(): number {
    const value = Number(this.env.EMPTY_GRACE_SECONDS ?? "");
    return Number.isFinite(value) && value > 0 ? value * 1000 : EMPTY_GRACE_MS;
  }

  private get emptyTtlMs(): number {
    const value = Number(this.env.EMPTY_TTL_SECONDS ?? "");
    return Number.isFinite(value) && value > 0 ? value * 1000 : EMPTY_TTL_MS;
  }

  private async persist(): Promise<void> {
    if (!this.room) return;
    this.room.updatedAt = Date.now();
    await this.state.storage.put("room", this.room);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const upgrade = request.headers.get("Upgrade");
    if (upgrade?.toLowerCase() === "websocket") return this.enqueue(() => this.handleSocket(request, url));
    if (url.pathname === "/init") {
      return this.enqueue(async () => {
        await this.load();
        const userId = request.headers.get("x-user-id") ?? "";
        const name = clean(safeDecode(request.headers.get("x-user-name"), "房主"), 12);
        const avatar = clean(safeDecode(request.headers.get("x-user-avatar"), "panda"), 12);
        const code = request.headers.get("x-room-code") ?? url.searchParams.get("room") ?? "ROOM";
        if (!this.room) {
          const players = Number(url.searchParams.get("players") ?? 3);
          const baseScore = Number(url.searchParams.get("base") ?? 10);
          const turnSeconds = Number(url.searchParams.get("turn") ?? 25);
          this.room = this.createRoom(code, {
            ...DEFAULT_SETTINGS,
            players: VARIANTS[players] ? players as 2 | 3 | 4 : 3,
            baseScore: [5, 10, 20, 50].includes(baseScore) ? baseScore : 10,
            turnSeconds: [15, 25, 40].includes(turnSeconds) ? turnSeconds : 25,
            botFill: url.searchParams.get("bot") !== "0",
            allowSpectator: url.searchParams.get("spectate") !== "0"
          });
          if (userId) {
            this.room.seats[0] = { ...newSeat(), userId, name, avatar, online: false, ready: false };
            this.room.hostSeat = 0;
          }
          this.pushLog("房间已创建，等待玩家加入");
          this.markPresence();
          await this.schedule();
          await this.persist();
          await this.syncLobby();
        }
        return Response.json({ ok: true, code: this.room.code });
      });
    }
    if (url.pathname === "/destroy" && request.method === "POST") {
      return this.enqueue(async () => {
        await this.load();
        const userId = request.headers.get("x-user-id");
        if (!this.room) {
          // A D1-only room would otherwise be rebuilt on its next connection.
          const code = request.headers.get("x-room-code");
          if (code && userId) {
            await this.env.DB.prepare("DELETE FROM rooms WHERE code = ? AND host_id = ?").bind(code, userId).run();
          }
          return Response.json({ ok: true });
        }
        if (!userId || this.room.seats[this.room.hostSeat]?.userId !== userId) {
          return Response.json({ ok: false, error: "只有房主可以解散房间" }, { status: 403 });
        }
        await this.destroyRoom();
        return Response.json({ ok: true });
      });
    }
    if (url.pathname === "/info") {
      await this.load();
      const room = this.room;
      if (!room) return Response.json({ exists: false });
      return Response.json({
        exists: true,
        code: room.code,
        phase: room.phase,
        turn: room.turn,
        round: room.round,
        emptySince: room.emptySince,
        now: Date.now(),
        seats: room.seats.map((seat, index) => ({ seat: index, userId: seat.userId, bot: seat.isBot, online: seat.online, ready: seat.ready, cards: seat.hand.length })),
        humans: this.humanSeats().length,
        onlineHumans: this.onlineHumans().length
      });
    }
    return new Response("not found", { status: 404 });
  }

  private async load(): Promise<void> {
    if (this.room) return;
    this.room = await this.state.storage.get<RoomState>("room") ?? null;
    if (!this.room) return;
    this.room.turnKey ??= "";
    this.room.bombCount ??= this.room.history.filter(({ combo }) => isBomb(combo)).length;
    for (const seat of this.room.seats) seat.autoByDisconnect ??= false;
  }

  private async handleSocket(request: Request, url: URL): Promise<Response> {
    await this.load();
    const userId = request.headers.get("x-user-id") ?? "";
    const name = clean(safeDecode(request.headers.get("x-user-name"), "玩家"), 12);
    const avatar = clean(safeDecode(request.headers.get("x-user-avatar"), "panda"), 12);
    if (!userId) return new Response("unauthorized", { status: 401 });
    if (!this.room) {
      const code = request.headers.get("x-room-code") ?? url.searchParams.get("room") ?? "";
      const row = await this.env.DB.prepare(
        "SELECT code, host_id, host_name, capacity, base_score FROM rooms WHERE code = ?"
      ).bind(code).first<{
        code: string;
        host_id: string | null;
        host_name: string;
        capacity: GameSettings["players"];
        base_score: number;
      }>();
      if (!row) return new Response("room not found", { status: 404 });
      this.room = this.createRoom(row.code, {
        ...DEFAULT_SETTINGS,
        players: VARIANTS[row.capacity] ? row.capacity : DEFAULT_SETTINGS.players,
        baseScore: row.base_score
      });
      if (row.host_id) {
        this.room.seats[0] = { ...newSeat(), userId: row.host_id, name: row.host_name };
      }
    }
    let seat = this.room.seats.findIndex((current) => current.userId === userId);
    let spectator = false;
    if (seat < 0) {
      if (this.room.phase === "waiting" || this.room.phase === "settled") {
        seat = this.room.seats.findIndex((current) => !current.userId && !current.isBot);
        if (seat < 0 && this.room.phase === "settled") seat = this.room.seats.findIndex((current) => current.isBot);
      }
      if (seat >= 0) {
        this.room.seats[seat] = { ...newSeat(), userId, name, avatar, online: true, lastSeen: Date.now(), ready: false };
      } else {
        if (!this.room.settings.allowSpectator) return new Response("room full", { status: 409 });
        spectator = true;
      }
    } else {
      const current = this.room.seats[seat];
      current.online = true;
      current.lastSeen = Date.now();
      current.name = name;
      current.avatar = avatar;
      if (current.autoByDisconnect) {
        current.auto = false;
        current.autoByDisconnect = false;
      }
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.state.acceptWebSocket(server);
    const attachment: SocketAttachment = { uid: userId, name, avatar, seat, spectator };
    server.serializeAttachment(attachment);
    const events: ServerEvent[] = [];
    if (!spectator && seat >= 0) events.push({ t: "system", text: `${name} 进入了房间` });
    this.markPresence();
    await this.schedule();
    await this.persist();
    await this.syncLobby();
    this.broadcast(events);
    if (this.room.phase === "waiting") await this.tryAutoStart();
    return new Response(null, { status: 101, webSocket: client });
  }

  private createRoom(code: string, settings: GameSettings): RoomState {
    const now = Date.now();
    return {
      code,
      hostSeat: 0,
      settings,
      phase: "waiting",
      seats: Array.from({ length: settings.players }, () => newSeat()),
      turn: 0,
      landlordSeat: null,
      bottom: [],
      bottomRevealed: false,
      multiplier: 1,
      bombCount: 0,
      lastPlay: null,
      passCount: 0,
      history: [],
      round: 0,
      log: [],
      result: null,
      deadline: 0,
      turnKey: "",
      bidCount: 0,
      highestBid: 0,
      highestBidSeat: null,
      emptySince: now,
      createdAt: now,
      updatedAt: now
    };
  }

  private pushLog(text: string): void {
    if (!this.room) return;
    this.room.log.push(text);
    if (this.room.log.length > 60) this.room.log.splice(0, this.room.log.length - 60);
  }

  private humanSeats(): RoomSeat[] {
    return this.room?.seats.filter((seat) => !!seat.userId && !seat.isBot) ?? [];
  }

  private onlineHumans(): RoomSeat[] {
    return this.humanSeats().filter((seat) => seat.online);
  }

  private markPresence(): void {
    if (!this.room) return;
    if (this.onlineHumans().length > 0) this.room.emptySince = 0;
    else if (!this.room.emptySince) this.room.emptySince = Date.now();
  }

  private async destroyRoom(): Promise<void> {
    const code = this.room?.code;
    if (code) await removeRoom(this.env, code);
    await this.state.storage.deleteAlarm();
    await this.state.storage.deleteAll();
    this.room = null;
    for (const socket of this.state.getWebSockets()) {
      try {
        socket.send(JSON.stringify({ t: "closed", reason: "房间已关闭" }));
        socket.close(4003, "room closed");
      } catch {
        // A disconnected socket is already gone.
      }
    }
  }

  private async maybeDestroyIdle(): Promise<boolean> {
    const room = this.room;
    if (!room) return true;
    const humans = this.humanSeats();
    const online = this.onlineHumans();
    if (online.length > 0) {
      if (room.emptySince) {
        room.emptySince = 0;
        await this.persist();
      }
      return false;
    }
    if (!room.emptySince) {
      room.emptySince = Date.now();
      await this.persist();
      return false;
    }
    const limit = humans.length === 0 ? this.emptyGraceMs : this.emptyTtlMs;
    if (Date.now() >= room.emptySince + limit) {
      await this.destroyRoom();
      return true;
    }
    return false;
  }

  private async syncLobby(): Promise<void> {
    if (!this.room) return;
    const occupied = this.room.seats.filter((seat) => seat.userId || seat.isBot).length;
    try {
      await this.env.DB.prepare(
        `INSERT INTO rooms (code, host_id, host_name, capacity, players, status, base_score, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET players=excluded.players, status=excluded.status,
           capacity=excluded.capacity, base_score=excluded.base_score, host_id=excluded.host_id,
           host_name=excluded.host_name, updated_at=excluded.updated_at`
      ).bind(
        this.room.code,
        this.room.seats[this.room.hostSeat]?.userId ?? null,
        this.room.seats[this.room.hostSeat]?.name ?? "",
        this.room.settings.players,
        occupied,
        this.room.phase === "waiting" || this.room.phase === "settled" ? "waiting" : "playing",
        this.room.settings.baseScore,
        this.room.createdAt,
        Date.now()
      ).run();
    } catch {
      // The game remains usable if lobby bookkeeping is temporarily unavailable.
    }
  }

  private buildPlayers(): GameView["players"] {
    if (!this.room) return [];
    return this.room.seats.map((seat, index) => ({
      seat: index,
      userId: seat.userId,
      name: seat.name || `座位 ${index + 1}`,
      avatar: seat.avatar || "🪑",
      isBot: seat.isBot,
      ready: seat.ready,
      online: seat.online || seat.isBot,
      handCount: seat.hand.length,
      role: seat.role,
      bid: seat.bid,
      score: seat.score,
      auto: seat.auto,
      passed: seat.passed,
      seatState: seat.userId || seat.isBot ? "occupied" : "empty"
    }));
  }

  private buildView(): GameView {
    const room = this.room!;
    return {
      roomCode: room.code,
      hostSeat: room.hostSeat,
      settings: room.settings,
      variant: VARIANTS[room.settings.players] ?? VARIANTS[3],
      players: this.buildPlayers(),
      phase: room.phase,
      turn: room.turn,
      landlordSeat: room.landlordSeat,
      bottom: room.bottomRevealed ? room.bottom : [],
      bottomRevealed: room.bottomRevealed,
      multiplier: room.multiplier,
      lastPlay: room.lastPlay,
      history: room.history.slice(-200),
      deadline: room.deadline,
      turnSeconds: room.settings.turnSeconds,
      round: room.round,
      log: room.log.slice(-30),
      result: room.result,
      serverTime: Date.now()
    };
  }

  private stateMessage(seat: number, events: ServerEvent[]): Extract<ServerMessage, { t: "state" }> {
    const hand = seat >= 0 && this.room ? this.room.seats[seat]?.hand ?? [] : [];
    return { t: "state", state: this.buildView(), hand: sortCards(hand), seat, events };
  }

  private broadcast(events: ServerEvent[] = []): void {
    for (const socket of this.state.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as SocketAttachment | null;
      if (!attachment) continue;
      try { socket.send(JSON.stringify(this.stateMessage(attachment.seat, events))); } catch { /* disconnected */ }
    }
  }

  private sendTo(userId: string, message: ServerMessage): void {
    for (const socket of this.state.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as SocketAttachment | null;
      if (attachment?.uid !== userId) continue;
      try { socket.send(JSON.stringify(message)); } catch { /* disconnected */ }
    }
  }

  private fail(socket: WebSocket, message: string): void {
    try { socket.send(JSON.stringify({ t: "error", message })); } catch { /* disconnected */ }
  }

  private fail2(seat: number, message: string): void {
    for (const socket of this.state.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as SocketAttachment | null;
      if (attachment?.seat === seat) this.fail(socket, message);
    }
  }

  async webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    await this.enqueue(async () => {
      await this.load();
      if (!this.room) return;
      const attachment = socket.deserializeAttachment() as SocketAttachment | null;
      if (!attachment) return;
      let message: ClientMessage;
      try {
        const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
        message = JSON.parse(text) as ClientMessage;
        if (!message || typeof message.t !== "string") return;
      } catch { return; }
      if (message.t === "ping") {
        try { socket.send(JSON.stringify({ t: "pong" })); } catch { /* disconnected */ }
        return;
      }
      if (attachment.spectator) {
        if (message.t === "chat") this.broadcast([{ t: "chat", seat: -1, name: attachment.name, text: clean(message.text, 40) }]);
        else this.fail(socket, "观战模式无法操作牌局");
        return;
      }
      const seat = attachment.seat;
      const seatData = this.room.seats[seat];
      if (!seatData || seatData.userId !== attachment.uid) return;
      seatData.online = true;
      seatData.lastSeen = Date.now();
      switch (message.t) {
        case "ready": await this.onReady(seat, !!message.ready); break;
        case "start": return this.onStart(seat);
        case "bid": return this.onBid(seat, message.score);
        case "play": return this.onPlay(seat, Array.isArray(message.cards) ? message.cards : []);
        case "pass": return this.onPass(seat);
        case "hint": {
          const previous = this.room.lastPlay && this.room.lastPlay.seat !== seat ? this.room.lastPlay : null;
          const cards = suggestPlay(seatData.hand, previous?.combo ?? null);
          this.sendTo(attachment.uid, { t: "hint", cards: cards?.map((card) => card.id) ?? null });
          return;
        }
        case "chat": {
          const text = clean(message.text, 40);
          if (text) this.broadcast([{ t: "chat", seat, name: seatData.name, text }]);
          return;
        }
        case "auto":
          seatData.auto = !!message.on;
          seatData.autoByDisconnect = false;
          if (seatData.auto && this.room.turn === seat) {
            this.maybeAutoAct(800);
            await this.schedule();
          }
          this.broadcast([{ t: "auto", seat, on: seatData.auto }]);
          break;
        case "settings": await this.onSettings(seat, message.patch ?? {}); break;
        case "addBot": await this.onAddBot(seat); break;
        case "kick": await this.onKick(seat, Number(message.seat)); await this.schedule(); break;
        case "leave": await this.onLeave(seat); await this.schedule(); break;
        default: return;
      }
      await this.persist();
    });
  }

  async webSocketClose(socket: WebSocket): Promise<void> {
    await this.enqueue(async () => {
      await this.load();
      if (!this.room) return;
      const attachment = socket.deserializeAttachment() as SocketAttachment | null;
      if (!attachment || attachment.spectator) return;
      const seat = this.room.seats[attachment.seat];
      if (!seat || seat.userId !== attachment.uid) return;
      // A replacement connection can arrive before the old one finishes closing.
      if (this.state.getWebSockets().some((other) => {
        if (other === socket || other.readyState !== WebSocket.OPEN) return false;
        const peer = other.deserializeAttachment() as SocketAttachment | null;
        return peer?.uid === attachment.uid && peer.seat === attachment.seat;
      })) return;
      seat.online = false;
      seat.lastSeen = Date.now();
      if (this.room.phase === "waiting") {
        seat.userId = null;
        seat.name = "";
        seat.avatar = "";
        seat.ready = false;
        seat.hand = [];
        if (this.room.hostSeat === attachment.seat) {
          const next = this.room.seats.findIndex((current) => !!current.userId);
          this.room.hostSeat = next >= 0 ? next : 0;
        }
      } else if (this.room.phase === "playing" || this.room.phase === "bidding") {
        seat.auto = true;
        seat.autoByDisconnect = true;
        if (this.room.turn === attachment.seat) this.maybeAutoAct();
        this.pushLog(`${seat.name} 掉线，进入托管`);
      }
      this.markPresence();
      await this.schedule();
      this.broadcast();
      await this.persist();
      await this.syncLobby();
    });
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    await this.webSocketClose(socket);
  }

  async alarm(): Promise<void> {
    await this.enqueue(async () => {
      await this.load();
      if (!this.room) return;
      const room = this.room;
      if (room.phase !== "bidding" && room.phase !== "playing") {
        if (await this.maybeDestroyIdle()) return;
        await this.schedule();
        return;
      }
      if (await this.maybeDestroyIdle()) return;
      if (Date.now() < room.deadline - 100) {
        await this.state.storage.setAlarm(room.deadline + 120);
        return;
      }
      const seat = room.seats[room.turn];
      if (!seat) return;
      if (room.phase === "bidding") {
        let bid = 0;
        if (seat.isBot) {
          const want = chooseBid(seat.hand, {
            mySeat: room.turn,
            landlordSeat: null,
            handCounts: room.seats.map((current) => current.hand.length),
            lastPlaySeat: null,
            variant: VARIANTS[room.settings.players]
          });
          if (want > room.highestBid) bid = want;
        } else {
          this.pushLog(`${seat.name} 超时未叫分`);
        }
        await this.applyBid(room.turn, bid);
      } else {
        const previous = room.lastPlay && room.lastPlay.seat !== room.turn ? room.lastPlay : null;
        const context = {
          mySeat: room.turn,
          landlordSeat: room.landlordSeat,
          handCounts: room.seats.map((current) => current.hand.length),
          lastPlaySeat: previous?.seat ?? null
        };
        const action = autoAction(seat.hand, previous, context);
        if (action.type === "play") await this.applyPlay(room.turn, action.cards);
        else await this.applyPass(room.turn);
      }
    });
  }

  // Persist the same deadline that accompanies the action and its turn event.
  private async publishTurn(events: ServerEvent[], syncLobby = false): Promise<void> {
    const room = this.room!;
    if (room.phase === "bidding" || room.phase === "playing") events.push({ t: "turn", seat: room.turn });
    if (syncLobby) await this.syncLobby();
    await this.schedule();
    await this.persist();
    this.broadcast(events);
  }

  private async schedule(): Promise<void> {
    const room = this.room;
    if (!room) return;
    if (room.phase === "bidding" || room.phase === "playing") {
      const key = `${room.phase}:${room.round}:${room.turn}`;
      if (room.turnKey !== key || !(room.deadline > 0)) {
        const seat = room.seats[room.turn];
        const quick = !seat || seat.isBot || seat.auto || !seat.online;
        room.turnKey = key;
        room.deadline = Date.now() + (quick ? 1100 : room.settings.turnSeconds * 1000);
      }
      await this.state.storage.setAlarm(room.deadline + 120);
      return;
    }
    room.turnKey = "";
    room.deadline = 0;
    const humans = this.humanSeats();
    if (humans.length === 0) {
      const since = room.emptySince || Date.now();
      room.emptySince = since;
      await this.state.storage.setAlarm(since + this.emptyGraceMs);
      return;
    }
    if (this.onlineHumans().length === 0) {
      const since = room.emptySince || Date.now();
      room.emptySince = since;
      await this.state.storage.setAlarm(since + this.emptyTtlMs);
      return;
    }
    room.emptySince = 0;
    await this.state.storage.deleteAlarm();
  }

  private maybeAutoAct(delay = 300): void {
    if (!this.room || (this.room.phase !== "playing" && this.room.phase !== "bidding")) return;
    const seat = this.room.seats[this.room.turn];
    if (!seat?.auto) return;
    this.room.deadline = Math.min(this.room.deadline || Infinity, Date.now() + delay);
  }

  private async onReady(seat: number, ready: boolean): Promise<void> {
    if (!this.room || (this.room.phase !== "waiting" && this.room.phase !== "settled")) return;
    this.room.seats[seat].ready = ready;
    this.broadcast([{ t: "ready", seat, ready }]);
    await this.tryAutoStart();
  }

  private async onStart(seat: number): Promise<void> {
    if (!this.room) return;
    if (seat !== this.room.hostSeat) return this.fail2(seat, "只有房主可以开始");
    if (this.room.phase !== "waiting" && this.room.phase !== "settled") return;
    await this.startRound(true);
  }

  private async tryAutoStart(): Promise<void> {
    if (!this.room || (this.room.phase !== "waiting" && this.room.phase !== "settled")) return;
    const humans = this.room.seats.filter((seat) => seat.userId && !seat.isBot);
    const readyAll = humans.length > 0 && humans.every((seat) => seat.ready);
    const filled = this.room.seats.every((seat) => seat.userId || seat.isBot);
    if (readyAll && (filled || this.room.settings.botFill)) await this.startRound(false);
  }

  private async startRound(force: boolean, events: ServerEvent[] = []): Promise<void> {
    const room = this.room!;
    if (room.phase === "playing" || room.phase === "bidding") return;
    if (room.settings.botFill) {
      let botIndex = 0;
      for (let index = 0; index < room.seats.length; index += 1) {
        const seat = room.seats[index];
        if (!seat.userId && !seat.isBot) {
          const used = new Set(room.seats.filter((current) => current.isBot).map((current) => current.name));
          let name = BOT_NAMES[botIndex % BOT_NAMES.length];
          while (used.has(name)) {
            botIndex += 1;
            name = BOT_NAMES[botIndex % BOT_NAMES.length];
          }
          room.seats[index] = { ...newSeat(), name, avatar: BOT_AVATARS[botIndex % BOT_AVATARS.length], isBot: true, ready: true, online: true };
          botIndex += 1;
        }
      }
    }
    if (!force) {
      const humans = room.seats.filter((seat) => seat.userId && !seat.isBot);
      if (!humans.length || !humans.every((seat) => seat.ready)) return;
    }
    if (!room.seats.every((seat) => seat.userId || seat.isBot)) {
      this.pushLog("人数不足，无法开局");
      this.fail2(room.hostSeat, "人数不足，无法开始");
      await this.persist();
      this.broadcast();
      return;
    }
    const variant = VARIANTS[room.settings.players] ?? VARIANTS[3];
    const deck = shuffle(createDeck(variant.decks));
    room.seats.forEach((seat, index) => {
      seat.hand = sortCards(deck.slice(index * variant.handSize, (index + 1) * variant.handSize));
      seat.role = null;
      seat.bid = null;
      seat.passed = false;
      seat.plays = 0;
      seat.ready = false;
      seat.autoByDisconnect = !seat.isBot && !seat.online;
      seat.auto = seat.isBot || seat.autoByDisconnect;
    });
    room.bottom = sortCards(deck.slice(variant.players * variant.handSize, variant.players * variant.handSize + variant.bottom));
    room.bottomRevealed = false;
    room.landlordSeat = null;
    room.lastPlay = null;
    room.passCount = 0;
    room.history = [];
    room.result = null;
    room.multiplier = 1;
    room.bombCount = 0;
    room.bidCount = 0;
    room.highestBid = 0;
    room.highestBidSeat = null;
    room.round += 1;
    room.phase = "bidding";
    room.turn = randomInt(room.seats.length);
    room.log = events.length ? room.log.slice(-2) : [];
    this.pushLog(`第 ${room.round} 局开始，${room.seats[room.turn].name} 先叫分`);
    await this.publishTurn([...events, { t: "deal" }], true);
  }

  private async onBid(seat: number, score: number): Promise<void> {
    if (!this.room || this.room.phase !== "bidding") return;
    if (this.room.turn !== seat) return this.fail2(seat, "还没轮到你叫分");
    if (![0, 1, 2, 3].includes(score)) return this.fail2(seat, "叫分只能是 0、1、2 或 3 分");
    if (score > 0 && score <= this.room.highestBid) {
      return this.fail2(seat, `叫分必须高于 ${this.room.highestBid} 分`);
    }
    await this.applyBid(seat, score);
  }

  private async applyBid(seat: number, score: number): Promise<void> {
    const room = this.room!;
    const current = room.seats[seat];
    current.bid = score;
    room.bidCount += 1;
    if (score > room.highestBid) {
      room.highestBid = score;
      room.highestBidSeat = seat;
    }
    this.pushLog(score === 0 ? `${current.name} 不叫` : `${current.name} 叫 ${score} 分`);
    const events: ServerEvent[] = [{ t: "bid", seat, score }];
    if (score === 3 || room.bidCount >= room.seats.length) {
      if (room.highestBidSeat === null) {
        this.pushLog("无人叫地主，重新发牌");
        room.phase = "waiting";
        await this.startRound(true, [...events, { t: "system", text: "无人叫地主，重新发牌" }]);
        return;
      }
      const landlord = room.highestBidSeat;
      room.landlordSeat = landlord;
      room.multiplier = Math.max(1, room.highestBid);
      room.seats.forEach((player, index) => {
        player.role = index === landlord ? "landlord" : "farmer";
        player.passed = false;
      });
      room.seats[landlord].hand = sortCards([...room.seats[landlord].hand, ...room.bottom]);
      room.bottomRevealed = true;
      room.phase = "playing";
      room.turn = landlord;
      room.lastPlay = null;
      room.passCount = 0;
      this.pushLog(`${room.seats[landlord].name} 成为地主（${room.highestBid} 分）`);
      await this.publishTurn([...events, { t: "system", text: `${room.seats[landlord].name} 成为地主` }]);
      return;
    }
    room.turn = (seat + 1) % room.seats.length;
    await this.publishTurn(events);
  }

  private async onPlay(seat: number, ids: string[]): Promise<void> {
    const room = this.room!;
    if (room.phase !== "playing") { this.fail2(seat, "当前不能出牌"); return; }
    if (room.turn !== seat) { this.fail2(seat, "还没轮到你出牌"); return; }
    const current = room.seats[seat];
    const taken = takeCards(current.hand, ids);
    if (!taken) { this.fail2(seat, "手牌中没有这些牌"); return; }
    const detected = detectCombo(taken.picked);
    if (!detected) { this.fail2(seat, "牌型不合法"); return; }
    const previous = room.lastPlay && room.lastPlay.seat !== seat ? room.lastPlay : null;
    if (previous && !canBeat(previous.combo, detected)) { this.fail2(seat, "管不上上家的牌"); return; }
    await this.applyPlay(seat, taken.picked);
  }

  private async applyPlay(seat: number, cards: Card[]): Promise<void> {
    const room = this.room!;
    const current = room.seats[seat];
    const taken = takeCards(current.hand, cards.map((card) => card.id));
    if (!taken) { this.pushLog(`${current.name} 出牌异常，自动跳过`); return this.applyPass(seat); }
    const detected = detectCombo(taken.picked);
    if (!detected) { this.pushLog(`${current.name} 牌型异常，自动跳过`); return this.applyPass(seat); }
    current.hand = taken.rest;
    current.plays += 1;
    current.passed = false;
    room.lastPlay = { seat, cards: taken.picked, combo: detected };
    room.passCount = 0;
    room.seats.forEach((player) => { player.passed = false; });
    room.history.push({ seat, cards: taken.picked, combo: detected, action: "play" });
    if (room.history.length > 200) room.history.splice(0, room.history.length - 200);
    const bomb = isBomb(detected);
    if (bomb) {
      room.bombCount += 1;
      room.multiplier *= 2;
      this.pushLog(`${current.name} 放了个${detected.type === "rocket" ? "王炸" : detected.type === "kingbomb" ? "天王炸" : "炸弹"}！倍数 ×2`);
    }
    this.pushLog(`${current.name} 出牌`);
    const play: ServerEvent = { t: "play", seat, cards: taken.picked, combo: detected, bomb };
    if (current.hand.length === 0) return this.settle(seat, play);
    room.turn = (seat + 1) % room.seats.length;
    await this.publishTurn([play]);
  }

  private async onPass(seat: number): Promise<void> {
    const room = this.room!;
    if (room.phase !== "playing" || room.turn !== seat) return;
    if (!room.lastPlay || room.lastPlay.seat === seat) { this.fail2(seat, "你是本轮首家，必须出牌"); return; }
    await this.applyPass(seat);
  }

  private async applyPass(seat: number): Promise<void> {
    const room = this.room!;
    room.seats[seat].passed = true;
    room.passCount += 1;
    this.pushLog(`${room.seats[seat].name} 不出`);
    const active = room.seats.filter((current) => current.hand.length > 0).length;
    const events: ServerEvent[] = [{ t: "pass", seat }];
    if (room.passCount >= Math.max(1, active - 1)) {
      const lead = room.lastPlay?.seat ?? (seat + 1) % room.seats.length;
      room.lastPlay = null;
      room.passCount = 0;
      room.seats.forEach((player) => { player.passed = false; });
      room.turn = lead;
      this.pushLog("新一轮，自由出牌");
    } else room.turn = (seat + 1) % room.seats.length;
    await this.publishTurn(events);
  }

  private async settle(winnerSeat: number, play: ServerEvent): Promise<void> {
    const room = this.room!;
    const landlordSeat = room.landlordSeat!;
    const landlordWon = winnerSeat === landlordSeat;
    const baseScore = room.settings.baseScore;
    const { spring, multiplier, deltas, bombCount } = computeSettlement({
      winnerSeat, landlordSeat, baseScore, plays: room.seats.map((seat) => seat.plays),
      multiplier: room.multiplier, bombCount: room.bombCount
    });
    room.multiplier = multiplier;
    room.seats.forEach((seat, index) => { seat.score += deltas[index]; });
    const handCards: Record<string, Card[]> = {};
    room.seats.forEach((seat, index) => { handCards[index] = sortCards(seat.hand); });
    const result: ResultView = {
      winnerSeat,
      winnerRole: landlordWon ? "landlord" : "farmer",
      landlordSeat,
      baseScore,
      multiplier: room.multiplier,
      spring,
      deltas,
      scores: room.seats.map((seat) => seat.score),
      bombCount,
      handCards
    };
    room.result = result;
    room.phase = "settled";
    room.deadline = 0;
    this.pushLog(landlordWon ? "地主获胜" : "农民获胜");
    try {
      const payload = { room: room.code, seats: room.seats.map((seat, index) => ({ seat: index, userId: seat.userId, name: seat.name, role: seat.role, delta: deltas[index] })) };
      await this.env.DB.prepare(
        `INSERT INTO matches (room_code, round, landlord_id, winner_role, base_score, multiplier, spring, payload, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(room.code, room.round, room.seats[landlordSeat].userId, result.winnerRole, baseScore, room.multiplier, spring ? 1 : 0, JSON.stringify(payload), Date.now()).run();
      const statements = room.seats.map((seat, index) => ({ seat, index })).filter(({ seat }) => !!seat.userId).map(({ seat, index }) => {
        const win = deltas[index] > 0;
        return this.env.DB.prepare("UPDATE users SET coins = MAX(0, coins + ?), wins = wins + ?, losses = losses + ? WHERE id = ?").bind(deltas[index], win ? 1 : 0, win ? 0 : 1, seat.userId);
      });
      if (statements.length) await this.env.DB.batch(statements);
    } catch {
      // Persistence of results is best effort, as in the legacy worker.
    }
    room.seats.forEach((seat) => {
      seat.ready = seat.isBot;
      seat.auto = false;
      seat.autoByDisconnect = false;
    });
    await this.publishTurn([play, { t: "settle", result }], true);
  }

  private async onSettings(seat: number, patch: Partial<GameSettings>): Promise<void> {
    const room = this.room!;
    if (seat !== room.hostSeat) { this.fail2(seat, "只有房主可以修改设置"); return; }
    if (room.phase === "playing" || room.phase === "bidding") { this.fail2(seat, "牌局进行中无法修改"); return; }
    const next = { ...room.settings };
    if (patch.players && VARIANTS[patch.players]) next.players = patch.players;
    if (patch.baseScore && [5, 10, 20, 50].includes(patch.baseScore)) next.baseScore = patch.baseScore;
    if (patch.turnSeconds && [15, 25, 40].includes(patch.turnSeconds)) next.turnSeconds = patch.turnSeconds;
    if (typeof patch.botFill === "boolean") next.botFill = patch.botFill;
    if (typeof patch.allowSpectator === "boolean") next.allowSpectator = patch.allowSpectator;
    if (next.players !== room.seats.length) {
      if (next.players < room.seats.length) {
        const removed = room.seats.slice(next.players);
        if (removed.some((current) => current.userId && !current.isBot)) { this.fail2(seat, "该座位有玩家，无法减少人数"); return; }
        room.seats = room.seats.slice(0, next.players);
      } else while (room.seats.length < next.players) room.seats.push(newSeat());
      if (room.hostSeat >= room.seats.length) room.hostSeat = 0;
    }
    room.settings = next;
    this.pushLog(`房主调整了房间设置（${next.players} 人 / 底分 ${next.baseScore}）`);
    this.broadcast([{ t: "system", text: "房间设置已更新" }]);
    await this.syncLobby();
  }

  private async onAddBot(seat: number): Promise<void> {
    const room = this.room!;
    if (seat !== room.hostSeat) return this.fail2(seat, "只有房主可以操作");
    if (room.phase === "playing" || room.phase === "bidding") return;
    const index = room.seats.findIndex((current) => !current.userId && !current.isBot);
    if (index < 0) return;
    const used = new Set(room.seats.filter((current) => current.isBot).map((current) => current.name));
    let botIndex = 0;
    let name = BOT_NAMES[botIndex];
    while (used.has(name)) { botIndex += 1; name = BOT_NAMES[botIndex % BOT_NAMES.length]; }
    room.seats[index] = { ...newSeat(), name, avatar: BOT_AVATARS[botIndex % BOT_AVATARS.length], isBot: true, ready: true, online: true };
    this.broadcast([{ t: "system", text: `${name} 加入房间` }]);
    await this.syncLobby();
    await this.tryAutoStart();
  }

  private async onKick(seat: number, target: number): Promise<void> {
    const room = this.room!;
    if (seat !== room.hostSeat) return this.fail2(seat, "只有房主可以操作");
    if (target === seat || room.phase === "playing" || room.phase === "bidding") return;
    const targetSeat = room.seats[target];
    if (!targetSeat) return;
    const userId = targetSeat.userId;
    room.seats[target] = newSeat();
    for (const socket of this.state.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as SocketAttachment | null;
      if (attachment && userId && attachment.uid === userId) {
        try { socket.send(JSON.stringify({ t: "closed", reason: "你已被房主移出房间" })); socket.close(4001, "kicked"); } catch { /* disconnected */ }
      }
    }
    this.broadcast([{ t: "system", text: "一名玩家被移出房间" }]);
    this.markPresence();
    await this.syncLobby();
  }

  private async onLeave(seat: number): Promise<void> {
    const room = this.room!;
    const current = room.seats[seat];
    if (!current) return;
    const userId = current.userId;
    if (room.phase === "playing" || room.phase === "bidding") {
      current.auto = true;
      current.autoByDisconnect = true;
      current.online = false;
      if (room.turn === seat) this.maybeAutoAct();
      this.pushLog(`${current.name} 离开，由系统托管`);
      this.markPresence();
      this.broadcast();
      return;
    }
    room.seats[seat] = newSeat();
    if (room.hostSeat === seat) {
      const next = room.seats.findIndex((candidate) => !!candidate.userId);
      room.hostSeat = next >= 0 ? next : 0;
    }
    for (const socket of this.state.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as SocketAttachment | null;
      if (attachment && userId && attachment.uid === userId) {
        try { socket.send(JSON.stringify({ t: "closed", reason: "已离开房间" })); socket.close(4002, "left"); } catch { /* disconnected */ }
      }
    }
    this.broadcast([{ t: "system", text: "一名玩家离开了房间" }]);
    this.markPresence();
    await this.syncLobby();
  }
}
