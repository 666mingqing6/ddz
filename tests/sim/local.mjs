// Local Wrangler and browser adapter, following scripts/sim-room.mjs. The T4
// script starts its own game on import, so it cannot be used as a library.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { apiFetch, buildWsUrl, clearSession, setSession } from "../../web/src/lib/auth-fetch.ts";

const sockets = new Set();
const nativeFetch = globalThis.fetch;
let worker;

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

export async function startLocal() {
  const base = new URL(process.env.BASE_URL || `http://127.0.0.1:${await freePort()}`);
  assert.ok(base.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(base.hostname)
    && !base.username && !base.password && base.href === base.origin + "/", "BASE_URL must be a local HTTP origin");
  const storage = new Map();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key)
  };
  globalThis.location = base;
  globalThis.window = globalThis;
  globalThis.fetch = (path, init) => {
    const url = new URL(path, base);
    assert.equal(url.origin, base.origin, "Unexpected API origin");
    return nativeFetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(8000) });
  };

  if (!process.env.BASE_URL) {
    // Keep Wrangler's SQLite cache inside the ignored T8 directory. A fresh
    // guest and room per run isolate results without touching other local D1s.
    const cache = fileURLToPath(new URL("./.wrangler", import.meta.url));
    // This API-only test can run before a frontend build, or during a Vite rebuild.
    const assets = fileURLToPath(new URL("./.wrangler/empty-assets", import.meta.url));
    mkdirSync(assets, { recursive: true });
    const cli = createRequire(import.meta.url).resolve("wrangler");
    const options = {
      cwd: fileURLToPath(new URL("../../", import.meta.url)), windowsHide: true, stdio: "ignore",
      env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_LOG: "error" }
    };
    const local = ["--local", "--persist-to", cache];
    const init = spawnSync(process.execPath, [
      cli, "d1", "execute", "ddz-db", ...local, "--file=migrations/0001_init.sql"
    ], { ...options, timeout: 30_000 });
    assert.equal(init.status, 0, "Local D1 initialization failed");
    worker = spawn(process.execPath, [
      cli, "dev", ...local, "--assets", assets, "--ip", base.hostname, "--port", base.port,
      "--inspector-port", String(await freePort()),
      "--log-level", "error", "--var", `JWT_SECRET:${crypto.randomUUID()}`
    ], options);
  }
  const until = Date.now() + 30_000;
  while (Date.now() < until) {
    if (worker) assert.equal(worker.exitCode, null, "Local Wrangler exited during startup");
    try {
      const response = await nativeFetch(new URL("/api/health", base), {
        redirect: "error", signal: AbortSignal.timeout(1000)
      });
      if (response.ok && (await response.json()).ok) return;
    } catch { /* Wait for the local listener. */ }
    await delay(200);
  }
  assert.fail("Local Worker /api/health timed out");
}

export function stopLocal() {
  for (const socket of sockets) socket.close();
  if (globalThis.localStorage) clearSession();
  if (worker?.pid && worker.exitCode === null && worker.signalCode === null) {
    if (process.platform === "win32") {
      const killed = spawnSync("taskkill.exe", ["/PID", String(worker.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
      assert.equal(killed.status, 0, "Failed to stop local Wrangler process tree");
    } else worker.kill();
  }
}

function select(guest) {
  if (guest) setSession(guest.token, guest.user);
  else clearSession();
}

export async function api(guest, method, path, body) {
  select(guest);
  try {
    const data = await apiFetch(path, { method, body: JSON.stringify(body) });
    if (data?.ok) return data;
  } catch { /* Keep client details out of diagnostics. */ }
  assert.fail(`Local API failed: ${method} ${path}`);
}

export function connect(guest, code, seat) {
  select(guest);
  const socket = new WebSocket(buildWsUrl(code, "panda"));
  sockets.add(socket);
  const ping = setInterval(() => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ t: "ping" }));
  }, 20_000);
  ping.unref();
  const queue = [];
  let wake, failure;
  socket.addEventListener("message", ({ data }) => {
    try {
      const msg = JSON.parse(data);
      if (msg.t !== "pong") queue.push(msg);
    } catch { failure = "Invalid WebSocket JSON"; }
    wake?.();
  });
  socket.addEventListener("error", event => {
    failure = `WebSocket error (${event.error?.code ?? "unknown"})`;
    wake?.();
  });
  socket.addEventListener("close", event => {
    clearInterval(ping);
    sockets.delete(socket);
    failure ??= `Socket closed (${event.code})`;
    wake?.();
  });
  return {
    close: () => socket.close(),
    send: message => socket.send(JSON.stringify(message)),
    async next(match, timeout = 10_000) {
      const until = Date.now() + timeout;
      while (Date.now() < until) {
        if (queue.length) {
          const msg = queue.shift();
          if (msg.t === "state") {
            assert.equal(msg.seat, seat, "Wrong seat in WebSocket view");
            assert.equal(msg.hand.length, seat < 0 ? 0 : msg.state.players[seat].handCount, "Unexpected private hand");
          }
          if (match(msg)) return msg;
          assert.ok(msg.t !== "error" && msg.t !== "closed", `Unexpected ${msg.t} for seat ${seat}`);
          continue;
        }
        if (failure) assert.fail(`${failure} for seat ${seat}`);
        await new Promise(resolve => {
          const timer = setTimeout(resolve, until - Date.now());
          wake = () => { clearTimeout(timer); resolve(); };
        });
        wake = undefined;
      }
      assert.fail(`No matching WebSocket message for seat ${seat} within ${timeout} ms`);
    }
  };
}
