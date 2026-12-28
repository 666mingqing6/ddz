// Run after the Vite build. Use local D1 and independent Chrome contexts.
// All game traffic goes to the real local Worker.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { unstable_dev } from "wrangler";

let worker, browser;
let stage = "initialize local D1";
let errors = 0;
try {
  const output = resolve("test-results");
  await mkdir(output, { recursive: true });
  const persistTo = await mkdtemp(join(output, "t10-worker-"));
  // Use the same migration and persistence root as the local Wrangler dev server.
  // The platform proxy has no implementation for this Worker's GameRoom binding.
  await promisify(execFile)(process.execPath, [
    resolve("node_modules/wrangler/bin/wrangler.js"), "d1", "execute", "ddz-db",
    "--local", "--persist-to", persistTo, "--file=migrations/0001_init.sql"
  ], { windowsHide: true, timeout: 60000 });
  stage = "start local Wrangler";
  worker = await unstable_dev("worker/index.ts", {
    local: true, ip: "127.0.0.1", port: 0, inspect: false, logLevel: "none",
    persistTo, persist: true, envFiles: [], vars: { JWT_SECRET: randomUUID() },
    experimental: { disableDevRegistry: true, disableExperimentalWarning: true },
  });
  browser = await chromium.launch({ channel: "chrome", headless: false });
  console.log(`Chrome ${browser.version()} · local Worker and D1`);
  const shots = join(output, "card-ui", "flow");
  await mkdir(shots, { recursive: true });
  async function capture(page, name) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" });
  }
  const origin = `http://127.0.0.1:${worker.port}`;
  const button = (page, name) => page.getByRole("button", { name, exact: true });
  const connections = new Map();
  async function enter(nickname, register = false, simulateDrop = true) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(12000);
    page.on("console", message => { if (message.type() === "error") errors++; });
    page.on("pageerror", () => { errors++; });
    // Forward normally. Keep the endpoints only to simulate a dropped link.
    if (simulateDrop) await page.routeWebSocket(/\/ws(?:\/|\?|$)/, socket => {
      const server = socket.connectToServer();
      connections.set(page, { socket, server });
    });
    await page.goto(origin);
    await page.getByRole("tab", { name: register ? "注册" : "游客" }).click();
    if (register) {
      await page.locator('input[name="username"]').fill("jadeplayer");
      await page.locator('input[name="password"]').fill(randomUUID().slice(0, 16));
    } else {
      await capture(page, "01-guest");
    }
    await page.locator('input[name="nickname"]').fill(nickname);
    await page.locator(".auth-submit").click();
    await page.locator(".lobby-screen").waitFor();
    return page;
  }
  async function joinRoom(page, code) {
    await page.getByLabel("房间号", { exact: true }).fill(code);
    await page.locator(".lobby-join button").click();
    await page.locator(".table-screen").waitFor();
  }
  stage = "guest login, registration and lobby";
  const players = await Promise.all([enter("青竹"), enter("松风", true)]);
  const [host, visitor] = players;
  await capture(host, "02-lobby");
  stage = "create and join a two-player room";
  await button(host, "2 人").click();
  await button(host, "40 秒").click();
  for (const option of await host.getByRole("switch").all()) {
    if (await option.getAttribute("aria-checked") === "false") await option.click();
  }
  await button(host, "创建房间").click();
  await host.locator(".table-screen").waitFor();
  const code = new URL(host.url()).searchParams.get("r");
  if (!code) throw new Error();
  await joinRoom(visitor, code);
  await host.locator(".seat__name", { hasText: "松风" }).waitFor();
  await capture(host, "03-room");

  stage = "start and bid";
  await button(host, "开始游戏").click();
  const bid = page => page.locator(".action-bar__bid button:enabled", { hasText: /3\s*分/ });
  const lead = await Promise.any(players.map(async page => {
    await bid(page).waitFor();
    return page;
  }));
  const other = lead === host ? visitor : host;
  await capture(lead, "04-bidding");
  await bid(lead).click();
  const hand = lead.locator(".hand__row .playing-card");
  await hand.nth(36).waitFor();
  await capture(lead, "05-landlord");
  stage = "counter, hand and revealed cards";
  await lead.locator(".bottom-cards__open").click();
  const bottomDialog = lead.locator(".bottom-dialog");
  await bottomDialog.waitFor();
  const labels = cards => cards.evaluateAll(nodes => nodes.map(node => node.getAttribute("aria-label")));
  const bottom = await labels(bottomDialog.locator(".playing-card"));
  assert.equal(bottom.length, 20);
  const landlord = await labels(hand);
  assert.ok(bottom.every(name => landlord.includes(name)));
  await capture(lead, "05-bottom");
  await button(lead, "关闭底牌").click();
  await bottomDialog.waitFor({ state: "detached" });
  await button(lead, "记牌器").click();
  const counts = page => page.locator(".counter-cell__count").evaluateAll(nodes =>
    nodes.map(n => Number(n.textContent)).reduce((a, b) => a + b, 0));
  await lead.locator(".counter-cell").nth(14).waitFor();
  assert.equal(await counts(lead), 17);
  await capture(lead, "06-counter");
  await button(lead, "关闭记牌器").click();

  stage = "spectator joins during play";
  const observer = await enter("听雨", false, false);
  await joinRoom(observer, code);
  await observer.locator(".spectator-bar").waitFor();
  assert.equal(await observer.locator(".hand, .action-bar").count(), 0);
  await capture(observer, "07-spectator");

  stage = "two-way chat and countdown";
  const remaining = async () => Number((await other.locator(".seat__ring").getAttribute("aria-label")).match(/\d+/)[0]);
  const beforeChat = await remaining();
  for (const page of players) await button(page, "打开聊天").click();
  await other.getByLabel("聊天内容").fill("一起加油");
  await button(other, "发送").click();
  await lead.locator(".chat-bubble", { hasText: "一起加油" }).waitFor();
  await capture(lead, "08-chat");
  await button(lead, "打得漂亮").click();
  await other.locator(".chat-bubble", { hasText: "打得漂亮" }).waitFor();
  for (const page of players) await button(page, "关闭聊天").click();
  await other.waitForFunction(previous => Number(document.querySelector(".seat__ring")
    ?.getAttribute("aria-label").match(/\d+/)[0]) < previous, beforeChat, { timeout: 3500 });

  stage = "connection drop and automatic rejoin";
  const link = connections.get(other);
  assert.ok(link);
  await link.socket.close({ code: 1001 });
  await link.server.close({ code: 1001 });
  await other.locator(".status-pill", { hasText: "重连中" }).waitFor();
  await other.locator(".status-pill", { hasText: "在线" }).waitFor();
  assert.notEqual(connections.get(other), link);
  await button(other, "托管").waitFor();
  assert.equal(await other.locator(".hand .playing-card").count(), 17);
  await capture(other, "09-rejoined");

  stage = "select, cancel, hint and play";
  const selected = lead.locator('.hand [aria-pressed="true"]');
  await hand.last().click();
  assert.equal(await selected.count(), 1);
  await hand.last().click();
  assert.equal(await selected.count(), 0);
  await button(lead, "提示").click();
  await selected.first().waitFor();
  assert.ok(await button(lead, "出牌").isEnabled());
  await capture(lead, "10-hint");
  await lead.keyboard.press("Escape");
  await selected.first().waitFor({ state: "detached" });
  await hand.last().click();
  await button(lead, "出牌").click();
  await hand.nth(36).waitFor({ state: "detached" });
  await observer.locator(".play-area .playing-card").waitFor();
  await capture(observer, "11-live-play");
  await button(other, "不出").click();
  stage = "auto play through settlement";
  await Promise.all(players.map(page => button(page, "托管").click()));
  await Promise.all(players.map(page => page.locator(".result-modal").waitFor({ timeout: 180000 })));
  await observer.locator(".result-modal").waitFor();
  for (const page of [...players, observer]) {
    const scores = await page.locator(".result-table tbody tr td:last-child").allTextContents();
    assert.equal(scores.length, 2);
    assert.equal(Number(scores[0]) + Number(scores[1]), 0);
  }
  await capture(lead, "12-result");
  await button(observer, "退出观战").click();
  await observer.locator(".lobby-screen").waitFor();
  stage = "ready for another round";
  await button(visitor, "再来一局").click();
  await button(visitor, "已准备，等待牌友").waitFor();
  assert.ok(await button(visitor, "已准备，等待牌友").isDisabled());
  await capture(visitor, "13-ready");
  await button(host, "再来一局").click();
  await host.locator(".action-bar__bid").waitFor();
  await capture(host, "14-rematch");
  stage = "return to the lobby";
  for (const page of players) {
    await button(page, "返回").click();
    await page.locator(".lobby-screen").waitFor();
  }
  stage = "robot fills empty seat and bids";
  // Observe the real Worker bid event. A fast bot can bid before a screenshot
  // is taken, or its bubble can be replaced by the next player's action.
  let robotBid = false;
  observer.on("websocket", ws => ws.on("framereceived", ({ payload }) => {
    if (typeof payload !== "string") return;
    const message = JSON.parse(payload);
    if (message.events?.some(event => event.t === "bid" && message.state?.players[event.seat]?.isBot)) {
      robotBid = true;
    }
  }));
  await button(observer, "2 人").click();
  const fill = observer.getByRole("switch", { name: /机器人补位/ });
  if (await fill.getAttribute("aria-checked") === "false") await fill.click();
  await button(observer, "创建房间").click();
  await button(observer, "开始游戏").click();
  await observer.locator(".seat__status", { hasText: "机" }).waitFor();
  const until = Date.now() + 15000;
  while (!robotBid && Date.now() < until) {
    const passBid = observer.locator(".action-bar__bid button:enabled", { hasText: "不叫" });
    if (await passBid.count()) await passBid.click();
    else await observer.waitForTimeout(100);
  }
  assert.ok(robotBid);
  await capture(observer, "15-bot-bid");
  await button(observer, "返回").click();
  await observer.locator(".lobby-screen").waitFor();
  stage = "console and page errors";
  if (errors) throw new Error();
  console.log("PASS guest + registration → lobby → join → bid → counter → spectate → chat → rejoin → hint → play → pass → settle → rematch → bot bid (0 errors)");
} catch (error) {
  // Browser diagnostics can include private URLs. Keep output to fixed stage names.
  const code = String(error.code ?? "").match(/^(?:[A-Z][A-Z_0-9]{1,20}|[0-9]{1,4})$/)?.[0];
  const line = error.stack?.match(/e2e-local\.mjs:(\d+)/)?.[1];
  console.error(`FAIL ${stage} (${error.name}, code ${code ?? "-"}, line ${line ?? "-"}, ${errors} browser errors)`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await worker?.stop();
}
