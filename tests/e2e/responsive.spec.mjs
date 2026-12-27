import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test } from "playwright/test";
import { createServer } from "vite";
import { inspectTable } from "./layout.mjs";

const viewports = [
  [320, 568], [360, 640], [375, 667], [390, 844], [414, 896], [844, 390],
  [768, 1024], [1024, 768], [1280, 720], [1440, 900], [1920, 1080],
];
const play = ["托管", "提示", "不出", "出牌"];
const fixtures = {
  waiting:   { seats: 2, cards: 0,  actions: ["取消准备", "开始游戏"] },
  // The fixture already bid 2 points. Keep the lower bids visible but disabled.
  bidding:   { seats: 2, cards: 17, actions: ["不叫", "1分", "2分", "3分"], disabled: ["1分", "2分"] },
  playing2:  { seats: 1, cards: 37, actions: play },
  playing3:  { seats: 2, cards: 17, actions: play },
  playing4:  { seats: 3, cards: 25, actions: play },
  // The mock player is already ready. The local game exercises the unready case.
  settled:   { actions: ["离开", "已准备，等待牌友"], disabled: ["已准备，等待牌友"] },
  spectator: { seats: 3, cards: 0, actions: ["退出观战"] },
};
const examples = new Set([
  "waiting-360x640", "bidding-375x667", "playing2-320x568", "playing3-390x844",
  "playing4-844x390", "playing4-1440x900", "settled-320x568", "spectator-768x1024",
]);
const screenshots = new URL("../../docs/screenshots/", import.meta.url);
let server;

test.beforeAll(async () => {
  server = await createServer({
    configFile: fileURLToPath(new URL("../../web/vite.config.ts", import.meta.url)),
    server: { host: "127.0.0.1", port: 0, hmr: false },
    logLevel: "error",
  });
  await server.listen();
  if (process.env.T10_SCREENSHOTS) await mkdir(screenshots, { recursive: true });
});
test.afterAll(async () => { await server?.close(); });

async function settledLayout(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    // ResizeObserver may split the hand into two rows after the first paint.
    await frame();
    await frame();
    const finite = document.getAnimations().filter(a => a.effect.getComputedTiming().endTime < Infinity);
    await Promise.allSettled(finite.map(a => a.finished));
    await frame();
  });
}

for (const [width, height] of viewports) {
  test.describe(`${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: Math.min(width, height) <= 768 });
    for (const [state, fixture] of Object.entries(fixtures)) {
      test(state, async ({ page }) => {
        const errors = [];
        page.on("console", message => {
          if (message.type() === "error") errors.push(`console.error at line ${message.location().lineNumber}`);
        });
        page.on("pageerror", error => errors.push(`uncaught ${error.name}`));
        const url = new URL(server.resolvedUrls.local[0]);
        url.search = new URLSearchParams({ preview: "1", state });
        await page.goto(url.href);
        await expect(page.locator(".table-screen")).toBeVisible();
        await settledLayout(page);
        const scenario = { width, height, state, ...fixture };
        const issues = [];
        if (state.startsWith("playing")) {
          issues.push(...await page.evaluate(inspectTable, { ...scenario, disabled: ["出牌"] }));
          await page.getByRole("button", { name: "提示", exact: true }).click({ timeout: 3000 });
          await expect(page.getByRole("button", { name: "出牌", exact: true })).toBeEnabled();
          await expect(page.locator('.hand [aria-pressed="true"]').first()).toBeVisible();
          await settledLayout(page);
        }
        issues.push(...await page.evaluate(inspectTable, scenario));
        const name = `${state}-${width}x${height}`;
        const screenshot = process.env.T10_SCREENSHOTS && examples.has(name) ? await page.screenshot() : null;
        if (state !== "settled") {
          const toggle = page.getByRole("button", { name: "记牌器", exact: true });
          await toggle.click({ timeout: 3000 });
          const drawer = page.locator(".counter-drawer");
          await expect(drawer).toBeVisible();
          await settledLayout(page);
          issues.push(...await page.evaluate(inspectTable, { ...scenario, drawer: true }));
          await drawer.getByRole("button", { name: "关闭记牌器" }).click({ timeout: 3000 });
          await expect(drawer).toBeHidden();
        }
        expect([...issues, ...errors], name).toEqual([]);
        if (screenshot) await writeFile(new URL(`${name}.png`, screenshots), screenshot);
      });
    }
  });
}
