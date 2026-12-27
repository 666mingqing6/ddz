import { describe, expect, it } from "vitest";
import { createDeck, groupByRank, takeCards } from "../../shared/cards";
import { enumerateCombos, findBeats, suggestPlay } from "../../shared/hints";
import { canBeat, detectCombo } from "../../shared/rules";
import type { Card, Combo, ComboType } from "../../shared/types";

function cards(...ranks: number[]): Card[] {
  const groups = groupByRank(createDeck(2));
  return ranks.map((rank) => {
    const card = groups.get(rank)?.shift();
    if (!card) throw new Error(`No card left for rank ${rank}`);
    return card;
  });
}

function combo(play: Card[]): Combo {
  const result = detectCombo(play);
  if (!result) throw new Error(`Invalid play: ${key(play)}`);
  return result;
}

function key(play: Card[]): string {
  return play.map((card) => card.id).sort().join(",");
}

function expectPlayable(hand: Card[], plays: Card[][]): void {
  expect(new Set(plays.map(key)).size).toBe(plays.length);
  for (const play of plays) {
    expect(takeCards(hand, play.map((card) => card.id)), key(play)).not.toBeNull();
    expect(detectCombo(play), key(play)).not.toBeNull();
  }
}

describe("enumerateCombos", () => {
  it.each([
    ["four2", [3, 3, 3, 3, 5, 5]],
    ["plane1", [3, 3, 3, 4, 4, 4, 5, 5]],
    ["four2pair", [3, 3, 3, 3, 5, 5, 8, 8]],
    ["plane2", [3, 3, 3, 4, 4, 4, 5, 5, 8, 8]],
    ["pairStraight", [3, 3, 4, 4, 5, 5]],
    ["plane", [3, 3, 3, 4, 4, 4]],
    ["trio1", [3, 3, 3, 5]],
    ["trio2", [3, 3, 3, 5, 5]]
  ] satisfies [ComboType, number[]][])("finds the exact %s once among extra cards", (type, ranks) => {
    const target = cards(...ranks);
    const hand = [...target, ...cards(9, 12)].reverse();
    const matches = enumerateCombos(hand).filter((play) => key(play) === key(target));
    expect(matches).toHaveLength(1);
    expect(combo(matches[0]).type).toBe(type);
  });

  it.each([4, 5, 6, 7, 8])("enumerates every available bomb size from %i eights", (count) => {
    const hand = createDeck(2).filter((card) => card.rank === 8).slice(0, count);
    const plays = enumerateCombos(hand);
    expectPlayable(hand, plays);
    const bombs = plays.map(combo).filter((c) => c.type === "bomb");
    const sizes = [...new Set(bombs.map((c) => c.size))].sort();
    expect(sizes).toEqual([4, 5, 6, 7, 8].filter((size) => size <= count));
    expect(bombs.filter((c) => c.size === count)).toEqual([{ type: "bomb", rank: 8, len: 1, size: count }]);
  });

  it.each([1, 2])("preserves every distinct legal joker selection with %i deck(s)", (decks) => {
    const hand = createDeck(decks).filter((card) => card.suit === "J");
    const plays = enumerateCombos(hand);
    expectPlayable(hand, plays);
    const combos = plays.map(combo);
    expect(combos.filter((c) => c.type === "single")).toHaveLength(2 * decks);
    expect(combos.filter((c) => c.type === "pair").map((c) => c.rank).sort()).toEqual(decks === 2 ? [16, 17] : []);
    // Every small joker can pair with every big joker, including across decks.
    expect(combos.filter((c) => c.type === "rocket")).toHaveLength(decks * decks);
    expect(combos.filter((c) => c.type === "kingbomb")).toHaveLength(decks === 2 ? 1 : 0);
    expect(plays.some((play) => play.length === 3)).toBe(false);
  });

  it.each([
    ["quad", [3, 3, 3, 3, 7, 7, 7]],
    ["plane", [3, 3, 3, 4, 4, 4, 7, 7, 7]]
  ] satisfies [string, number[]][])("never reuses a card to make two pairs for a %s", (_, ranks) => {
    const hand = cards(...ranks);
    const plays = enumerateCombos(hand);
    expectPlayable(hand, plays);
    expect(plays.some((play) => play.length > hand.length)).toBe(false);
  });
});

describe("findBeats and suggestPlay", () => {
  it("prefers the lowest winning straight over shorter bombs, then sorts bombs by size", () => {
    const hand = cards(17, 9, 8, 7, 6, 5, 4, 3, 3, 3, 3, 16);
    const previous = combo(cards(3, 4, 5, 6, 7));
    const answers = findBeats(hand, previous);
    expectPlayable(hand, answers);
    for (const answer of answers) expect(canBeat(previous, combo(answer))).toBe(true);
    expect(answers.map(combo)).toEqual([
      { type: "straight", rank: 8, len: 5, size: 5 },
      { type: "straight", rank: 9, len: 5, size: 5 },
      { type: "rocket", rank: 17, len: 1, size: 2 },
      { type: "bomb", rank: 3, len: 1, size: 4 }
    ]);
    expect(suggestPlay(hand, previous)).toEqual(answers[0]);
  });

  it("beats four twos with five or six eights and suggests five first", () => {
    const hand = cards(8, 8, 8, 8, 8, 8);
    const previous = combo(cards(15, 15, 15, 15));
    const answers = findBeats(hand, previous);
    expectPlayable(hand, answers);
    for (const answer of answers) expect(canBeat(previous, combo(answer))).toBe(true);
    expect(answers.map((answer) => answer.length)).toEqual([5, 5, 5, 5, 5, 5, 6]);
    expect(suggestPlay(hand, previous)).toEqual(answers[0]);
  });

  it("leads with the lowest single without reordering the hand", () => {
    const hand = cards(17, 9, 4, 9, 6);
    const before = hand.slice();
    expect(suggestPlay(hand, null)).toEqual([hand[2]]);
    expect(hand).toEqual(before);
  });

  it("returns no suggestion for an empty hand or when no play wins", () => {
    const previous = combo(cards(16, 16, 17, 17));
    const hand = cards(5, 5, 5, 5, 5);
    expect(findBeats(hand, previous)).toEqual([]);
    expect(suggestPlay(hand, previous)).toBeNull();
    expect(findBeats([], null)).toEqual([]);
    expect(suggestPlay([], null)).toBeNull();
  });
});
