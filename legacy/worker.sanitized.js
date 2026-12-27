import { authUser, CORS_HEADERS as CORS } from "../worker/auth-http.ts";
var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker/db.ts
async function getUserByName(env, username) {
  return env.DB.prepare("SELECT * FROM users WHERE username = ?").bind(username.toLowerCase()).first();
}
__name(getUserByName, "getUserByName");
async function getUserById(env, id) {
  return env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
}
__name(getUserById, "getUserById");
async function createUser(env, u) {
  await env.DB.prepare(
    `INSERT INTO users (id, username, nickname, avatar, pass_hash, salt, coins, wins, losses, draws, created_at, last_login_at)
     VALUES (?, ?, ?, ?, ?, ?, 10000, 0, 0, 0, ?, ?)`
  ).bind(u.id, u.username.toLowerCase(), u.nickname, u.avatar, u.hash, u.salt, Date.now(), Date.now()).run();
}
__name(createUser, "createUser");
async function touchLogin(env, id) {
  await env.DB.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(Date.now(), id).run();
}
__name(touchLogin, "touchLogin");
async function removeRoom(env, code) {
  await env.DB.prepare("DELETE FROM rooms WHERE code = ?").bind(code).run();
}
__name(removeRoom, "removeRoom");
async function listRooms(env) {
  const now = Date.now();
  const cutoff = now - 6 * 60 * 60 * 1e3;
  try {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM rooms WHERE updated_at < ?").bind(cutoff),
      env.DB.prepare("DELETE FROM rooms WHERE players = 0 AND updated_at < ?").bind(now - 5 * 60 * 1e3)
    ]);
  } catch {
  }
  const { results } = await env.DB.prepare(
    "SELECT code, host_name, players, capacity, status, base_score, updated_at FROM rooms WHERE updated_at > ? ORDER BY updated_at DESC LIMIT 40"
  ).bind(cutoff).all();
  return (results ?? []).map((r) => ({
    code: r.code,
    hostName: r.host_name,
    players: r.players,
    capacity: r.capacity,
    status: r.status === "playing" ? "playing" : "waiting",
    baseScore: r.base_score,
    updatedAt: r.updated_at
  }));
}
__name(listRooms, "listRooms");
async function roomExists(env, code) {
  const row = await env.DB.prepare("SELECT code FROM rooms WHERE code = ?").bind(code).first();
  return !!row;
}
__name(roomExists, "roomExists");
async function recentMatches(env, userId) {
  const { results } = await env.DB.prepare(
    `SELECT m.round, m.winner_role, m.base_score, m.multiplier, m.created_at, m.payload
     FROM matches m WHERE m.payload LIKE ? ORDER BY m.created_at DESC LIMIT 20`
  ).bind(`%"${userId}"%`).all();
  return results ?? [];
}
__name(recentMatches, "recentMatches");

// worker/auth.ts
var enc = new TextEncoder();
function b64url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (const b of arr)
    bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
__name(b64url, "b64url");
function b64urlDecode(str) {
  const pad = str.length % 4 ? "=".repeat(4 - str.length % 4) : "";
  const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++)
    out[i] = bin.charCodeAt(i);
  return out;
}
__name(b64urlDecode, "b64urlDecode");
async function hashPassword(password, saltB64) {
  const salt = saltB64 ?? b64url(crypto.getRandomValues(new Uint8Array(16)));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: b64urlDecode(salt), iterations: 1e5, hash: "SHA-256" },
    key,
    256
  );
  return { hash: b64url(bits), salt };
}
__name(hashPassword, "hashPassword");
async function verifyPassword(password, hash, salt) {
  const { hash: computed } = await hashPassword(password, salt);
  if (computed.length !== hash.length)
    return false;
  let diff = 0;
  for (let i = 0; i < computed.length; i++)
    diff |= computed.charCodeAt(i) ^ hash.charCodeAt(i);
  return diff === 0;
}
__name(verifyPassword, "verifyPassword");
async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
__name(hmacKey, "hmacKey");
async function signToken(payload, secret) {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(body));
  return `${body}.${b64url(sig)}`;
}
__name(signToken, "signToken");
async function verifyToken(token, secret) {
  const [body, sig] = token.split(".");
  if (!body || !sig)
    return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), b64urlDecode(sig), enc.encode(body));
    if (!ok)
      return null;
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(body)));
    if (!payload.exp || payload.exp < Date.now())
      return null;
    return payload;
  } catch {
    return null;
  }
}
__name(verifyToken, "verifyToken");
function uid() {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 20);
}
__name(uid, "uid");

// shared/types.ts
var VARIANTS = {
  2: { players: 2, decks: 1, handSize: 17, bottom: 20 },
  3: { players: 3, decks: 1, handSize: 17, bottom: 3 },
  4: { players: 4, decks: 2, handSize: 25, bottom: 8 }
};
var DEFAULT_SETTINGS = {
  players: 3,
  baseScore: 10,
  turnSeconds: 25,
  botFill: true,
  allowSpectator: true
};

