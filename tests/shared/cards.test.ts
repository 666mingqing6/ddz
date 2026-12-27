import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createDeck, groupByRank, randomInt, shuffle, sortCards, takeCards } from "../../shared/cards";
import { VARIANTS } from "../../shared/types";

describe("cards", () => {
  it.each([1, 2])("builds %i complete deck(s) with unique ids", (decks) => {
    const cards = createDeck(decks);
    expect(cards).toHaveLength(54 * decks);
    expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length);
    for (let deck = 0; deck < decks; deck++) {
      const groups = groupByRank(cards.filter((c) => c.id.endsWith(`-${deck}`)));
      expect(groups.size).toBe(15);
      for (let rank = 3; rank <= 17; rank++) {
        const suits = rank <= 15 ? ["S", "H", "C", "D"] : ["J"];
        expect(groups.get(rank)).toEqual(suits.map((suit) => ({ id: `${suit}${rank}-${deck}`, rank, suit })));
      }
    }
    for (const variant of Object.values(VARIANTS).filter((v) => v.decks === decks)) {
      expect(variant.players * variant.handSize + variant.bottom).toBe(cards.length);
    }
  });

  it("sorts by descending rank then suit and deck, without changing the hand", () => {
    const hand = createDeck(2).filter((c) => c.rank === 14 || c.rank === 17).reverse();
    const before = hand.slice();
    expect(sortCards(hand).map((c) => c.id)).toEqual([
      "J17-0", "J17-1", "S14-0", "S14-1", "H14-0", "H14-1", "C14-0", "C14-1", "D14-0", "D14-1"
    ]);
    expect(hand).toEqual(before);
  });

  it("takes only distinct owned ids, in hand order", () => {
    const hand = createDeck().slice(0, 3);
    const [a, b, c] = hand;
    expect(takeCards(hand, [c.id, a.id])).toEqual({ picked: [a, c], rest: [b] });
    expect(takeCards(hand, [a.id, a.id])).toBeNull();
    expect(takeCards(hand, [a.id, "missing"])).toBeNull();
    expect(hand).toEqual([a, b, c]);
  });
});

describe("randomInt and shuffle", () => {
  it.each([-1, 0, 0.5, NaN, Infinity, 2 ** 32 + 1])("rejects invalid bound %s", (bound) => {
    expect(() => randomInt(bound)).toThrow(RangeError);
  });

  it("retries a draw at the rejection boundary and accepts the full uint32 range", () => {
    const draws = [0xffffffff, 0xfffffffe, 0xffffffff];
    vi.stubGlobal("crypto", {
      getRandomValues(buf: Uint32Array) {
        if (!draws.length) throw new Error("unexpected draw");
        buf[0] = draws.shift()!;
        return buf;
      }
    });
    try {
      expect(randomInt(3)).toBe(2);
      expect(randomInt(2 ** 32)).toBe(0xffffffff);
      expect(draws).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("preserves the input and its multiset, including duplicates and empty hands", () => {
    for (const hand of [[], [4], [1, 2, 1, 3, 3, 3]]) {
      const before = hand.slice();
      const result = shuffle(hand);
      expect(hand).toEqual(before);
      expect(result).not.toBe(hand);
      expect(result.sort()).toEqual(before.sort());
    }
    const deck = createDeck(2);
    expect(sortCards(shuffle(deck))).toEqual(sortCards(deck));
    expect(deck).toEqual(createDeck(2));
  });

  it("keeps the fractional random callback and draws once per swap", () => {
    const rand = vi.fn(() => 0);
    expect(shuffle([1, 2, 3, 4], rand)).toEqual([2, 3, 4, 1]);
    expect(rand).toHaveBeenCalledTimes(3);
    expect(shuffle([1, 2, 3], () => 0.999)).toEqual([1, 2, 3]);
  });

  it("uses no weak random fallback", () => {
    const source = readFileSync(new URL("../../shared/cards.ts", import.meta.url), "utf8");
    expect(source).not.toContain("Math.random");
  });

  it("distributes all 54 cards uniformly at every position over 20,000 shuffles", () => {
    const deck = createDeck();
    const index = new Map(deck.map((card, i) => [card, i]));
    const counts = deck.map(() => new Uint32Array(deck.length));
    const trials = 20_000;
    for (let trial = 0; trial < trials; trial++) {
      const dealt = shuffle(deck);
      for (let pos = 0; pos < deck.length; pos++) counts[pos][index.get(dealt[pos])!]++;
    }

    const expected = trials / deck.length;
    for (const [pos, row] of counts.entries()) {
      expect(row.reduce((a, b) => a + b, 0)).toBe(trials);
      const chi2 = row.reduce((sum, count) => sum + (count - expected) ** 2 / expected, 0);
      // df = 53. P(X >= 115) ≈ 1.77e-6, so across 54 positions the
      // Bonferroni bound on a false alarm is below 0.0001 per run.
      expect(chi2, `position ${pos}`).toBeLessThan(115);
    }
  }, 30_000);
});
