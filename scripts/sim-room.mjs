// Node 22. Use an existing local Worker via BASE_URL, or start an isolated process.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { apiFetch, buildWsUrl, clearSession, setSession } from "../web/src/lib/auth-fetch.ts";

const base = new URL(process.env.BASE_URL || "http://127.0.0.1:8787");
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(base.hostname), "本脚本只访问本地 Worker");
const sockets = new Set();
let worker;
let stage = "本地 Worker";

// Supply browser primitives for the existing client helpers. Keep guest sessions in memory.
const storage = new Map();
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key)
};
globalThis.location = base;
globalThis.window = globalThis;
const nativeFetch = globalThis.fetch;
let status;
globalThis.fetch = async (path, init) => {
  const response = await nativeFetch(new URL(path, base), {
    ...init, redirect: "error", signal: AbortSignal.timeout(8000)
  });
  status = response.status;
  return response;
};

async function healthy() {
  try {
    const res = await nativeFetch(new URL("/api/health", base), { redirect: "error", signal: AbortSignal.timeout(1000) });
    return res.status === 200 && (await res.json()).ok;
  } catch {
    return false;
  }
}

async function startWorker() {
  if (!process.env.BASE_URL) {
    assert.ok(!await healthy(), "端口已有 Worker，可设置 BASE_URL 复用");
    const cli = createRequire(import.meta.url).resolve("wrangler");
    const options = {
      windowsHide: true, stdio: "ignore",
      env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_LOG: "error" }
    };
    const init = spawnSync(process.execPath, [
      cli, "d1", "execute", "ddz-db", "--local", "--file=migrations/0001_init.sql"
    ], { ...options, timeout: 30000 });
    assert.equal(init.status, 0, "本地 D1 初始化失败");
    worker = spawn(process.execPath, [
      cli, "dev", "--local", "--ip", base.hostname, "--port", base.port, "--log-level", "error",
      "--var", `JWT_SECRET:${crypto.randomUUID()}`
    ], options);
  }
  for (let i = 0; i < 100; i++) {
    if (worker) assert.equal(worker.exitCode, null, "Wrangler 提前退出");
    if (await healthy()) return;
    await delay(200);
  }
  assert.fail("等待 /api/health 超时");
}

function stopWorker() {
  if (!worker?.pid || worker.exitCode !== null || worker.signalCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill.exe", ["/PID", String(worker.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  } else {
    worker.kill();
  }
}

function selectGuest(guest) {
  if (guest) setSession(guest.token, guest.user);
  else clearSession();
}

async function api(guest, method, path, body, expected = 200) {
  selectGuest(guest);
  status = undefined;
  let data;
  try {
    data = await apiFetch(path, { method, body: JSON.stringify(body) });
  } catch {
    // apiFetch throws on non-2xx. Verify the actual HTTP status below.
  }
  assert.equal(status, expected, `${method} ${path} 预期 ${expected}，收到 ${status ?? "网络错误"}`);
  if (expected === 200) assert.ok(data?.ok, `${method} ${path} 响应无效`);
  return data;
}

function connect(guest, code) {
  selectGuest(guest);
  const socket = new WebSocket(buildWsUrl(code, "panda"));
  sockets.add(socket);
  const heartbeat = setInterval(() => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ t: "ping" }));
  }, 25000);
  heartbeat.unref();
  let closeCode;
  const queue = [];
  let wake;
  socket.addEventListener("message", ({ data }) => {
    queue.push(JSON.parse(data));
    wake?.();
  });
  socket.addEventListener("close", event => {
    clearInterval(heartbeat);
    closeCode = event.code;
    sockets.delete(socket);
    wake?.();
  });
  socket.addEventListener("error", () => wake?.());
  return {
    send: message => socket.send(JSON.stringify(message)),
    close: () => socket.close(),
    async next(match, timeout = 8000) {
      const until = Date.now() + timeout;
      while (Date.now() < until) {
        if (queue.length) {
          const msg = queue.shift();
          if (match(msg)) return msg;
          assert.ok(msg.t !== "error" && msg.t !== "closed", "收到意外错误或关闭消息");
          continue;
        }
        assert.notEqual(socket.readyState, WebSocket.CLOSED, `连接意外关闭 (${closeCode})`);
        await new Promise(resolve => {
          const timer = setTimeout(resolve, until - Date.now());
          wake = () => { clearTimeout(timer); resolve(); };
        });
        wake = undefined;
      }
      assert.fail("等待 WebSocket 消息超时");
    }
  };
}

const isState = msg => msg.t === "state";
const hasEvent = type => msg => isState(msg) && msg.events.some(event => event.t === type);
const pass = label => console.log(`PASS  ${label}`);

