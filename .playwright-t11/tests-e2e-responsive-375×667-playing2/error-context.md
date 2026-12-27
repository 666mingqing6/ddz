# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: tests\e2e\responsive.spec.mjs >> 375×667 >> playing2
- Location: tests\e2e\responsive.spec.mjs:58:7

# Error details

```
Error: playing2-375x667

expect(received).toEqual(expected) // deep equality

- Expected  - 1
+ Received  + 4

- Array []
+ Array [
+   "seat 1 overlaps chat (44.0×44.0px)",
+   "seat 1 overlaps chat (44.0×44.0px)",
+ ]
```

# Test source

```ts
  1  | import { mkdir, writeFile } from "node:fs/promises";
  2  | import { fileURLToPath } from "node:url";
  3  | import { expect, test } from "playwright/test";
  4  | import { createServer } from "vite";
  5  | import { inspectTable } from "./layout.mjs";
  6  | 
  7  | const viewports = [
  8  |   [320, 568], [360, 640], [375, 667], [390, 844], [414, 896], [844, 390],
  9  |   [768, 1024], [1024, 768], [1280, 720], [1440, 900], [1920, 1080],
  10 | ];
  11 | const play = ["托管", "提示", "不出", "出牌"];
  12 | const fixtures = {
  13 |   waiting:   { seats: 2, cards: 0,  actions: ["取消准备", "开始游戏"] },
  14 |   // The fixture already bid 2 points. Keep the lower bids visible but disabled.
  15 |   bidding:   { seats: 2, cards: 17, actions: ["不叫", "1分", "2分", "3分"], disabled: ["1分", "2分"] },
  16 |   playing2:  { seats: 1, cards: 37, actions: play },
  17 |   playing3:  { seats: 2, cards: 17, actions: play },
  18 |   playing4:  { seats: 3, cards: 25, actions: play },
  19 |   // The mock player is already ready. The local game exercises the unready case.
  20 |   settled:   { actions: ["离开", "已准备，等待牌友"], disabled: ["已准备，等待牌友"] },
  21 |   spectator: { seats: 3, cards: 0, actions: ["退出观战"] },
  22 | };
  23 | const examples = new Set([
  24 |   "waiting-360x640", "bidding-375x667", "playing2-320x568", "playing3-390x844",
  25 |   "playing4-844x390", "playing4-1440x900", "settled-320x568", "spectator-768x1024",
  26 | ]);
  27 | const screenshots = new URL("../../docs/screenshots/", import.meta.url);
  28 | let server;
  29 | 
  30 | test.beforeAll(async () => {
  31 |   server = await createServer({
  32 |     configFile: fileURLToPath(new URL("../../web/vite.config.ts", import.meta.url)),
  33 |     server: { host: "127.0.0.1", port: 0, hmr: false },
  34 |     logLevel: "error",
  35 |   });
  36 |   await server.listen();
  37 |   if (process.env.T10_SCREENSHOTS) await mkdir(screenshots, { recursive: true });
  38 | });
  39 | test.afterAll(async () => { await server?.close(); });
  40 | 
  41 | async function settledLayout(page) {
  42 |   await page.evaluate(async () => {
  43 |     await document.fonts.ready;
  44 |     const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  45 |     // ResizeObserver may split the hand into two rows after the first paint.
  46 |     await frame();
  47 |     await frame();
  48 |     const finite = document.getAnimations().filter(a => a.effect.getComputedTiming().endTime < Infinity);
  49 |     await Promise.allSettled(finite.map(a => a.finished));
  50 |     await frame();
  51 |   });
  52 | }
  53 | 
  54 | for (const [width, height] of viewports) {
  55 |   test.describe(`${width}×${height}`, () => {
  56 |     test.use({ viewport: { width, height }, hasTouch: Math.min(width, height) <= 768 });
  57 |     for (const [state, fixture] of Object.entries(fixtures)) {
  58 |       test(state, async ({ page }) => {
  59 |         const errors = [];
  60 |         page.on("console", message => {
  61 |           if (message.type() === "error") errors.push(`console.error at line ${message.location().lineNumber}`);
  62 |         });
  63 |         page.on("pageerror", error => errors.push(`uncaught ${error.name}`));
  64 |         const url = new URL(server.resolvedUrls.local[0]);
  65 |         url.search = new URLSearchParams({ preview: "1", state });
  66 |         await page.goto(url.href);
  67 |         await expect(page.locator(".table-screen")).toBeVisible();
  68 |         await settledLayout(page);
  69 |         const scenario = { width, height, state, ...fixture };
  70 |         const issues = [];
  71 |         if (state.startsWith("playing")) {
  72 |           issues.push(...await page.evaluate(inspectTable, { ...scenario, disabled: ["出牌"] }));
  73 |           await page.getByRole("button", { name: "提示", exact: true }).click({ timeout: 3000 });
  74 |           await expect(page.getByRole("button", { name: "出牌", exact: true })).toBeEnabled();
  75 |           await expect(page.locator('.hand [aria-pressed="true"]').first()).toBeVisible();
  76 |           await settledLayout(page);
  77 |         }
  78 |         issues.push(...await page.evaluate(inspectTable, scenario));
  79 |         const name = `${state}-${width}x${height}`;
  80 |         const screenshot = process.env.T10_SCREENSHOTS && examples.has(name) ? await page.screenshot() : null;
  81 |         if (state !== "settled") {
  82 |           const toggle = page.getByRole("button", { name: "记牌器", exact: true });
  83 |           await toggle.click({ timeout: 3000 });
  84 |           const drawer = page.locator(".counter-drawer");
  85 |           await expect(drawer).toBeVisible();
  86 |           await settledLayout(page);
  87 |           issues.push(...await page.evaluate(inspectTable, { ...scenario, drawer: true }));
  88 |           await drawer.getByRole("button", { name: "关闭记牌器" }).click({ timeout: 3000 });
  89 |           await expect(drawer).toBeHidden();
  90 |         }
> 91 |         expect([...issues, ...errors], name).toEqual([]);
     |                                              ^ Error: playing2-375x667
  92 |         if (screenshot) await writeFile(new URL(`${name}.png`, screenshots), screenshot);
  93 |       });
  94 |     }
  95 |   });
  96 | }
  97 | 
```