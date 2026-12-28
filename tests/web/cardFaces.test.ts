import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createDeck } from "@shared/cards";
import { Card } from "../../web/src/components/Card";
import { cardLabel, rankLabel } from "../../web/src/lib/format";

const labels = ["3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A", "2", "小王", "大王"];
const suits = { S: "黑桃", H: "红桃", D: "方块", C: "梅花", J: "" };
const deck = createDeck(1);

describe("card faces", () => {
  it("uses the same ranks for corners, face centers, counter labels and accessible names", () => {
    for (const card of deck) {
      const rank = labels[card.rank - 3];
      const name = suits[card.suit] + rank;
      expect(rankLabel(card.rank)).toBe(rank);
      expect(cardLabel(card)).toBe(name);
      const html = renderToStaticMarkup(createElement(Card, { card }));
      expect(html).toContain(`aria-label="${name}"`);
      expect(html.split(`<b>${rank}</b>`)).toHaveLength(3);
      if (["J", "Q", "K"].includes(rank)) {
        expect(html).toContain(`playing-card__center--face"><span>${rank}</span>`);
      }
    }
  });

  it.each([{}, { small: true }, { mini: true }])("renders distinct vector jokers at size %o", size => {
    const artwork = deck.filter(card => card.suit === "J").map(card => {
      const html = renderToStaticMarkup(createElement(Card, { card, ...size }));
      expect(html).toContain(card.rank === 17 ? "playing-card--red" : "playing-card--black");
      expect(html).toContain("playing-card__center--joker");
      expect(html).not.toMatch(/<image|<img|[★☆]|playing-card__suit/);
      const svg = html.match(/<svg\b.*?<\/svg>/s)?.[0];
      expect(svg).toContain('aria-hidden="true"');
      expect(svg).toContain("viewBox=");
      expect(svg).toContain("<path");
      return svg;
    });
    expect(artwork).toHaveLength(2);
    expect(artwork[0]).not.toBe(artwork[1]);
  });

  it("identifies jokers by rank even when the preview supplies a regular suit", () => {
    for (const card of deck.filter(card => card.suit === "J")) {
      const suit = card.rank === 17 ? "S" : "H";
      const html = renderToStaticMarkup(createElement(Card, { card: { ...card, suit } }));
      expect(html).toContain(card.rank === 17 ? 'aria-label="大王"' : 'aria-label="小王"');
      expect(html).toContain(card.rank === 17 ? "playing-card--red" : "playing-card--black");
      expect(html).not.toMatch(/[♠♥]|playing-card__suit/);
    }
  });

  it("keeps the face and artwork off hidden cards", () => {
    const card = deck.find(item => item.rank === 17);
    const html = renderToStaticMarkup(createElement(Card, { card, faceDown: true, mini: true }));
    expect(html).toContain('aria-label="牌背"');
    expect(html).toContain("playing-card__back-seal");
    expect(html).not.toMatch(/大王|<svg|playing-card__corner/);
  });
});
