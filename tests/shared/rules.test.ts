import { describe, expect, it } from "vitest";
import { createDeck } from "../../shared/cards";
import { canBeat, detectCombo, isBomb } from "../../shared/rules";
import type { Card, Combo, ComboType } from "../../shared/types";

// Draw distinct physical cards, preserving the requested play order.
function cards(ranks: number[], decks: 1 | 2 = 1): Card[] {
  const deck = createDeck(decks);
  return ranks.map((rank) => {
    const index = deck.findIndex((card) => card.rank === rank);
    if (index < 0) throw new Error(`No more cards of rank ${rank} in ${decks} deck(s)`);
    return deck.splice(index, 1)[0];
  });
}

function play(ranks: number[], decks: 1 | 2 = 1): Combo {
  const combo = detectCombo(cards(ranks, decks));
  if (!combo) throw new Error(`Expected a legal play: ${ranks.join(" ")}`);
  return combo;
}

function expectStronger(weak: Combo, strong: Combo): void {
  expect(canBeat(weak, strong)).toBe(true);
  expect(canBeat(strong, weak)).toBe(false);
}

type OrdinaryType = Exclude<ComboType, "bomb" | "rocket" | "kingbomb">;
const ordinary: Record<OrdinaryType, { ranks: number[]; rank: number; len: number }> = {
  single: { ranks: [3], rank: 3, len: 1 },
  pair: { ranks: [4, 4], rank: 4, len: 1 },
  trio: { ranks: [5, 5, 5], rank: 5, len: 1 },
  trio1: { ranks: [3, 14, 3, 3], rank: 3, len: 1 },
  trio2: { ranks: [4, 4, 4, 9, 9], rank: 4, len: 1 },
  straight: { ranks: [7, 3, 6, 5, 4], rank: 7, len: 5 },
  pairStraight: { ranks: [3, 3, 4, 4, 5, 5], rank: 5, len: 3 },
  plane: { ranks: [3, 3, 3, 4, 4, 4], rank: 4, len: 2 },
  plane1: { ranks: [3, 3, 3, 4, 4, 4, 5, 5], rank: 4, len: 2 },
  plane2: { ranks: [3, 3, 3, 4, 4, 4, 6, 6, 8, 8], rank: 4, len: 2 },
  four2: { ranks: [6, 6, 6, 6, 9, 10], rank: 6, len: 1 },
  four2pair: { ranks: [6, 6, 6, 6, 9, 9, 10, 10], rank: 6, len: 1 }
};

describe("detectCombo", () => {
  it.each(Object.entries(ordinary))("recognizes %s and scores the core independently of its wings", (type, example) => {
    const { ranks, rank, len } = example;
    const combo = play(ranks);
    expect(combo).toEqual({ type, rank, len, size: ranks.length });
    expect(isBomb(combo)).toBe(false);
  });

  it.each([16, 17])("allows a lone joker of rank %i as a single", (rank) => {
    expect(detectCombo(cards([rank]))).toEqual({ type: "single", rank, len: 1, size: 1 });
  });

  it.each([5, 6, 7, 8, 9, 10, 11, 12])("accepts a %i-card straight ending at ace", (len) => {
    const ranks = Array.from({ length: len }, (_, i) => 14 - i);
    expect(play(ranks)).toEqual({ type: "straight", rank: 14, len, size: len });
  });

  it("allows aces at the top of pair and trio chains, and twos as wings", () => {
    expect(play([12, 12, 13, 13, 14, 14])).toEqual({ type: "pairStraight", rank: 14, len: 3, size: 6 });
    expect(play([13, 13, 13, 14, 14, 14])).toEqual({ type: "plane", rank: 14, len: 2, size: 6 });
    expect(play([13, 13, 13, 14, 14, 14, 6, 15])).toEqual({ type: "plane1", rank: 14, len: 2, size: 8 });
  });

  it("allows a quad to take a single pair as its two kickers", () => {
    expect(play([3, 3, 3, 3, 5, 5])).toEqual({ type: "four2", rank: 3, len: 1, size: 6 });
  });

  it("can take a quad from five matching cards for either four-with-wings play", () => {
    const hand = cards([3, 3, 3, 3, 3, 5, 5, 8, 8], 2);
    // Keep one 3 in hand and play the other four across the two decks.
    expect(detectCombo(hand.slice(1, 7))).toEqual({ type: "four2", rank: 3, len: 1, size: 6 });
    expect(detectCombo(hand.slice(1))).toEqual({ type: "four2pair", rank: 3, len: 1, size: 8 });
  });

  it.each([
    ["empty play", []],
    ["mismatched pair", [3, 4]],
    ["pair and a single", [3, 3, 4]],
    ["two pairs", [3, 3, 4, 4]],
    ["trio with two unrelated singles", [3, 3, 3, 4, 5]],
    ["short straight", [3, 4, 5, 6]],
    ["gapped straight", [3, 4, 5, 7, 8]],
    ["repeated straight rank", [3, 4, 5, 5, 6, 7]],
    ["straight ending at two", [11, 12, 13, 14, 15]],
    ["thirteen-card straight", [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]],
    ["joker in a straight", [10, 11, 12, 13, 16]],
    ["gapped consecutive pairs", [3, 3, 4, 4, 6, 6]],
    ["consecutive pairs ending at two", [13, 13, 14, 14, 15, 15]],
    ["gapped trios", [3, 3, 3, 5, 5, 5]],
    ["trio chain ending at two", [14, 14, 14, 15, 15, 15]],
    ["plane missing a single", [3, 3, 3, 4, 4, 4, 5]],
    ["gapped plane with singles", [3, 3, 3, 5, 5, 5, 6, 7]],
    ["plane with an incomplete second pair", [3, 3, 3, 4, 4, 4, 5, 5, 6, 7]],
    ["quad with one single", [4, 4, 4, 4, 6]],
    ["quad with one pair and two unrelated singles", [4, 4, 4, 4, 6, 6, 7, 8]]
  ] satisfies [string, number[]][])("rejects %s", (_, ranks) => {
    expect(detectCombo(cards(ranks))).toBeNull();
  });
});

