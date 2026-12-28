import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:5173");
const local = ["localhost", "127.0.0.1"].includes(base.hostname);
const directory = `test-results/card-ui/${local ? "local" : "live"}`;
const labels = ["3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2", "小王", "大王"];
const viewports = [[360, 640], [390, 844], [844, 390], [768, 1024], [1280, 800], [1920, 1080]];
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: false });
const errors = [];

function inspectCards(scope) {
  return [...scope.querySelectorAll(".playing-card")].map(card => {
    const center = card.querySelector(".playing-card__center");
    const corners = [...card.querySelectorAll(".playing-card__corner b")];
    const svg = center?.querySelector("svg");
    const box = card.getBoundingClientRect();
    const nextCard = card.closest(".hand__row") && card.nextElementSibling;
    const exposedRight = nextCard ? nextCard.getBoundingClientRect().left : box.right;
    // Short joker cards reserve the lower half for the crown. Only their
    // mirrored index may be hidden by the 58px container query.
    const compactJoker = card.classList.contains("playing-card--joker") && card.clientHeight < 58;
    const visibleCorner = corner => {
      const index = corner.closest(".playing-card__corner");
      if (compactJoker && index.classList.contains("playing-card__corner--bottom")
        && getComputedStyle(index).display === "none") return true;
      if (!inside(corner) || getComputedStyle(corner).visibility !== "visible") return false;
      if (!svg) return true;
      const rank = corner.getBoundingClientRect();
      const art = svg.getBoundingClientRect();
      if (!index.classList.contains("playing-card__corner--bottom") && rank.right > exposedRight + 1) return false;
      return rank.bottom <= art.top + 1 || rank.top >= art.bottom - 1;
    };
    const inside = child => {
      const rect = child.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.left >= box.left - 1 && rect.top >= box.top - 1
        && rect.right <= box.right + 1 && rect.bottom <= box.bottom + 1;
    };
    return {
      name: card.getAttribute("aria-label"),
      ranks: corners.map(corner => corner.textContent),
      center: center?.textContent,
      art: !!svg && svg.getAttribute("aria-hidden") === "true" && svg.querySelectorAll("path").length > 0
        && svg.getBBox().width > 0 && svg.getBBox().height > 0 && inside(svg)
        && svg.getBoundingClientRect().right <= exposedRight + 1,
      red: card.classList.contains("playing-card--red"),
      suits: [...card.querySelectorAll(".playing-card__suit")].map(icon => icon.textContent),
      back: !!card.querySelector(".playing-card__back-seal"),
      contained: corners.every(visibleCorner),
      region: card.parentElement.className,
      size: [box.width, box.height],
      hand: !!card.closest(".hand"),
    };
  });
}

function checkCards(cards) {
  const symbols = { 黑桃: "♠", 红桃: "♥", 梅花: "♣", 方块: "♦" };
  for (const card of cards) {
    if (card.back) {
      assert.equal(card.name, "牌背");
      assert.deepEqual(card.ranks, []);
      assert.equal(card.center, undefined);
      continue;
    }
    const suit = symbols[card.name.slice(0, 2)];
    const label = suit ? card.name.slice(2) : card.name;
    assert.ok(labels.includes(label), `Bad label: ${card.name}`);
    assert.deepEqual(card.ranks, [label, label]);
    assert.ok(card.contained, `Clipped rank or overlapping crown: ${card.name} in ${card.region} (${card.size.join("×")})`);
    assert.equal(card.red, label === "大王" || suit === "♥" || suit === "♦", `Wrong color: ${card.name}`);
    if (label === "大王" || label === "小王") {
      assert.ok(card.art, `Missing or clipped art: ${label}`);
      assert.deepEqual(card.suits, []);
    } else {
      assert.deepEqual(card.suits, [suit, suit]);
      assert.equal(card.center, ["J", "Q", "K"].includes(label) ? label : suit);
    }
  }
}

try {
  console.log(`Chrome ${browser.version()} · ${base.origin}`);
  const page = await browser.newPage({ reducedMotion: "reduce" });
  page.setDefaultTimeout(8000);
  page.on("pageerror", error => errors.push(error.name));
  page.on("console", message => {
    if (message.type() === "error") errors.push(`console error at line ${message.location().lineNumber}`);
  });
  for (const [width, height] of viewports) {
    await page.setViewportSize({ width, height });
    const open = async state => {
      await page.goto(new URL(`/?preview=1&state=${state}`, base).href);
      await page.locator(".table-screen").waitFor();
    };
    const capture = async name => {
      // Let the first paint, hand ResizeObserver and staggered deal finish
      // before comparing card and viewport bounds, even with reduced motion.
      await page.evaluate(async () => {
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        await document.fonts.ready;
        await frame();
        await frame();
        await Promise.allSettled(document.getAnimations()
          .filter(animation => Number.isFinite(animation.effect.getComputedTiming().endTime))
          .map(animation => animation.finished));
        await frame();
      });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 1, `${name} horizontal overflow ${overflow}px`);
      await page.screenshot({ path: `${directory}/${width}x${height}-${name}.png`, animations: "disabled" });
      // The settlement dialog hides the table beneath it. Its hidden hand
      // has no layout boxes, so only measure faces in the active region.
      const scope = page.locator(name === "result" ? ".result-modal" : ".table-screen");
      if (name === "result") {
        assert.equal(await scope.locator(".result-table tbody tr").count(), 3);
        assert.ok(await scope.evaluate(dialog => {
          const rect = dialog.getBoundingClientRect();
          return rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight
            && dialog.scrollWidth <= dialog.clientWidth + 1 && dialog.scrollHeight <= dialog.clientHeight + 1;
        }), "Clipped settlement dialog");
      }
      const cards = await scope.evaluate(inspectCards);
      checkCards(cards);
      return cards;
    };
    await open("bidding");
    assert.equal((await capture("backs")).filter(card => card.back).length, 3);
    await open("playing3");
    const cards = await capture("hand");
    assert.deepEqual(new Set(cards.filter(card => card.hand).map(card => card.ranks[0])), new Set(labels));
    assert.equal(await page.locator(".bottom-cards .playing-card:not(.playing-card--back)").count(), 3);
    assert.ok(await page.locator(".play-area .playing-card").count() > 0);
    await page.getByRole("button", { name: "提示", exact: true }).click();
    await page.locator('.hand [aria-pressed="true"]').first().waitFor();
    assert.ok(await page.getByRole("button", { name: "出牌", exact: true }).isEnabled());
    await capture("hint");
    await page.getByRole("button", { name: "记牌器", exact: true }).click();
    await page.locator(".counter-drawer").waitFor();
    const ranks = await page.locator(".counter-cell__rank").allTextContents();
    assert.equal(ranks.length, labels.length);
    assert.deepEqual(new Set(ranks), new Set(labels));
    await capture("counter");
    await page.getByRole("button", { name: "关闭记牌器" }).click();
    await open("settled");
    await page.locator(".result-modal").waitFor();
    await capture("result");
    console.log(`${width}x${height} · 15 ranks, backs, bottom, last play, hint, counter, settlement OK`);
  }
  assert.deepEqual(errors, []);
  console.log(`No console or page errors · ${directory}`);
} finally {
  await browser.close();
}
