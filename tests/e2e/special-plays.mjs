// Local Vite fixture. The hand, subsequent snapshots and scores are synthetic.
// GameScreen, input handling, shared combination rules and effects run unmodified.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const output = "test-results/T13";
const origin = "http://127.0.0.1:5173";
const cases = [
  { kind: "bomb", label: "炸弹", ids: ["S9-0", "H9-0", "C9-0", "D9-0"], view: "playing3" },
  { kind: "rocket", label: "王炸", ids: ["J16-0", "J17-0"], view: "playing3" },
  { kind: "kingbomb", label: "天王炸", ids: ["J16-0", "J17-0", "J16-1", "J17-1"], view: "playing4" }
];
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: false
});
const errors = [];
const report = { chrome: browser.version(), source: "local Vite, synthetic hands and server replies", cases: [], errors };
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: "no-preference" });
  page.setDefaultTimeout(6000);
  page.on("pageerror", error => errors.push(error.name));
  page.on("console", message => {
    if (message.type() === "error") errors.push("console error line " + message.location().lineNumber);
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const capture = name => page.screenshot({ path: output + "/" + name + ".png" });
  const counter = async () => {
    await button("记牌器").click();
    const cells = page.locator(".counter-cell__count");
    await cells.nth(14).waitFor();
    const counts = (await cells.allTextContents()).map(Number);
    await button("关闭记牌器").click();
    return counts;
  };

  for (const sample of cases) {
    const { kind, label, ids } = sample;
    await page.goto(origin + "/?preview=1&state=spectator");
    await page.locator(".spectator-bar").waitFor();
    const expected = await page.evaluate(async ({ view, ids, kind, label }) => {
      // Resolve Vite's exact React instance so hooks and the renderer share it.
      const resources = performance.getEntriesByType("resource").map(entry => new URL(entry.name));
      async function dependency(name) {
        const url = resources.find(url => url.pathname.endsWith("/" + name + ".js"));
        const mod = await import(url.href);
        return mod.default ?? mod;
      }
      const React = await dependency("react");
      const { createRoot } = await dependency("react-dom_client");
      const { GameScreen } = await import("/src/screens/GameScreen.tsx");
      const { createMockSession, mockUser } = await import("/src/dev/mockState.ts");
      const { cardLabel } = await import("/src/lib/format.ts");
      const cardsUrl = resources.find(url => url.pathname.endsWith("/shared/cards.ts"));
      const { createDeck } = await import(cardsUrl.href);
      const { detectCombo, canBeat } = await import(new URL("rules.ts", cardsUrl).href);
      const mock = createMockSession(view);
      const deck = createDeck(mock.state.variant.decks);
      const cards = ids.map(id => deck.find(card => card.id === id));
      const previous = deck.filter(card => card.id === "S3-0");
      const lastPlay = { seat: 1, cards: previous, combo: detectCombo(previous) };
      const spare = deck.find(card => card.id === "S8-0");
      const hand = [...cards, spare];
      const unknown = deck.filter(card => !hand.includes(card) && !previous.includes(card));
      const bottom = unknown.slice(0, mock.state.variant.bottom);
      const mount = document.createElement("div");
      mount.id = "root";
      document.getElementById("root").replaceWith(mount);
      const root = createRoot(mount);
      const test = window.specialPlay = { sent: [], flash: false };
      const players = mock.state.players.map((player, seat) => seat === 0 ? { ...player, handCount: hand.length } : player);
      let state = {
        ...mock.state, players, lastPlay, bottom, bottomRevealed: true, multiplier: 2,
        history: [{ ...lastPlay, action: "play" }]
      };
      let session = { ...mock, hand, state, send, hintCards: null, eventSeq: 0, events: [] };
      const render = () => root.render(React.createElement(GameScreen, { session, user: mockUser, onLeave() {} }));

      // Observe the transient stamp even on machines where it disappears before the screenshot.
      const observer = new MutationObserver(() => {
        const effects = document.querySelectorAll("main > :not(.hud,.table-main,.table-bottom,.modal-backdrop,.toast)");
        for (const effect of effects) {
          if (effect.textContent.replace(/\s/g, "").includes(label) && effect.getBoundingClientRect().width > 0) {
            test.flash = true;
            observer.disconnect();
          }
        }
      });
      observer.observe(mount, { subtree: true, childList: true });

      function send(message) {
        test.sent.push(message);
        if (message.t !== "play") return;
        const selected = message.cards.map(id => hand.find(card => card.id === id));
        const combo = detectCombo(selected);
        if (combo?.type !== kind || !canBeat(lastPlay.combo, combo)) throw Error("unexpected combination");
        const play = { seat: 0, combo, cards: selected };
        const remaining = hand.filter(card => !selected.includes(card));
        state = {
          ...state, lastPlay: play, turn: 1, multiplier: 4,
          history: [...state.history, { ...play, action: "play" }],
          players: players.map(p => p.seat === 0 ? { ...p, handCount: remaining.length } : p)
        };
        session = { ...session, state, hand: remaining, eventSeq: 1,
          events: [{ t: "play", ...play, bomb: true }, { t: "turn", seat: 1 }] };
        render();
      }
      test.settle = () => {
        // Separate rendering check, with an explicit result like a later server update.
        const deltas = players.map(p => p.seat === 0 ? 40 * (players.length - 1) : -40);
        const result = { ...createMockSession("settled").state.result, multiplier: 4,
          bombCount: 1, spring: false, deltas, scores: players.map((p, i) => p.score + deltas[i]) };
        state = { ...state, result, phase: "settled", deadline: 0 };
        session = { ...session, state, hand: [], eventSeq: 2, events: [{ t: "settle", result }] };
        render();
      };
      render();
      return { names: cards.map(cardLabel), unseen: unknown.length - bottom.length };
    }, sample);
    const hand = page.locator(".hand .playing-card");
    await hand.nth(ids.length).waitFor();
    const before = await counter();
    assert.equal(before.reduce((a, b) => a + b, 0), expected.unseen);
    for (let i = 0; i < ids.length; i++) {
      await hand.nth(i).click({ position: { x: 7, y: 20 } });
    }
    assert.equal(await page.locator('.hand [aria-pressed="true"]').count(), ids.length);
    const preview = await page.locator(".action-bar__hint").innerText();
    assert.ok(preview.includes(label) && preview.includes(ids.length + " 张"), preview);
    assert.ok(await button("出牌").isEnabled());
    await capture(kind + "-selection");
    await button("出牌").click();
    await page.waitForFunction(() => window.specialPlay.flash);
    await capture(kind + "-play");
    assert.deepEqual(await page.evaluate(() => window.specialPlay.sent), [{ t: "play", cards: ids }]);
    assert.equal(await hand.count(), 1);
    const shown = await page.locator(".play-area .playing-card").evaluateAll(nodes => nodes.map(n => n.getAttribute("aria-label")));
    assert.deepEqual(shown, expected.names);
    assert.ok((await page.locator(".play-area__label").innerText()).includes(label));
    assert.match(await page.locator(".hud__stats").innerText(), /×\s*4/);
    assert.deepEqual(await counter(), before);
    await page.evaluate(() => window.specialPlay.settle());
    const chips = page.locator(".result-modal__chips");
    await chips.waitFor();
    assert.match(await chips.innerText(), /倍数\s*×4/);
    assert.match(await chips.innerText(), /炸弹\s*1/);
    const scores = (await page.locator(".result-table tbody tr td:last-child").allTextContents()).map(Number);
    assert.equal(scores.length, sample.view === "playing4" ? 4 : 3);
    assert.equal(scores.reduce((a, b) => a + b, 0), 0);
    await capture(kind + "-settled");
    report.cases.push({ kind, preview, shown, unseen: expected.unseen, scores });
    console.log("PASS", kind, "selection, play, stamp, counter, HUD and result rendering");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await writeFile(output + "/report.json", JSON.stringify(report, null, 2));
}