describe("canBeat(previous, next)", () => {
  it.each(Object.entries(ordinary))("requires a strictly higher %s of the same shape", (type, { ranks }) => {
    const previous = play(ranks);
    const higher = play(ranks.map((rank) => rank + 1));
    expect(canBeat(null, previous)).toBe(true);
    expect(canBeat(previous, previous)).toBe(false);
    expectStronger(previous, higher);
    for (const [otherType, other] of Object.entries(ordinary)) {
      if (otherType !== type) expect(canBeat(previous, play(other.ranks)), otherType).toBe(false);
    }
  });

  it.each([
    ["straight", [4, 5, 6, 7, 8, 9]],
    ["pairStraight", [4, 4, 5, 5, 6, 6, 7, 7]],
    ["plane", [4, 4, 4, 5, 5, 5, 6, 6, 6]],
    ["plane1", [4, 4, 4, 5, 5, 5, 6, 6, 6, 7, 8, 9]],
    ["plane2", [4, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 8, 8, 9, 9]]
  ] satisfies [OrdinaryType, number[]][])("requires equal chain lengths for %s in both directions", (type, ranks) => {
    const shorter = ordinary[type].ranks;
    const longer = play(ranks);
    expect(longer.type).toBe(type);
    expect(canBeat(play(shorter), longer)).toBe(false);
    const higherShorter = play(shorter.map((rank) => rank + 3));
    expect(higherShorter.rank).toBeGreaterThan(longer.rank);
    expect(canBeat(longer, higherShorter)).toBe(false);
  });

  it("ignores wing strength when comparing equal trios", () => {
    expect(canBeat(play([6, 6, 6, 3]), play([6, 6, 6, 15]))).toBe(false);
  });
});

describe("bombs and jokers", () => {
  it("ranks a single-deck rocket above a quad and a quad above every ordinary type", () => {
    const bomb = play([3, 3, 3, 3]);
    const rocket = play([16, 17]);
    expect(rocket).toEqual({ type: "rocket", rank: 17, len: 1, size: 2 });
    for (const { ranks } of Object.values(ordinary)) {
      expectStronger(play(ranks), bomb);
      expectStronger(play(ranks), rocket);
    }
    expectStronger(bomb, rocket);
    expect(isBomb(null)).toBe(false);
    expect(isBomb(undefined)).toBe(false);
  });

  it("treats matched jokers as pairs above twos in a two-deck game", () => {
    const small = play([16, 16], 2);
    const big = play([17, 17], 2);
    expect(small).toEqual({ type: "pair", rank: 16, len: 1, size: 2 });
    expect(big).toEqual({ type: "pair", rank: 17, len: 1, size: 2 });
    expect(isBomb(small)).toBe(false);
    expect(isBomb(big)).toBe(false);
    expectStronger(play([15, 15]), small);
    expectStronger(small, big);
    expectStronger(big, play([3, 3, 3, 3]));
  });

  it.each([16, 17])("rejects three jokers with a pair of rank %i", (rank) => {
    expect(detectCombo(cards([16, 17, rank], 2))).toBeNull();
  });

  it("can split four jokers into two equal cross-deck rockets", () => {
    const [small0, big0, small1, big1] = cards([16, 17, 16, 17], 2);
    const first = detectCombo([small0, big1]);
    const second = detectCombo([small1, big0]);
    if (!first || !second) throw new Error("Both mixed pairs must be playable");
    expect(first).toEqual({ type: "rocket", rank: 17, len: 1, size: 2 });
    expect(second).toEqual(first);
    expect(canBeat(first, second)).toBe(false);
    expect(canBeat(second, first)).toBe(false);
  });

  it.each([4, 5, 6, 7, 8])("recognizes a %i-card bomb and breaks size ties by rank", (size) => {
    const low = play(Array(size).fill(5), 2);
    const high = play(Array(size).fill(8), 2);
    expect(low).toEqual({ type: "bomb", rank: 5, len: 1, size });
    expect(isBomb(low)).toBe(true);
    expect(canBeat(null, low)).toBe(true);
    expect(canBeat(low, low)).toBe(false);
    expectStronger(low, high);
    if (size > 4) expectStronger(play(Array(size - 1).fill(15), 2), low);
  });

  it("orders kingbomb > rocket > even eight twos, without ties beating each other", () => {
    const bomb = play(Array(8).fill(15), 2);
    const rocket = play([17, 16], 2);
    const kingbomb = play([17, 16, 16, 17], 2);
    expect(rocket).toEqual({ type: "rocket", rank: 17, len: 1, size: 2 });
    expect(kingbomb).toEqual({ type: "kingbomb", rank: 17, len: 1, size: 4 });
    for (const combo of [rocket, kingbomb]) {
      expect(isBomb(combo)).toBe(true);
      expect(canBeat(null, combo)).toBe(true);
      expect(canBeat(combo, combo)).toBe(false);
      expectStronger(bomb, combo);
    }
    expectStronger(rocket, kingbomb);
    for (const { ranks } of Object.values(ordinary)) expectStronger(play(ranks), kingbomb);
  });
});
