import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createDeck, sortCards } from "@shared/cards";
import { detectCombo } from "@shared/rules";
import { VARIANTS } from "@shared/types";
import { BottomCards } from "../../web/src/components/BottomCards";
import { PlayArea } from "../../web/src/components/PlayArea";
import { cardLabel } from "../../web/src/lib/format";

const deck = createDeck();
const names = (markup: string) => Array.from(markup.matchAll(/class="playing-card [^"]*"[^>]*aria-label="([^"]+)"/g), match => match[1]);

describe("bottom cards", () => {
  it("renders only three anonymous backs before the reveal, even with face data", () => {
    const cards = deck.slice(-VARIANTS[2].bottom);
    const html = renderToStaticMarkup(createElement(BottomCards, { cards, total: cards.length, revealed: false }));
    expect(names(html)).toEqual(["牌背", "牌背", "牌背"]);
    expect(html).not.toMatch(/<button|<dialog|playing-card__corner|大王|小王/);
  });

  it.each([2, 3, 4])("keeps three thumbnails and offers the full list only when needed for %i players", players => {
    const total = VARIANTS[players].bottom;
    const cards = deck.slice(-total);
    const html = renderToStaticMarkup(createElement(BottomCards, { cards, total, revealed: true }));
    expect(names(html)).toEqual(cards.slice(0, 3).map(cardLabel));
    expect(html).toContain(`${total} 张`);
    expect(html.includes('aria-haspopup="dialog"')).toBe(total > 3);
    expect(html.includes("全部")).toBe(total > 3);
  });
});

describe("last play", () => {
  it("leaves an empty table without a label", () => {
    const html = renderToStaticMarkup(createElement(PlayArea, { lastPlay: null, mySeat: 0, seatCount: 3, comboText: "" }));
    expect(html).not.toContain("play-area__slot");
  });

  it.each([
    ["S", 12], ["SH", 7], ["SH", 12], ["SHC", 12]
  ] as const)("shows every card, including repeated ranks, in a %s chain of length %i", (suits, length) => {
    const cards = sortCards(deck.filter(card => suits.includes(card.suit) && card.rank < 3 + length));
    const combo = detectCombo(cards)!;
    expect(combo).toBeTruthy();
    const html = renderToStaticMarkup(createElement(PlayArea, {
      lastPlay: { cards, combo, seat: 1 }, mySeat: 0, seatCount: 2, comboText: "上一手 · 牌友"
    }));
    expect(names(html)).toEqual(cards.map(cardLabel));
    expect(html).toContain("上一手 · 牌友");
    expect(html).toContain(`${cards.length} 张`);
  });
});
