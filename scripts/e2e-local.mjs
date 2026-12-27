// Run after the Vite build. Exercise the built UI and real local Worker with two
// isolated browser contexts. No application requests are mocked or replayed.
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { getPlatformProxy, unstable_dev } from "wrangler";

let worker, browser;
let stage = "initialize local D1";
let errors = 0;
try {
  const output = resolve("test-results");
  await mkdir(output, { recursive: true });
  const persistTo = await mkdtemp(join(output, "t10-worker-"));
  const platform = await getPlatformProxy({
    persist: { path: join(persistTo, "v3") }, remoteBindings: false, envFiles: [],
  });
  try {
    const sql = await readFile("migrations/0001_init.sql", "utf8");
    const statements = sql.split(";").map(s => s.trim()).filter(Boolean);
    await platform.env.DB.batch(statements.map(s => platform.env.DB.prepare(s)));
  } finally {
    await platform.dispose();
  }
  stage = "start local Wrangler";
  worker = await unstable_dev("worker/index.ts", {
    local: true, ip: "127.0.0.1", port: 0, inspect: false, logLevel: "none",
    persistTo, persist: true, envFiles: [], vars: { JWT_SECRET: randomUUID() },
    experimental: { disableDevRegistry: true, disableExperimentalWarning: true },
  });
  browser = await chromium.launch();
  const origin = `http://127.0.0.1:${worker.port}`;
  const button = (page, name) => page.getByRole("button", { name, exact: true });
  async function guest(nickname) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(12000);
    page.on("console", message => { if (message.type() === "error") errors++; });
    page.on("pageerror", () => { errors++; });
    await page.goto(origin);
    await page.getByRole("tab", { name: "游客" }).click();
    await page.locator('input[name="nickname"]').fill(nickname);
    await button(page, "游客进入").click();
    await page.locator(".lobby-screen").waitFor();
    return page;
  }
  stage = "guest login and lobby";
  const players = await Promise.all([guest("青竹"), guest("松风")]);
  const [host, visitor] = players;
  stage = "create and join a two-player room";
  await button(host, "2 人").click();
  await button(host, "创建房间").click();
  await host.locator(".table-screen").waitFor();
  const code = new URL(host.url()).searchParams.get("r");
  if (!code) throw new Error();
  await visitor.getByLabel("房间号", { exact: true }).fill(code);
  await visitor.locator(".lobby-join button").click();
  await visitor.locator(".table-screen").waitFor();
  await host.locator(".seat__name", { hasText: "松风" }).waitFor();

  stage = "start and bid";
  await button(host, "开始游戏").click();
  const bid = page => page.locator(".action-bar__bid button:enabled", { hasText: /3\s*分/ });
  const lead = await Promise.any(players.map(async page => {
    await bid(page).waitFor();
    return page;
  }));
  const other = lead === host ? visitor : host;
  await bid(lead).click();
  const hand = lead.locator(".hand__row .playing-card");
  await hand.nth(36).waitFor();
  stage = "select a card and play";
  await hand.last().click();
  await button(lead, "出牌").click();
  await hand.nth(36).waitFor({ state: "detached" });
  await button(other, "不出").click();
  stage = "auto play through settlement";
  await Promise.all(players.map(page => button(page, "托管").click()));
  await Promise.all(players.map(page => page.locator(".result-modal").waitFor({ timeout: 180000 })));
  stage = "ready for another round";
  await button(visitor, "再来一局").click();
  await button(visitor, "已准备，等待牌友").waitFor();
  stage = "return to the lobby";
  await button(host, "离开").click();
  await host.locator(".lobby-screen").waitFor();
  stage = "console and page errors";
  if (errors) throw new Error();
  console.log("PASS 2 guests → lobby → room → bid → play → pass → auto play → both results → ready again → lobby (0 errors)");
} catch (error) {
  // Browser diagnostics can include private URLs. Keep output to fixed stage names.
  console.error(`FAIL ${stage} (${error.name}, ${errors} browser errors)`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await worker?.stop();
}