async function simulate() {
  await startWorker();
  pass("本地 /api/health");
  stage = "游客建房";
  const host = await api(null, "POST", "/api/auth/guest", { nickname: "房主", avatar: "panda" });
  const guest = await api(null, "POST", "/api/auth/guest", { nickname: "观众" });
  const { code } = await api(host, "POST", "/api/rooms", {
    players: 3, baseScore: 10, turnSeconds: 25, botFill: true
  });
  const path = `/api/rooms/${code}`;
  let player = connect(host, code);
  const waiting = await player.next(isState);
  const me = waiting.seat;
  assert.equal(waiting.state.phase, "waiting");
  assert.equal(me, waiting.state.hostSeat);
  pass("游客建房并入座");

  let viewer;
  let positiveBids = 0;
  for (let game = 1; game <= 3 && !positiveBids; game++) {
    stage = `第 ${game} 局叫分`;
    player.send({ t: "ready", ready: true });
    player.send({ t: "start" });
    const until = Date.now() + 90000;
    let autoRequested = false;
    for (;;) {
      const msg = await player.next(isState, until - Date.now());
      const { state, events } = msg;
      const turns = events.filter(e => e.t === "turn");
      if (events.some(e => ["deal", "bid", "play", "pass"].includes(e.t))) {
        assert.deepEqual(turns, state.phase === "settled" ? [] : [{ t: "turn", seat: state.turn }]);
      }
      for (const event of events) {
        if (event.t !== "bid") continue;
        const bot = event.seat !== me;
        assert.equal(state.players[event.seat].isBot, bot);
        if (bot && event.score > 0) positiveBids++;
        console.log(`      ${bot ? "机器人" : "房主"}座位 ${event.seat} 叫分 ${event.score}`);
      }
      if (state.phase === "bidding" && state.turn === me) {
        player.send({ t: "bid", score: 3 });
      }
      if (state.phase === "playing" && state.turn === me && !viewer) {
        stage = "观战与同回合计时";
        const deadline = state.deadline;
        assert.ok(deadline > state.serverTime);
        viewer = connect(guest, code);
        const first = await viewer.next(isState);
        assert.equal(first.seat, -1);
        assert.equal(first.hand.length, 0);
        assert.equal(first.state.deadline, deadline);
        viewer.send({ t: "auto", on: true });
        await viewer.next(m => m.t === "error" && m.message.includes("观战"));
        viewer.send({ t: "chat", text: "观战中" });
        const chat = await player.next(hasEvent("chat"));
        assert.equal(chat.events[0].seat, -1);
        pass("观战无手牌、可聊天、不能操作牌局");
        player.send({ t: "chat", text: "hi" });
        const beforeHint = await player.next(hasEvent("chat"));
        assert.equal(beforeHint.state.deadline, deadline);
        await delay(80);
        player.send({ t: "hint" });
        await player.next(m => m.t === "hint");
        player.send({ t: "chat", text: "hi" });
        const afterHint = await player.next(hasEvent("chat"));
        assert.equal(afterHint.state.turn, me);
        assert.equal(afterHint.state.deadline, deadline);
        pass("聊天和提示均保持原截止时间");

        stage = "断线重连";
        player.close();
        const offline = await viewer.next(m => isState(m) && !m.state.players[me].online);
        assert.equal(offline.state.players[me].auto, true);
        assert.equal(offline.seat, -1);
        assert.equal(offline.hand.length, 0);
        await delay(1000);
        player = connect(host, code);
        const back = await player.next(isState);
        assert.equal(back.seat, me);
        assert.equal(back.state.players[me].auto, false);
        pass("断线托管，重连恢复原座位并解除托管");
        if (back.state.turn !== me) continue;
      }
      if (state.phase === "playing" && state.turn === me && !autoRequested) {
        stage = `第 ${game} 局托管出牌`;
        player.send({ t: "auto", on: true });
        autoRequested = true;
      }
      if (state.phase !== "settled" || !hasEvent("settle")(msg)) continue;
      stage = `第 ${game} 局结算与战绩`;
      const result = state.result;
      assert.ok(result);
      assert.equal(result.deltas.length, 3);
      assert.equal(result.deltas.reduce((sum, delta) => sum + delta, 0), 0);
      assert.ok(Number.isInteger(result.bombCount) && result.bombCount >= 0);
      assert.equal(state.deadline, 0);
      const { matches } = await api(host, "GET", "/api/history");
      assert.ok(matches.some(m => m.round === state.round && JSON.parse(m.payload).room === code));
      pass(`第 ${game} 局结算、零和、炸弹数 ${result.bombCount}、战绩和回合事件`);
      break;
    }
  }
  stage = "房主解散鉴权";
  await api(null, "DELETE", path, undefined, 401);
  await api(guest, "DELETE", path, undefined, 403);
  await api(host, "GET", path);
  await api(host, "DELETE", path);
  await viewer.next(m => m.t === "closed");
  await api(host, "GET", path, undefined, 404);
  await api(host, "DELETE", path, undefined, 404);
  assert.equal((await api(host, "GET", path + "/state")).state.exists, false);
  pass("解散鉴权 401/403/200、关闭观战连接、D1 返回 404、DO 已清理");
  stage = "机器人叫分";
  assert.ok(positiveBids > 0, "三局均未观察到机器人正分叫分");
  pass("观察到机器人正分叫分");
}

process.once("SIGINT", () => { stopWorker(); process.exit(130); });
process.once("SIGTERM", () => { stopWorker(); process.exit(143); });
try {
  await simulate();
  pass("房间集成验证完成");
} catch (error) {
  const detail = error instanceof assert.AssertionError ? error.message : error.name;
  console.error(`FAIL  ${stage} — ${detail}`);
  process.exitCode = 1;
} finally {
  for (const socket of sockets) socket.close();
  clearSession();
  stopWorker();
}
