import type { Card } from "./types";

export const RANK_SMALL_JOKER = 16;
export const RANK_BIG_JOKER = 17;

export const SUIT_ORDER: Record<Card["suit"], number> = {
  S: 0,
  H: 1,
  C: 2,
  D: 3,
  J: 4
};

/** Return a uniformly distributed integer in [0, maxExclusive). */
export function randomInt(maxExclusive: number): number {
  // A single 32-bit draw cannot cover a larger range.
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > 0x100000000) {
    throw new RangeError("maxExclusive");
  }
  const buffer = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0] < limit) {
      return buffer[0] % maxExclusive;
    }
  }
}

export function createDeck(decks = 1): Card[] {
  const cards: Card[] = [];
  for (let deck = 0; deck < decks; deck += 1) {
    for (const suit of ["S", "H", "C", "D"] as const) {
      for (let rank = 3; rank <= 15; rank += 1) {
        cards.push({ id: `${suit}${rank}-${deck}`, rank, suit });
      }
    }
    cards.push({ id: `J${RANK_SMALL_JOKER}-${deck}`, rank: RANK_SMALL_JOKER, suit: "J" });
    cards.push({ id: `J${RANK_BIG_JOKER}-${deck}`, rank: RANK_BIG_JOKER, suit: "J" });
  }
  return cards;
}

/**
 * Fisher-Yates shuffle. The input is never mutated. A custom random function
 * keeps the old test hook, where it returns a fraction in [0, 1).
 */
export function shuffle<T>(arr: T[], rand?: () => number): T[] {
  const result = arr.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = rand ? Math.floor(rand() * (i + 1)) : randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function sortCards(cards: Card[]): Card[] {
  return cards.slice().sort((a, b) => {
    if (a.rank !== b.rank) return b.rank - a.rank;
    if (a.suit !== b.suit) return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    return a.id.localeCompare(b.id);
  });
}

export function groupByRank(cards: Card[]): Map<number, Card[]> {
  const groups = new Map<number, Card[]>();
  for (const card of cards) {
    const group = groups.get(card.rank);
    if (group) group.push(card);
    else groups.set(card.rank, [card]);
  }
  return groups;
}

export function takeCards(hand: Card[], ids: string[]): { rest: Card[]; picked: Card[] } | null {
  const wanted = new Set(ids);
  if (wanted.size !== ids.length) return null;
  const picked: Card[] = [];
  const rest: Card[] = [];
  for (const card of hand) {
    if (wanted.has(card.id)) picked.push(card);
    else rest.push(card);
  }
  return picked.length === ids.length ? { rest, picked } : null;
}