// shared/cards.ts
var RANK_SMALL_JOKER = 16;
var RANK_BIG_JOKER = 17;
var SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3, J: 4 };
function createDeck(decks = 1) {
  const out = [];
  for (let d = 0; d < decks; d++) {
    for (const suit of ["S", "H", "C", "D"]) {
      for (let rank = 3; rank <= 15; rank++) {
        out.push({ id: `${suit}${rank}-${d}`, rank, suit });
      }
    }
    out.push({ id: `J${RANK_SMALL_JOKER}-${d}`, rank: RANK_SMALL_JOKER, suit: "J" });
    out.push({ id: `J${RANK_BIG_JOKER}-${d}`, rank: RANK_BIG_JOKER, suit: "J" });
  }
  return out;
}
__name(createDeck, "createDeck");
function shuffle(arr, rand = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
__name(shuffle, "shuffle");
function sortCards(cards) {
  return cards.slice().sort((a, b) => {
    if (b.rank !== a.rank)
      return b.rank - a.rank;
    if (a.suit !== b.suit)
      return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    return a.id.localeCompare(b.id);
  });
}
__name(sortCards, "sortCards");
function groupByRank(cards) {
  const map = /* @__PURE__ */ new Map();
  for (const c of cards) {
    const list = map.get(c.rank);
    if (list)
      list.push(c);
    else
      map.set(c.rank, [c]);
  }
  return map;
}
__name(groupByRank, "groupByRank");
function takeCards(hand, ids) {
  const wanted = new Set(ids);
  if (wanted.size !== ids.length)
    return null;
  const picked = [];
  const rest = [];
  for (const c of hand) {
    if (wanted.has(c.id))
      picked.push(c);
    else
      rest.push(c);
  }
  if (picked.length !== ids.length)
    return null;
  return { rest, picked };
}
__name(takeCards, "takeCards");

// shared/rules.ts
var MAX_CHAIN_RANK = 14;
function isConsecutive(ranks) {
  for (let i = 1; i < ranks.length; i++) {
    if (ranks[i] !== ranks[i - 1] + 1)
      return false;
  }
  return true;
}
__name(isConsecutive, "isConsecutive");
function makePlane(counts, total, trioCount, wingPerTrio) {
  const ranks = [...counts.keys()].sort((a, b) => a - b);
  const trioCandidates = ranks.filter((r) => (counts.get(r) ?? 0) >= 3 && r <= MAX_CHAIN_RANK);
  if (trioCandidates.length < trioCount)
    return null;
  for (let i = 0; i + trioCount <= trioCandidates.length; i++) {
    const seq = trioCandidates.slice(i, i + trioCount);
    if (!isConsecutive(seq))
      continue;
    const wingCounts = /* @__PURE__ */ new Map();
    let wingTotal = 0;
    for (const r of ranks) {
      const used = seq.includes(r) ? 3 : 0;
      const left = (counts.get(r) ?? 0) - used;
      if (left > 0) {
        wingCounts.set(r, left);
        wingTotal += left;
      }
    }
    if (wingTotal !== trioCount * wingPerTrio)
      continue;
    if (wingPerTrio === 2) {
      let ok = true;
      for (const c of wingCounts.values()) {
        if (c % 2 !== 0) {
          ok = false;
          break;
        }
      }
      if (!ok)
        continue;
    }
    return {
      type: wingPerTrio === 0 ? "plane" : wingPerTrio === 1 ? "plane1" : "plane2",
      rank: seq[seq.length - 1],
      len: trioCount,
      size: total
    };
  }
  return null;
}
__name(makePlane, "makePlane");
function detectCombo(cards) {
  const n = cards.length;
  if (n === 0)
    return null;
  const groups = groupByRank(cards);
  const counts = /* @__PURE__ */ new Map();
  for (const [r, list] of groups)
    counts.set(r, list.length);
  const ranks = [...counts.keys()].sort((a, b) => a - b);
  const distinct = ranks.length;
  const maxRank = ranks[ranks.length - 1];
  const allCounts = /* @__PURE__ */ __name((v) => ranks.every((r) => counts.get(r) === v), "allCounts");
  if (n === 1)
    return { type: "single", rank: ranks[0], len: 1, size: 1 };
  if (ranks.every((r) => r >= RANK_SMALL_JOKER)) {
    if (n >= 2)
      return { type: "rocket", rank: RANK_BIG_JOKER, len: 1, size: n };
    return null;
  }
  if (distinct === 1) {
    const c = counts.get(ranks[0]);
    if (c === 2)
      return { type: "pair", rank: ranks[0], len: 1, size: 2 };
    if (c === 3)
      return { type: "trio", rank: ranks[0], len: 1, size: 3 };
    if (c >= 4)
      return { type: "bomb", rank: ranks[0], len: 1, size: c };
  }
  if (n === 4 && distinct === 2) {
    const trio = ranks.find((r) => counts.get(r) === 3);
    if (trio !== void 0)
      return { type: "trio1", rank: trio, len: 1, size: 4 };
  }
  if (n === 5 && distinct === 2) {
    const trio = ranks.find((r) => counts.get(r) === 3);
    if (trio !== void 0)
      return { type: "trio2", rank: trio, len: 1, size: 5 };
  }
  if (n >= 5 && distinct === n && maxRank <= MAX_CHAIN_RANK && isConsecutive(ranks)) {
    return { type: "straight", rank: maxRank, len: n, size: n };
  }
  if (n >= 6 && n % 2 === 0 && allCounts(2) && maxRank <= MAX_CHAIN_RANK && isConsecutive(ranks)) {
    return { type: "pairStraight", rank: maxRank, len: distinct, size: n };
  }
  if (n >= 6 && n % 3 === 0 && allCounts(3) && maxRank <= MAX_CHAIN_RANK && isConsecutive(ranks)) {
    return { type: "plane", rank: maxRank, len: distinct, size: n };
  }
  if (n === 6) {
    const quad = ranks.find((r) => counts.get(r) === 4);
    if (quad !== void 0)
      return { type: "four2", rank: quad, len: 1, size: 6 };
  }
  if (n === 8) {
    const quad = ranks.find((r) => counts.get(r) === 4);
    if (quad !== void 0) {
      const rest = ranks.filter((r) => r !== quad);
      if (rest.length === 2 && rest.every((r) => counts.get(r) === 2)) {
        return { type: "four2pair", rank: quad, len: 1, size: 8 };
      }
    }
  }
  if (n >= 8 && n % 4 === 0) {
    const p = makePlane(counts, n, n / 4, 1);
    if (p)
      return p;
  }
  if (n >= 10 && n % 5 === 0) {
    const p = makePlane(counts, n, n / 5, 2);
    if (p)
      return p;
  }
  return null;
}
__name(detectCombo, "detectCombo");
function canBeat(prev, next) {
  if (!prev)
    return true;
  if (next.type === "rocket")
    return prev.type !== "rocket";
  if (prev.type === "rocket")
    return false;
  if (next.type === "bomb" && prev.type !== "bomb")
    return true;
  if (prev.type === "bomb" && next.type !== "bomb")
    return false;
  if (next.type === "bomb" && prev.type === "bomb") {
    if (next.size !== prev.size)
      return next.size > prev.size;
    return next.rank > prev.rank;
  }
  if (next.type !== prev.type)
    return false;
  if (next.len !== prev.len)
    return false;
  return next.rank > prev.rank;
}
__name(canBeat, "canBeat");
function isBomb(combo) {
  return !!combo && (combo.type === "bomb" || combo.type === "rocket");
}
__name(isBomb, "isBomb");

// shared/hints.ts
function groupsOf(hand) {
  const map = /* @__PURE__ */ new Map();
  for (const c of sortCards(hand)) {
    const list = map.get(c.rank);
    if (list)
      list.push(c);
    else
      map.set(c.rank, [c]);
  }
  return [...map.entries()].map(([rank, cards]) => ({ rank, cards })).sort((a, b) => a.rank - b.rank);
}
__name(groupsOf, "groupsOf");
var CHAIN_MAX = 14;
function enumerateCombos(hand) {
  const res = [];
  const gs = groupsOf(hand);
  const byRank = new Map(gs.map((g) => [g.rank, g.cards]));
  for (const g of gs) {
    res.push([g.cards[0]]);
    if (g.cards.length >= 2)
      res.push(g.cards.slice(0, 2));
    if (g.cards.length >= 3)
      res.push(g.cards.slice(0, 3));
    if (g.cards.length >= 4)
      res.push(g.cards.slice(0, 4));
    if (g.cards.length >= 5)
      res.push(g.cards.slice(0, 5));
  }
  const small = byRank.get(16);
  const big = byRank.get(17);
  if (small && big)
    res.push([small[0], big[0]]);
  for (const g of gs) {
    if (g.cards.length < 3)
      continue;
    const trio = g.cards.slice(0, 3);
    for (const o of gs) {
      if (o.rank === g.rank)
        continue;
      res.push([...trio, o.cards[0]]);
      if (o.cards.length >= 2)
        res.push([...trio, ...o.cards.slice(0, 2)]);
    }
  }
  for (let len = 5; len <= 12; len++) {
    for (let start = 3; start + len - 1 <= CHAIN_MAX; start++) {
      const cards = [];
      for (let r = start; r < start + len; r++) {
        const list = byRank.get(r);
        if (!list)
          break;
        cards.push(list[0]);
      }
      if (cards.length === len)
        res.push(cards);
    }
  }
  for (let len = 3; len <= 10; len++) {
    for (let start = 3; start + len - 1 <= CHAIN_MAX; start++) {
      const cards = [];
      for (let r = start; r < start + len; r++) {
        const list = byRank.get(r);
        if (!list || list.length < 2)
          break;
        cards.push(list[0], list[1]);
      }
      if (cards.length === len * 2)
        res.push(cards);
    }
  }
  for (let len = 2; len <= 6; len++) {
    for (let start = 3; start + len - 1 <= CHAIN_MAX; start++) {
      const core = [];
      const usedRanks = /* @__PURE__ */ new Set();
      for (let r = start; r < start + len; r++) {
        const list = byRank.get(r);
        if (!list || list.length < 3)
          break;
        core.push(list[0], list[1], list[2]);
        usedRanks.add(r);
      }
      if (core.length !== len * 3)
        continue;
      res.push(core);
      const singles = gs.filter((g) => !usedRanks.has(g.rank)).flatMap((g) => g.cards.slice(0, 1)).sort((a, b) => a.rank - b.rank);
      if (singles.length >= len)
        res.push([...core, ...singles.slice(0, len)]);
      const pairs = gs.filter((g) => !usedRanks.has(g.rank) && g.cards.length >= 2).sort((a, b) => a.rank - b.rank);
      if (pairs.length >= len) {
        const wings = [];
        for (const p of pairs.slice(0, len))
          wings.push(p.cards[0], p.cards[1]);
        res.push([...core, ...wings]);
      }
    }
  }
  for (const g of gs) {
    if (g.cards.length < 4)
      continue;
    const quad = g.cards.slice(0, 4);
    const restSingles = gs.filter((o) => o.rank !== g.rank).flatMap((o) => o.cards.slice(0, 1)).sort((a, b) => a.rank - b.rank);
    if (restSingles.length >= 2)
      res.push([...quad, ...restSingles.slice(0, 2)]);
    const restPairs = gs.filter((o) => o.rank !== g.rank && o.cards.length >= 2);
    if (restPairs.length >= 2) {
      res.push([...quad, restPairs[0].cards[0], restPairs[0].cards[1], restPairs[1].cards[0], restPairs[1].cards[1]]);
    }
  }
  const seen = /* @__PURE__ */ new Set();
  const valid = [];
  for (const cards of res) {
    const key = cards.map((c) => c.id).sort().join(",");
    if (seen.has(key))
      continue;
    seen.add(key);
    if (detectCombo(cards))
      valid.push(cards);
  }
  return valid;
}
__name(enumerateCombos, "enumerateCombos");
function findBeats(hand, prev) {
  const combos = enumerateCombos(hand);
  const result = [];
  for (const cards of combos) {
    const combo = detectCombo(cards);
    if (!combo)
      continue;
    if (canBeat(prev, combo))
      result.push(cards);
  }
  result.sort((a, b) => {
    const ca = detectCombo(a);
    const cb = detectCombo(b);
    const bombA = ca.type === "bomb" || ca.type === "rocket" ? 1 : 0;
    const bombB = cb.type === "bomb" || cb.type === "rocket" ? 1 : 0;
    if (bombA !== bombB)
      return bombA - bombB;
    if (ca.size !== cb.size)
      return ca.size - cb.size;
    return ca.rank - cb.rank;
  });
  return result;
}
__name(findBeats, "findBeats");
function suggestPlay(hand, prev) {
  const beats = findBeats(hand, prev);
  return beats.length ? beats[0] : null;
}
__name(suggestPlay, "suggestPlay");

// shared/ai.ts
function isBombCombo(cards) {
  const c = detectCombo(cards);
  return !!c && (c.type === "bomb" || c.type === "rocket");
}
__name(isBombCombo, "isBombCombo");
function chooseLead(hand, ctx) {
  const combos = enumerateCombos(hand);
  const finish = combos.find((c) => c.length === hand.length);
  if (finish)
    return finish;
  const nonBomb = combos.filter((c) => !isBombCombo(c));
  const pool = nonBomb.length ? nonBomb : combos;
  const scored = pool.map((cards) => {
    const combo = detectCombo(cards);
    const sizeBonus = cards.length * 2;
    const rankPenalty = combo.rank * 0.9;
    return { cards, value: sizeBonus - rankPenalty };
  });
  scored.sort((a, b) => b.value - a.value);
  return scored[0].cards;
}
__name(chooseLead, "chooseLead");
function chooseFollow(hand, prev, ctx) {
  const beats = findBeats(hand, prev);
  if (!beats.length)
    return null;
  const opponentClose = ctx.landlordSeat !== null ? ctx.handCounts.some((n, i) => i !== ctx.mySeat && n > 0 && n <= 2) : false;
  const iAmLandlord = ctx.landlordSeat === ctx.mySeat;
  const prevIsTeammate = ctx.lastPlaySeat !== null && !iAmLandlord && ctx.lastPlaySeat !== ctx.landlordSeat && ctx.landlordSeat !== null;
  if (prevIsTeammate && ctx.lastPlaySeat !== null && ctx.handCounts[ctx.lastPlaySeat] <= 2) {
    return null;
  }
  if (prevIsTeammate && hand.length > 4 && prev.rank >= 13) {
    return null;
  }
  const safe = beats.filter((c) => !isBombCombo(c));
  if (safe.length) {
    const finish = beats.find((c) => c.length === hand.length);
    if (finish)
      return finish;
    return safe[0];
  }
  if (opponentClose) {
    const finish = beats.find((c) => c.length === hand.length);
    return finish ?? beats[0];
  }
  return null;
}
__name(chooseFollow, "chooseFollow");
function decidePlay(hand, prev, ctx) {
  const sorted = sortCards(hand);
  if (!prev)
    return chooseLead(sorted, ctx);
  return chooseFollow(sorted, prev.combo, { ...ctx, lastPlaySeat: prev.seat });
}
__name(decidePlay, "decidePlay");
function autoAction(hand, prev, ctx) {
  const cards = decidePlay(hand, prev, ctx);
  if (cards && cards.length)
    return { type: "play", cards };
  return { type: "pass" };
}
__name(autoAction, "autoAction");

// worker/room.ts
var BOT_NAMES = ["\u5C0F\u7F8E", "\u963F\u798F", "\u8001K", "\u8C46\u8C46", "\u963F\u5446", "\u82B1\u59D0", "\u5927\u9F99", "\u5C0F\u4E03"];
var BOT_AVATARS = ["tiger", "panda", "fox", "dog", "pig", "frog", "rabbit", "bear"];
var EMPTY_GRACE_MS = 5e3;
var EMPTY_TTL_MS = 12e4;
function newSeat() {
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
    passed: false,
    online: false,
    plays: 0,
    lastSeen: 0
  };
}
__name(newSeat, "newSeat");
function clean(text, max = 16) {
  return String(text ?? "").replace(/[\u0000-\u001f<>]/g, "").slice(0, max);
}
__name(clean, "clean");
function safeDecode(value, fallback) {
  if (!value)
    return fallback;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
__name(safeDecode, "safeDecode");
var GameRoom = class {
  state;
  env;
  room = null;
  queue = Promise.resolve();
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.state.blockConcurrencyWhile(async () => {
      this.room = await this.state.storage.get("room") ?? null;
    });
  }
  enqueue(fn) {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => void 0);
    return run;
  }
  /** 空房宽限期，可由 EMPTY_GRACE_SECONDS 覆盖（便于测试） */
  get emptyGraceMs() {
    const v = Number(this.env.EMPTY_GRACE_SECONDS ?? "");
    return Number.isFinite(v) && v > 0 ? v * 1e3 : EMPTY_GRACE_MS;
  }
  /** 全离线回收等待，可由 EMPTY_TTL_SECONDS 覆盖（便于测试） */
  get emptyTtlMs() {
    const v = Number(this.env.EMPTY_TTL_SECONDS ?? "");
    return Number.isFinite(v) && v > 0 ? v * 1e3 : EMPTY_TTL_MS;
  }
  async persist() {
    if (!this.room)
      return;
    this.room.updatedAt = Date.now();
    await this.state.storage.put("room", this.room);
  }
  // ---------------------------------------------------------------- HTTP
  async fetch(request) {
    const url = new URL(request.url);
    const upgrade = request.headers.get("Upgrade");
    if (upgrade && upgrade.toLowerCase() === "websocket") {
      return this.enqueue(() => this.handleSocket(request, url));
    }
    if (url.pathname === "/init") {
      return this.enqueue(async () => {
        await this.load();
        const uid2 = request.headers.get("x-user-id") ?? "";
        const name = clean(safeDecode(request.headers.get("x-user-name"), "\u623F\u4E3B"), 12);
        const avatar = clean(safeDecode(request.headers.get("x-user-avatar"), "panda"), 12);
        const code = request.headers.get("x-room-code") ?? url.searchParams.get("room") ?? "ROOM";
        if (!this.room) {
          const players = Number(url.searchParams.get("players") ?? 3);
          const base = Number(url.searchParams.get("base") ?? 10);
          const turn = Number(url.searchParams.get("turn") ?? 25);
          this.room = this.createRoom(code, {
            ...DEFAULT_SETTINGS,
            players: VARIANTS[players] ? players : 3,
            baseScore: [5, 10, 20, 50].includes(base) ? base : 10,
            turnSeconds: [15, 25, 40].includes(turn) ? turn : 25,
            botFill: url.searchParams.get("bot") !== "0"
          });
          if (uid2) {
            this.room.seats[0] = {
              ...newSeat(),
              userId: uid2,
              name,
              avatar,
              online: false,
              ready: false
            };
            this.room.hostSeat = 0;
          }
          this.pushLog("\u623F\u95F4\u5DF2\u521B\u5EFA\uFF0C\u7B49\u5F85\u73A9\u5BB6\u52A0\u5165");
          this.markPresence();
          await this.persist();
          await this.syncLobby();
          await this.schedule();
        }
        return Response.json({ ok: true, code: this.room.code });
      });
    }
    if (url.pathname === "/info") {
      await this.load();
      const r = this.room;
      if (!r)
        return Response.json({ exists: false });
      return Response.json({
        exists: true,
        code: r.code,
        phase: r.phase,
        turn: r.turn,
        round: r.round,
        emptySince: r.emptySince,
        now: Date.now(),
        seats: r.seats.map((s, i) => ({
          seat: i,
          userId: s.userId,
          bot: s.isBot,
          online: s.online,
          ready: s.ready,
          cards: s.hand.length
        })),
        humans: this.humanSeats().length,
        onlineHumans: this.onlineHumans().length
      });
    }
    return new Response("not found", { status: 404 });
  }
  async load() {
    if (!this.room)
      this.room = await this.state.storage.get("room") ?? null;
  }
  async handleSocket(request, url) {
    await this.load();
    const uid2 = request.headers.get("x-user-id") ?? "";
    const name = clean(safeDecode(request.headers.get("x-user-name"), "\u73A9\u5BB6"), 12);
    const avatar = clean(safeDecode(request.headers.get("x-user-avatar"), "panda"), 12);
    if (!uid2)
      return new Response("unauthorized", { status: 401 });
    if (!this.room) {
      const exists = await this.env.DB.prepare("SELECT code FROM rooms WHERE code = ?").bind(request.headers.get("x-room-code") ?? url.searchParams.get("room") ?? "").first();
      if (!exists)
        return new Response("room not found", { status: 404 });
      const players = Number(url.searchParams.get("players") ?? 3);
      const base = Number(url.searchParams.get("base") ?? 10);
      this.room = this.createRoom(url.searchParams.get("room") ?? "ROOM", {
        ...DEFAULT_SETTINGS,
        players: VARIANTS[players] ? players : 3,
        baseScore: [5, 10, 20, 50].includes(base) ? base : 10
      });
    }
    let seat = this.room.seats.findIndex((s) => s.userId === uid2);
    let spectator = false;
    if (seat < 0) {
      if (this.room.phase === "waiting" || this.room.phase === "settled") {
        seat = this.room.seats.findIndex((s) => !s.userId && !s.isBot);
        if (seat < 0 && this.room.phase === "settled") {
          seat = this.room.seats.findIndex((s) => s.isBot);
        }
      }
      if (seat >= 0) {
        this.room.seats[seat] = {
          ...newSeat(),
          userId: uid2,
          name,
          avatar,
          online: true,
          lastSeen: Date.now(),
          ready: false
        };
      } else {
        if (!this.room.settings.allowSpectator) {
          return new Response("room full", { status: 409 });
        }
        spectator = true;
      }
    } else {
      const s = this.room.seats[seat];
      s.online = true;
      s.lastSeen = Date.now();
      s.name = name;
      s.avatar = avatar;
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.state.acceptWebSocket(server);
    const att = { uid: uid2, name, avatar, seat, spectator };
    server.serializeAttachment(att);
    const events = [];
    if (!spectator && seat >= 0) {
      events.push({ t: "system", text: `${name} \u8FDB\u5165\u4E86\u623F\u95F4` });
    }
    this.markPresence();
    await this.persist();
    await this.syncLobby();
    this.broadcast(events);
    this.sendTo(uid2, this.stateMessage(seat, []));
    if (this.room.phase === "waiting")
      await this.tryAutoStart();
    await this.schedule();
    return new Response(null, { status: 101, webSocket: client });
  }
  // ---------------------------------------------------------------- 房间初始化
  createRoom(code, settings) {
    const seats = Array.from({ length: settings.players }, () => newSeat());
    return {
      code,
      hostSeat: 0,
      settings,
      phase: "waiting",
      seats,
      turn: 0,
      landlordSeat: null,
      bottom: [],
      bottomRevealed: false,
      multiplier: 1,
      lastPlay: null,
      passCount: 0,
      history: [],
      round: 0,
      log: [],
      result: null,
      deadline: 0,
      bidCount: 0,
      highestBid: 0,
      highestBidSeat: null,
      emptySince: Date.now(),
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
  }
  pushLog(text) {
    if (!this.room)
      return;
    this.room.log.push(text);
    if (this.room.log.length > 60)
      this.room.log.splice(0, this.room.log.length - 60);
  }
  /** 座位上的真人（不含机器人） */
  humanSeats() {
    if (!this.room)
      return [];
    return this.room.seats.filter((s) => !!s.userId && !s.isBot);
  }
  onlineHumans() {
    return this.humanSeats().filter((s) => s.online);
  }
  /** 每次有人进出后刷新「无人」计时 */
  markPresence() {
    if (!this.room)
      return;
    if (this.onlineHumans().length > 0)
      this.room.emptySince = 0;
    else if (!this.room.emptySince)
      this.room.emptySince = Date.now();
  }
  /** 销毁房间：先删 D1 列表（用户可见），再清 DO 存储，每一步独立兜错 */
  async destroyRoom() {
    const code = this.room?.code;
    this.room = null;
    if (code) {
      try {
        await this.env.DB.prepare("DELETE FROM rooms WHERE code = ?").bind(code).run();
      } catch {
      }
    }
    for (const ws of this.state.getWebSockets()) {
      try {
        ws.send(JSON.stringify({ t: "closed", reason: "\u623F\u95F4\u5DF2\u5173\u95ED" }));
        ws.close(4003, "room closed");
      } catch {
      }
    }
    try {
      await this.state.storage.deleteAlarm();
    } catch {
    }
    try {
      await this.state.storage.deleteAll();
    } catch {
    }
  }
  /**
   * 空闲回收：无人立即计时，全离线进入 TTL 计时。
   * @returns true 表示房间已被销毁
   */
  async maybeDestroyIdle() {
    const r = this.room;
    if (!r)
      return true;
    const humans = this.humanSeats();
    const online = this.onlineHumans();
    if (online.length > 0) {
      if (r.emptySince) {
        r.emptySince = 0;
        await this.persist();
      }
      return false;
    }
    if (!r.emptySince) {
      r.emptySince = Date.now();
      await this.persist();
      return false;
    }
    const limit = humans.length === 0 ? this.emptyGraceMs : this.emptyTtlMs;
    if (Date.now() >= r.emptySince + limit) {
      await this.destroyRoom();
      return true;
    }
    return false;
  }
  async syncLobby() {
    if (!this.room)
      return;
    const occupied = this.room.seats.filter((s) => s.userId || s.isBot).length;
    try {
      await this.env.DB.prepare(
        `INSERT INTO rooms (code, host_id, host_name, capacity, players, status, base_score, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET players=excluded.players, status=excluded.status,
           capacity=excluded.capacity, base_score=excluded.base_score, host_name=excluded.host_name, updated_at=excluded.updated_at`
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
    }
  }
  // ---------------------------------------------------------------- 状态视图
  buildPlayers() {
    const r = this.room;
    return r.seats.map((s, seat) => ({
      seat,
      userId: s.userId,
      name: s.name || `\u5EA7\u4F4D ${seat + 1}`,
      avatar: s.avatar || "\u{1FA91}",
      isBot: s.isBot,
      ready: s.ready,
      online: s.online || s.isBot,
      handCount: s.hand.length,
      role: s.role,
      bid: s.bid,
      score: s.score,
      auto: s.auto,
      passed: s.passed,
      seatState: s.userId || s.isBot ? "occupied" : "empty"
    }));
  }
  buildView() {
    const r = this.room;
    return {
      roomCode: r.code,
      hostSeat: r.hostSeat,
      settings: r.settings,
      variant: VARIANTS[r.settings.players] ?? VARIANTS[3],
      players: this.buildPlayers(),
      phase: r.phase,
      turn: r.turn,
      landlordSeat: r.landlordSeat,
      bottom: r.bottomRevealed ? r.bottom : [],
      bottomRevealed: r.bottomRevealed,
      multiplier: r.multiplier,
      lastPlay: r.lastPlay,
      history: r.history.slice(-30),
      deadline: r.deadline,
      turnSeconds: r.settings.turnSeconds,
      round: r.round,
      log: r.log.slice(-30),
      result: r.result,
      serverTime: Date.now()
    };
  }
  stateMessage(seat, events) {
    const hand = seat >= 0 && this.room ? this.room.seats[seat]?.hand ?? [] : [];
    return { t: "state", state: this.buildView(), hand: sortCards(hand), seat, events };
  }
  broadcast(events = []) {
    const sockets = this.state.getWebSockets();
    for (const ws of sockets) {
      const att = ws.deserializeAttachment();
      if (!att)
        continue;
      try {
        ws.send(JSON.stringify(this.stateMessage(att.seat, events)));
      } catch {
      }
    }
  }
  sendTo(uid2, msg) {
    for (const ws of this.state.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att?.uid === uid2) {
        try {
          ws.send(JSON.stringify(msg));
        } catch {
        }
      }
    }
  }
  fail(ws, message) {
    try {
      ws.send(JSON.stringify({ t: "error", message }));
    } catch {
    }
  }
  // ---------------------------------------------------------------- WebSocket 生命周期
  async webSocketMessage(ws, raw) {
    await this.enqueue(async () => {
      await this.load();
      if (!this.room)
        return;
      const att = ws.deserializeAttachment();
      if (!att)
        return;
      let msg;
      try {
        msg = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
      } catch {
        return;
      }
      if (msg.t === "ping") {
        try {
          ws.send(JSON.stringify({ t: "pong" }));
        } catch {
        }
        return;
      }
      if (att.spectator) {
        if (msg.t === "chat") {
          this.broadcast([{ t: "chat", seat: -1, name: att.name, text: clean(msg.text, 40) }]);
        } else {
          this.fail(ws, "\u89C2\u6218\u6A21\u5F0F\u65E0\u6CD5\u64CD\u4F5C\u724C\u5C40");
        }
        return;
      }
      const seat = att.seat;
      const seatData = this.room.seats[seat];
      if (!seatData)
        return;
      seatData.online = true;
      seatData.lastSeen = Date.now();
      switch (msg.t) {
        case "ready":
          await this.onReady(seat, !!msg.ready);
          break;
        case "start":
          await this.onStart(seat);
          break;
        case "bid":
          await this.onBid(seat, Number(msg.score));
          break;
        case "play":
          await this.onPlay(seat, Array.isArray(msg.cards) ? msg.cards : []);
          break;
        case "pass":
          await this.onPass(seat);
          break;
        case "hint": {
          const hand = seatData.hand;
          const prev = this.room.lastPlay && this.room.lastPlay.seat !== seat ? this.room.lastPlay : null;
          const cards = suggestPlay(hand, prev ? prev.combo : null);
          this.sendTo(att.uid, { t: "hint", cards: cards ? cards.map((c) => c.id) : null });
          break;
        }
        case "chat": {
          const text = clean(msg.text, 40);
          if (text)
            this.broadcast([{ t: "chat", seat, name: seatData.name, text }]);
          break;
        }
        case "auto":
          seatData.auto = !!msg.on;
          this.broadcast([{ t: "auto", seat, on: seatData.auto }]);
          if (seatData.auto)
            await this.maybeAutoAct();
          break;
        case "settings":
          await this.onSettings(seat, msg.patch ?? {});
          break;
        case "addBot":
          await this.onAddBot(seat);
          break;
        case "kick":
          await this.onKick(seat, Number(msg.seat));
          break;
        case "leave":
          await this.onLeave(seat);
          break;
        default:
          break;
      }
      await this.persist();
      await this.schedule();
    });
  }
  async webSocketClose(ws) {
    await this.enqueue(async () => {
      await this.load();
      if (!this.room)
        return;
      const att = ws.deserializeAttachment();
      if (!att || att.spectator)
        return;
      const seat = this.room.seats[att.seat];
      if (!seat)
        return;
      seat.online = false;
      seat.lastSeen = Date.now();
      if (this.room.phase === "waiting") {
        seat.userId = null;
        seat.name = "";
        seat.avatar = "";
        seat.ready = false;
        seat.hand = [];
        if (this.room.hostSeat === att.seat) {
          const next = this.room.seats.findIndex((s) => s.userId);
          this.room.hostSeat = next >= 0 ? next : 0;
        }
      } else {
        seat.auto = true;
        this.pushLog(`${seat.name} \u6389\u7EBF\uFF0C\u8FDB\u5165\u6258\u7BA1`);
      }
      this.markPresence();
      this.broadcast();
      await this.persist();
      await this.syncLobby();
      await this.schedule();
    });
  }
  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
  async alarm() {
    await this.enqueue(async () => {
      await this.load();
      if (!this.room)
        return;
      const r = this.room;
      if (r.phase !== "bidding" && r.phase !== "playing") {
        if (await this.maybeDestroyIdle())
          return;
        await this.schedule();
        return;
      }
      if (await this.maybeDestroyIdle())
        return;
      if (Date.now() < r.deadline - 100) {
        await this.schedule();
        return;
      }
      const seat = r.seats[r.turn];
      if (!seat)
        return;
      if (r.phase === "bidding") {
        this.pushLog(`${seat.name} \u8D85\u65F6\u672A\u53EB\u5206`);
        await this.applyBid(r.turn, 0);
      } else {
        const prev = r.lastPlay && r.lastPlay.seat !== r.turn ? r.lastPlay : null;
        const ctx = {
          mySeat: r.turn,
          landlordSeat: r.landlordSeat,
          handCounts: r.seats.map((s) => s.hand.length),
          lastPlaySeat: prev?.seat ?? null
        };
        const act = autoAction(seat.hand, prev ? { combo: prev.combo, seat: prev.seat } : null, ctx);
        if (act.type === "play")
          await this.applyPlay(r.turn, act.cards);
        else
          await this.applyPass(r.turn);
      }
      await this.persist();
      await this.schedule();
      this.broadcast();
    });
  }
  async schedule() {
    const r = this.room;
    if (!r)
      return;
    if (r.phase === "bidding" || r.phase === "playing") {
      const seat = r.seats[r.turn];
      const quick = !seat || seat.isBot || seat.auto || !seat.online;
      const delay = quick ? 1100 : r.settings.turnSeconds * 1e3;
      r.deadline = Date.now() + delay;
      await this.state.storage.setAlarm(Date.now() + delay + 120);
      return;
    }
    r.deadline = 0;
    const humans = this.humanSeats();
    if (humans.length === 0) {
      const since = r.emptySince || Date.now();
      r.emptySince = since;
      await this.state.storage.setAlarm(since + this.emptyGraceMs);
      return;
    }
    if (this.onlineHumans().length === 0) {
      const since = r.emptySince || Date.now();
      r.emptySince = since;
      await this.state.storage.setAlarm(since + this.emptyTtlMs);
      return;
    }
    r.emptySince = 0;
    await this.state.storage.deleteAlarm();
  }
  async maybeAutoAct() {
    const r = this.room;
    if (!r)
      return;
    if (r.phase !== "playing" && r.phase !== "bidding")
      return;
    const seat = r.seats[r.turn];
    if (!seat || !seat.auto)
      return;
    await this.state.storage.setAlarm(Date.now() + 300);
  }
  // ---------------------------------------------------------------- 开局
  async onReady(seat, ready) {
    const r = this.room;
    if (r.phase !== "waiting" && r.phase !== "settled")
      return;
    r.seats[seat].ready = ready;
    this.broadcast([{ t: "ready", seat, ready }]);
    await this.tryAutoStart();
  }
  async onStart(seat) {
    const r = this.room;
    if (seat !== r.hostSeat)
      throw new Error("\u53EA\u6709\u623F\u4E3B\u53EF\u4EE5\u5F00\u59CB");
    if (r.phase !== "waiting" && r.phase !== "settled")
      return;
    await this.startRound(true);
  }
  async tryAutoStart() {
    const r = this.room;
    if (r.phase !== "waiting" && r.phase !== "settled")
      return;
    const humans = r.seats.filter((s) => s.userId && !s.isBot);
    const readyAll = humans.length > 0 && humans.every((s) => s.ready);
    const filled = r.seats.every((s) => s.userId || s.isBot);
    if (readyAll && (filled || r.settings.botFill)) {
      await this.startRound(false);
    }
  }
  async startRound(force) {
    const r = this.room;
    if (r.phase === "playing" || r.phase === "bidding")
      return;
    if (r.settings.botFill) {
      let botIdx = 0;
      for (let i = 0; i < r.seats.length; i++) {
        const s = r.seats[i];
        if (!s.userId && !s.isBot) {
          const used = new Set(r.seats.filter((x) => x.isBot).map((x) => x.name));
          let nm = BOT_NAMES[botIdx % BOT_NAMES.length];
          while (used.has(nm)) {
            botIdx++;
            nm = BOT_NAMES[botIdx % BOT_NAMES.length];
          }
          r.seats[i] = {
            ...newSeat(),
            name: nm,
            avatar: BOT_AVATARS[botIdx % BOT_AVATARS.length],
            isBot: true,
            ready: true,
            online: true
          };
          botIdx++;
        }
      }
    }
    if (!force) {
      const humans = r.seats.filter((s) => s.userId && !s.isBot);
      if (!humans.length || !humans.every((s) => s.ready))
        return;
    }
    if (!r.seats.every((s) => s.userId || s.isBot)) {
      this.pushLog("\u4EBA\u6570\u4E0D\u8DB3\uFF0C\u65E0\u6CD5\u5F00\u5C40");
      this.broadcast();
      return;
    }
    const v = VARIANTS[r.settings.players] ?? VARIANTS[3];
    const deck = shuffle(createDeck(v.decks));
    r.seats.forEach((s, i) => {
      s.hand = sortCards(deck.slice(i * v.handSize, (i + 1) * v.handSize));
      s.role = null;
      s.bid = null;
      s.passed = false;
      s.plays = 0;
      s.ready = false;
      s.auto = s.isBot ? true : false;
    });
    r.bottom = sortCards(deck.slice(v.players * v.handSize, v.players * v.handSize + v.bottom));
    r.bottomRevealed = false;
    r.landlordSeat = null;
    r.lastPlay = null;
    r.passCount = 0;
    r.history = [];
    r.result = null;
    r.multiplier = 1;
    r.bidCount = 0;
    r.highestBid = 0;
    r.highestBidSeat = null;
    r.round += 1;
    r.phase = "bidding";
    r.turn = Math.floor(Math.random() * r.seats.length);
    r.log = [];
    this.pushLog(`\u7B2C ${r.round} \u5C40\u5F00\u59CB\uFF0C${r.seats[r.turn].name} \u5148\u53EB\u5206`);
    await this.persist();
    await this.syncLobby();
    this.broadcast([{ t: "deal" }]);
    await this.schedule();
  }
  // ---------------------------------------------------------------- 叫分
  async onBid(seat, score) {
    const r = this.room;
    if (r.phase !== "bidding")
      return;
    if (r.turn !== seat) {
      this.pushLog("\u8FD8\u6CA1\u8F6E\u5230\u4F60\u53EB\u5206");
      this.broadcast();
      return;
    }
    if (![0, 1, 2, 3].includes(score))
      return;
    if (score > 0 && score <= r.highestBid) {
      this.pushLog(`\u53EB\u5206\u5FC5\u987B\u9AD8\u4E8E ${r.highestBid} \u5206`);
      this.broadcast();
      return;
    }
    await this.applyBid(seat, score);
    await this.persist();
    await this.schedule();
    this.broadcast();
  }
  async applyBid(seat, score) {
    const r = this.room;
    const s = r.seats[seat];
    s.bid = score;
    r.bidCount += 1;
    if (score > r.highestBid) {
      r.highestBid = score;
      r.highestBidSeat = seat;
    }
    this.pushLog(score === 0 ? `${s.name} \u4E0D\u53EB` : `${s.name} \u53EB ${score} \u5206`);
    const events = [{ t: "bid", seat, score }];
    if (score === 3 || r.bidCount >= r.seats.length) {
      if (r.highestBidSeat === null) {
        this.pushLog("\u65E0\u4EBA\u53EB\u5730\u4E3B\uFF0C\u91CD\u65B0\u53D1\u724C");
        r.phase = "waiting";
        this.broadcast([...events, { t: "system", text: "\u65E0\u4EBA\u53EB\u5730\u4E3B\uFF0C\u91CD\u65B0\u53D1\u724C" }]);
        await this.startRound(true);
        return;
      }
      const landlord = r.highestBidSeat;
      r.landlordSeat = landlord;
      r.multiplier = Math.max(1, r.highestBid);
      r.seats.forEach((p, i) => {
        p.role = i === landlord ? "landlord" : "farmer";
        p.passed = false;
      });
      r.seats[landlord].hand = sortCards([...r.seats[landlord].hand, ...r.bottom]);
      r.bottomRevealed = true;
      r.phase = "playing";
      r.turn = landlord;
      r.lastPlay = null;
      r.passCount = 0;
      this.pushLog(`${r.seats[landlord].name} \u6210\u4E3A\u5730\u4E3B\uFF08${r.highestBid} \u5206\uFF09`);
      this.broadcast([...events, { t: "system", text: `${r.seats[landlord].name} \u6210\u4E3A\u5730\u4E3B` }]);
      await this.schedule();
      return;
    }
    r.turn = (seat + 1) % r.seats.length;
    this.broadcast(events);
    await this.schedule();
  }
  // ---------------------------------------------------------------- 出牌
  async onPlay(seat, ids) {
    const r = this.room;
    if (r.phase !== "playing") {
      this.fail2(seat, "\u5F53\u524D\u4E0D\u80FD\u51FA\u724C");
      return;
    }
    if (r.turn !== seat) {
      this.fail2(seat, "\u8FD8\u6CA1\u8F6E\u5230\u4F60\u51FA\u724C");
      return;
    }
    const s = r.seats[seat];
    const taken = takeCards(s.hand, ids);
    if (!taken) {
      this.fail2(seat, "\u624B\u724C\u4E2D\u6CA1\u6709\u8FD9\u4E9B\u724C");
      return;
    }
    const combo = detectCombo(taken.picked);
    if (!combo) {
      this.fail2(seat, "\u724C\u578B\u4E0D\u5408\u6CD5");
      return;
    }
    const prev = r.lastPlay && r.lastPlay.seat !== seat ? r.lastPlay : null;
    if (prev && !canBeat(prev.combo, combo)) {
      this.fail2(seat, "\u7BA1\u4E0D\u4E0A\u4E0A\u5BB6\u7684\u724C");
      return;
    }
    await this.applyPlay(seat, taken.picked);
    await this.persist();
    await this.schedule();
    this.broadcast();
  }
  fail2(seat, message) {
    for (const ws of this.state.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att && att.seat === seat) {
        this.fail(ws, message);
      }
    }
  }
  /** 异常兜底：跳过该玩家，保证回合继续推进 */
  async skipTurn(seat) {
    const r = this.room;
    const s = r.seats[seat];
    if (s)
      s.passed = true;
    r.passCount += 1;
    const active = r.seats.filter((x) => x.hand.length > 0).length;
    if (r.passCount >= Math.max(1, active - 1)) {
      const lead = r.lastPlay?.seat ?? (seat + 1) % r.seats.length;
      r.lastPlay = null;
      r.passCount = 0;
      r.seats.forEach((p) => p.passed = false);
      r.turn = lead;
    } else {
      r.turn = (seat + 1) % r.seats.length;
    }
    this.broadcast();
  }
  async applyPlay(seat, cards) {
    const r = this.room;
    const s = r.seats[seat];
    const taken = takeCards(s.hand, cards.map((c) => c.id));
    if (!taken) {
      this.pushLog(`${s.name} \u51FA\u724C\u5F02\u5E38\uFF0C\u81EA\u52A8\u8DF3\u8FC7`);
      await this.skipTurn(seat);
      return;
    }
    const combo = detectCombo(taken.picked);
    if (!combo) {
      this.pushLog(`${s.name} \u724C\u578B\u5F02\u5E38\uFF0C\u81EA\u52A8\u8DF3\u8FC7`);
      await this.skipTurn(seat);
      return;
    }
    s.hand = taken.rest;
    s.plays += 1;
    s.passed = false;
    r.lastPlay = { seat, cards: taken.picked, combo };
    r.passCount = 0;
    r.seats.forEach((p) => p.passed = false);
    r.history.push({ seat, cards: taken.picked, combo, action: "play" });
    if (r.history.length > 60)
      r.history.splice(0, r.history.length - 60);
    let bomb = false;
    if (isBomb(combo)) {
      r.multiplier *= 2;
      bomb = true;
      this.pushLog(`${s.name} \u653E\u4E86\u4E2A${combo.type === "rocket" ? "\u738B\u70B8" : "\u70B8\u5F39"}\uFF01\u500D\u6570 \xD72`);
    }
    this.pushLog(`${s.name} \u51FA\u724C`);
    if (s.hand.length === 0) {
      this.broadcast([{ t: "play", seat, cards: taken.picked, combo, bomb }]);
      await this.settle(seat);
      return;
    }
    r.turn = (seat + 1) % r.seats.length;
    this.broadcast([{ t: "play", seat, cards: taken.picked, combo, bomb }]);
    await this.schedule();
  }
  async onPass(seat) {
    const r = this.room;
    if (r.phase !== "playing" || r.turn !== seat)
      return;
    if (!r.lastPlay || r.lastPlay.seat === seat) {
      this.fail2(seat, "\u4F60\u662F\u672C\u8F6E\u9996\u5BB6\uFF0C\u5FC5\u987B\u51FA\u724C");
      return;
    }
    await this.applyPass(seat);
    await this.persist();
    await this.schedule();
    this.broadcast();
  }
  async applyPass(seat) {
    const r = this.room;
    const s = r.seats[seat];
    s.passed = true;
    r.passCount += 1;
    this.pushLog(`${s.name} \u4E0D\u51FA`);
    const active = r.seats.filter((x) => x.hand.length > 0).length;
    const events = [{ t: "pass", seat }];
    if (r.passCount >= active - 1) {
      const lead = r.lastPlay?.seat ?? (seat + 1) % r.seats.length;
      r.lastPlay = null;
      r.passCount = 0;
      r.seats.forEach((p) => p.passed = false);
      r.turn = lead;
      this.pushLog("\u65B0\u4E00\u8F6E\uFF0C\u81EA\u7531\u51FA\u724C");
    } else {
      r.turn = (seat + 1) % r.seats.length;
    }
    this.broadcast(events);
    await this.schedule();
  }
  // ---------------------------------------------------------------- 结算
  async settle(winnerSeat) {
    const r = this.room;
    const landlordSeat = r.landlordSeat;
    const landlordWon = winnerSeat === landlordSeat;
    const farmers = r.seats.filter((_, i) => i !== landlordSeat);
    const spring = landlordWon ? farmers.every((f) => f.plays === 0) : r.seats[landlordSeat].plays <= 1;
    if (spring)
      r.multiplier *= 2;
    const base = r.settings.baseScore;
    const unit = base * r.multiplier;
    const deltas = r.seats.map((s, i) => {
      if (i === landlordSeat)
        return (landlordWon ? 1 : -1) * unit * (r.seats.length - 1);
      return (landlordWon ? -1 : 1) * unit;
    });
    r.seats.forEach((s, i) => s.score += deltas[i]);
    const handCards = {};
    r.seats.forEach((s, i) => handCards[i] = sortCards(s.hand));
    const result = {
      winnerSeat,
      winnerRole: landlordWon ? "landlord" : "farmer",
      landlordSeat,
      baseScore: base,
      multiplier: r.multiplier,
      spring,
      deltas,
      scores: r.seats.map((s) => s.score),
      bombCount: 0,
      handCards
    };
    r.result = result;
    r.phase = "settled";
    r.deadline = 0;
    this.pushLog(landlordWon ? "\u5730\u4E3B\u83B7\u80DC" : "\u519C\u6C11\u83B7\u80DC");
    this.broadcast([{ t: "settle", result }]);
    await this.state.storage.deleteAlarm();
    try {
      const payload = {
        room: r.code,
        seats: r.seats.map((s, i) => ({
          seat: i,
          userId: s.userId,
          name: s.name,
          role: s.role,
          delta: deltas[i]
        }))
      };
      await this.env.DB.prepare(
        `INSERT INTO matches (room_code, round, landlord_id, winner_role, base_score, multiplier, spring, payload, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        r.code,
        r.round,
        r.seats[landlordSeat].userId,
        result.winnerRole,
        base,
        r.multiplier,
        spring ? 1 : 0,
        JSON.stringify(payload),
        Date.now()
      ).run();
      const stmts = r.seats.map((s, i) => ({ s, i })).filter(({ s }) => !!s.userId).map(({ s, i }) => {
        const win = deltas[i] > 0;
        return this.env.DB.prepare(
          `UPDATE users SET coins = MAX(0, coins + ?), wins = wins + ?, losses = losses + ? WHERE id = ?`
        ).bind(deltas[i], win ? 1 : 0, win ? 0 : 1, s.userId);
      });
      if (stmts.length)
        await this.env.DB.batch(stmts);
    } catch {
    }
    r.seats.forEach((s) => {
      s.ready = s.isBot;
      s.auto = false;
    });
    await this.persist();
    await this.syncLobby();
  }
  // ---------------------------------------------------------------- 房间管理
  async onSettings(seat, patch) {
    const r = this.room;
    if (seat !== r.hostSeat) {
      this.fail2(seat, "\u53EA\u6709\u623F\u4E3B\u53EF\u4EE5\u4FEE\u6539\u8BBE\u7F6E");
      return;
    }
    if (r.phase === "playing" || r.phase === "bidding") {
      this.fail2(seat, "\u724C\u5C40\u8FDB\u884C\u4E2D\u65E0\u6CD5\u4FEE\u6539");
      return;
    }
    const next = { ...r.settings };
    if (patch.players && VARIANTS[patch.players])
      next.players = patch.players;
    if (patch.baseScore && [5, 10, 20, 50].includes(patch.baseScore))
      next.baseScore = patch.baseScore;
    if (patch.turnSeconds && [15, 25, 40].includes(patch.turnSeconds))
      next.turnSeconds = patch.turnSeconds;
    if (typeof patch.botFill === "boolean")
      next.botFill = patch.botFill;
    if (typeof patch.allowSpectator === "boolean")
      next.allowSpectator = patch.allowSpectator;
    if (next.players !== r.seats.length) {
      if (next.players < r.seats.length) {
        const removed = r.seats.slice(next.players);
        if (removed.some((s) => s.userId && !s.isBot)) {
          this.fail2(seat, "\u8BE5\u5EA7\u4F4D\u6709\u73A9\u5BB6\uFF0C\u65E0\u6CD5\u51CF\u5C11\u4EBA\u6570");
          return;
        }
        r.seats = r.seats.slice(0, next.players);
      } else {
        while (r.seats.length < next.players)
          r.seats.push(newSeat());
      }
      if (r.hostSeat >= r.seats.length)
        r.hostSeat = 0;
    }
    r.settings = next;
    this.pushLog(`\u623F\u4E3B\u8C03\u6574\u4E86\u623F\u95F4\u8BBE\u7F6E\uFF08${next.players} \u4EBA / \u5E95\u5206 ${next.baseScore}\uFF09`);
    this.broadcast([{ t: "system", text: "\u623F\u95F4\u8BBE\u7F6E\u5DF2\u66F4\u65B0" }]);
    await this.syncLobby();
  }
  async onAddBot(seat) {
    const r = this.room;
    if (seat !== r.hostSeat)
      return;
    if (r.phase === "playing" || r.phase === "bidding")
      return;
    const idx = r.seats.findIndex((s) => !s.userId && !s.isBot);
    if (idx < 0)
      return;
    const used = new Set(r.seats.filter((x) => x.isBot).map((x) => x.name));
    let k = 0;
    let nm = BOT_NAMES[k];
    while (used.has(nm))
      nm = BOT_NAMES[++k % BOT_NAMES.length];
    r.seats[idx] = { ...newSeat(), name: nm, avatar: BOT_AVATARS[k % BOT_AVATARS.length], isBot: true, ready: true, online: true };
    this.broadcast([{ t: "system", text: `${nm} \u52A0\u5165\u623F\u95F4` }]);
    await this.syncLobby();
    await this.tryAutoStart();
  }
  async onKick(seat, target) {
    const r = this.room;
    if (seat !== r.hostSeat || target === seat)
      return;
    if (r.phase === "playing" || r.phase === "bidding")
      return;
    const t = r.seats[target];
    if (!t)
      return;
    const uid2 = t.userId;
    r.seats[target] = newSeat();
    for (const ws of this.state.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att && uid2 && att.uid === uid2) {
        try {
          ws.send(JSON.stringify({ t: "closed", reason: "\u4F60\u5DF2\u88AB\u623F\u4E3B\u79FB\u51FA\u623F\u95F4" }));
          ws.close(4001, "kicked");
        } catch {
        }
      }
    }
    this.broadcast([{ t: "system", text: "\u4E00\u540D\u73A9\u5BB6\u88AB\u79FB\u51FA\u623F\u95F4" }]);
    this.markPresence();
    await this.syncLobby();
  }
  async onLeave(seat) {
    const r = this.room;
    const s = r.seats[seat];
    if (!s)
      return;
    const uid2 = s.userId;
    if (r.phase === "playing" || r.phase === "bidding") {
      s.auto = true;
      s.online = false;
      this.pushLog(`${s.name} \u79BB\u5F00\uFF0C\u7531\u7CFB\u7EDF\u6258\u7BA1`);
      this.markPresence();
      this.broadcast();
      return;
    }
    r.seats[seat] = newSeat();
    if (r.hostSeat === seat) {
      const next = r.seats.findIndex((x) => x.userId);
      r.hostSeat = next >= 0 ? next : 0;
    }
    for (const ws of this.state.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att && uid2 && att.uid === uid2) {
        try {
          ws.send(JSON.stringify({ t: "closed", reason: "\u5DF2\u79BB\u5F00\u623F\u95F4" }));
          ws.close(4002, "left");
        } catch {
        }
      }
    }
    this.broadcast([{ t: "system", text: "\u4E00\u540D\u73A9\u5BB6\u79BB\u5F00\u4E86\u623F\u95F4" }]);
    this.markPresence();
    await this.syncLobby();
  }
};
__name(GameRoom, "GameRoom");

// worker/index.ts
var TOKEN_TTL = 30 * 24 * 3600 * 1e3;
/* CORS headers imported from restricted auth-http module */
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS }
  });
}
__name(json, "json");
function err(message, status = 400) {
  return json({ ok: false, error: message }, status);
}
__name(err, "err");
function profile(row) {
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
__name(profile, "profile");
var AVATARS = ["tiger", "panda", "fox", "dog", "pig", "frog", "rabbit", "bear"];
var CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function roomCode() {
  let s = "";
  const buf = crypto.getRandomValues(new Uint8Array(5));
  for (const b of buf)
    s += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return s;
}
__name(roomCode, "roomCode");
async function readJson(req) {
  try {
    return await req.json();
  } catch {
    return null;
  }
}
__name(readJson, "readJson");
/* authUser imported from restricted auth-http module */
var worker_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS" && url.pathname.startsWith("/api/")) {
      return new Response(null, { status: 204, headers: CORS });
    }
    if (url.pathname === "/ws") {
      const token = url.searchParams.get("token") ?? "";
      const payload = await verifyToken(token, env.JWT_SECRET);
      if (!payload)
        return new Response("unauthorized", { status: 401 });
      const code = (url.searchParams.get("room") ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!code)
        return new Response("room required", { status: 400 });
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      const headers = new Headers(request.headers);
      headers.set("x-user-id", payload.uid);
      headers.set("x-user-name", encodeURIComponent(payload.name));
      headers.set("x-user-avatar", encodeURIComponent(url.searchParams.get("avatar") ?? "panda"));
      headers.set("x-room-code", code);
      return stub.fetch(new Request(`https://room/ws?${url.searchParams.toString()}`, { headers }));
    }
    if (url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env, url, ctx);
      } catch (e) {
        const message = e instanceof Error ? e.message : "\u670D\u52A1\u5668\u9519\u8BEF";
        return err(message, 500);
      }
    }
    return env.ASSETS.fetch(request);
  }
};
async function handleApi(req, env, url, _ctx) {
  const path = url.pathname;
  if (path === "/api/health") {
    return json({ ok: true, time: Date.now() });
  }
  if (path === "/api/auth/register" && req.method === "POST") {
    const body = await readJson(req);
    const username = (body?.username ?? "").trim().toLowerCase();
    const password = body?.password ?? "";
    if (!/^[a-z0-9_]{3,16}$/.test(username))
      return err("\u7528\u6237\u540D\u9700\u4E3A 3-16 \u4F4D\u5B57\u6BCD\u3001\u6570\u5B57\u6216\u4E0B\u5212\u7EBF");
    if (password.length < 6)
      return err("\u5BC6\u7801\u81F3\u5C11 6 \u4F4D");
    if (await getUserByName(env, username))
      return err("\u8BE5\u7528\u6237\u540D\u5DF2\u88AB\u6CE8\u518C", 409);
    const { hash, salt } = await hashPassword(password);
    const id = uid();
    const nickname = (body?.nickname ?? username).trim().slice(0, 12) || username;
    const avatar = AVATARS.includes(body?.avatar ?? "") ? body.avatar : AVATARS[Math.floor(Math.random() * AVATARS.length)];
    await createUser(env, { id, username, nickname, avatar, hash, salt });
    const row = await getUserById(env, id);
    const token = await signToken({ uid: id, name: nickname, exp: Date.now() + TOKEN_TTL }, env.JWT_SECRET);
    return json({ ok: true, token, user: profile(row) });
  }
  if (path === "/api/auth/login" && req.method === "POST") {
    const body = await readJson(req);
    const username = (body?.username ?? "").trim().toLowerCase();
    const password = body?.password ?? "";
    const row = await getUserByName(env, username);
    if (!row)
      return err("\u7528\u6237\u540D\u6216\u5BC6\u7801\u9519\u8BEF", 401);
    const ok = await verifyPassword(password, row.pass_hash, row.salt);
    if (!ok)
      return err("\u7528\u6237\u540D\u6216\u5BC6\u7801\u9519\u8BEF", 401);
    await touchLogin(env, row.id);
    const token = await signToken({ uid: row.id, name: row.nickname, exp: Date.now() + TOKEN_TTL }, env.JWT_SECRET);
    return json({ ok: true, token, user: profile(row) });
  }
  if (path === "/api/auth/guest" && req.method === "POST") {
    const body = await readJson(req);
    const nickname = (body?.nickname ?? "").trim().slice(0, 12) || `\u6E38\u5BA2${Math.floor(Math.random() * 9e3 + 1e3)}`;
    const id = `guest_${uid()}`;
    const avatar = AVATARS.includes(body?.avatar ?? "") ? body.avatar : AVATARS[Math.floor(Math.random() * AVATARS.length)];
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO users (id, username, nickname, avatar, pass_hash, salt, coins, wins, losses, draws, created_at, last_login_at)
       VALUES (?, ?, ?, ?, '', '', 5000, 0, 0, 0, ?, ?)`
    ).bind(id, `guest_${id.slice(6, 16)}`, nickname, avatar, now, now).run();
    const token = await signToken({ uid: id, name: nickname, exp: Date.now() + 7 * 24 * 3600 * 1e3 }, env.JWT_SECRET);
    return json({
      ok: true,
      token,
      user: { id, username: "", nickname, avatar, coins: 5e3, wins: 0, losses: 0, draws: 0, createdAt: now }
    });
  }
  if (path === "/api/me" && req.method === "GET") {
    const row = await authUser(req, env);
    if (!row)
      return err("\u672A\u767B\u5F55", 401);
    return json({ ok: true, user: profile(row) });
  }
  if (path === "/api/history" && req.method === "GET") {
    const row = await authUser(req, env);
    if (!row)
      return err("\u672A\u767B\u5F55", 401);
    return json({ ok: true, matches: await recentMatches(env, row.id) });
  }
  if (path === "/api/rooms" && req.method === "GET") {
    return json({ ok: true, rooms: await listRooms(env) });
  }
  if (path === "/api/rooms" && req.method === "POST") {
    const row = await authUser(req, env);
    if (!row)
      return err("\u672A\u767B\u5F55", 401);
    const body = await readJson(req);
    const players = VARIANTS[Number(body?.players ?? 3)] ? Number(body?.players ?? 3) : 3;
    const baseScore = [5, 10, 20, 50].includes(Number(body?.baseScore)) ? Number(body?.baseScore) : 10;
    const turnSeconds = [15, 25, 40].includes(Number(body?.turnSeconds)) ? Number(body?.turnSeconds) : 25;
    let code = roomCode();
    for (let i = 0; i < 6 && await roomExists(env, code); i++)
      code = roomCode();
    await env.DB.prepare(
      `INSERT INTO rooms (code, host_id, host_name, capacity, players, status, base_score, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, 'waiting', ?, ?, ?)`
    ).bind(code, row.id, row.nickname, players, baseScore, Date.now(), Date.now()).run();
    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    const settings = { ...DEFAULT_SETTINGS, players, baseScore, turnSeconds, botFill: body?.botFill !== false, allowSpectator: body?.allowSpectator !== false };
    await stub.fetch(
      new Request(`https://room/init?players=${players}&base=${baseScore}&turn=${turnSeconds}&bot=${settings.botFill ? 1 : 0}`, {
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
    const res = await stub.fetch(new Request("https://room/info"));
    return json({ ok: true, state: await res.json() });
  }
  const roomMatch = path.match(/^\/api\/rooms\/([A-Z0-9]{4,8})$/);
  if (roomMatch && req.method === "GET") {
    const code = roomMatch[1];
    const r = await env.DB.prepare("SELECT code, host_name, players, capacity, status, base_score FROM rooms WHERE code = ?").bind(code).first();
    if (!r)
      return err("\u623F\u95F4\u4E0D\u5B58\u5728\u6216\u5DF2\u5173\u95ED", 404);
    return json({
      ok: true,
      room: { code: r.code, hostName: r.host_name, players: r.players, capacity: r.capacity, status: r.status, baseScore: r.base_score }
    });
  }
  if (roomMatch && req.method === "DELETE") {
    const row = await authUser(req, env);
    if (!row)
      return err("\u672A\u767B\u5F55", 401);
    await removeRoom(env, roomMatch[1]);
    return json({ ok: true });
  }
  return err("\u63A5\u53E3\u4E0D\u5B58\u5728", 404);
}
__name(handleApi, "handleApi");
export {
  GameRoom,
  worker_default as default
};
//# sourceMappingURL=index.js.map
