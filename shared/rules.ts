import type { Card, Combo, ComboType } from "./types";
import { RANK_BIG_JOKER, RANK_SMALL_JOKER, groupByRank } from "./cards";

/** The highest rank allowed in a chain. Twos and jokers never form chains. */
export const MAX_CHAIN_RANK = 14;

export function isConsecutive(ranks: number[]): boolean {
  if (ranks.length < 2) return true;
  for (let i = 1; i < ranks.length; i += 1) {
    if (ranks[i] !== ranks[i - 1] + 1) return false;
  }
  return true;
}

type PlaneType = "plane" | "plane1" | "plane2";

/**
 * Find a consecutive run of trios and verify that the remaining cards can be
 * used as the requested wings. The input map contains the exact cards selected
 * by the player, so a four/five-of-a-kind may contribute three cards to the
 * core and its remaining cards to the wings.
 */
export function makePlane(
  counts: Map<number, number>,
  total: number,
  trioCount: number,
  wingPerTrio: 0 | 1 | 2
): Combo | null {
  if (trioCount < 2) return null;
  const ranks = [...counts.keys()].sort((a, b) => a - b);
  const candidates = ranks.filter((rank) => rank <= MAX_CHAIN_RANK && (counts.get(rank) ?? 0) >= 3);
  for (let start = 0; start + trioCount <= candidates.length; start += 1) {
    const sequence = candidates.slice(start, start + trioCount);
    if (!isConsecutive(sequence)) continue;

    const rest = new Map<number, number>();
    let restTotal = 0;
    for (const rank of ranks) {
      const left = (counts.get(rank) ?? 0) - (sequence.includes(rank) ? 3 : 0);
      if (left < 0) {
        restTotal = -1;
        break;
      }
      if (left > 0) rest.set(rank, left);
      restTotal += left;
    }
    if (restTotal !== trioCount * wingPerTrio) continue;
    if (wingPerTrio === 2) {
      let pairCards = 0;
      let valid = true;
      for (const count of rest.values()) {
        if (count % 2 !== 0) {
          valid = false;
          break;
        }
        pairCards += count / 2;
      }
      if (!valid || pairCards !== trioCount) continue;
    }
    const type: PlaneType = wingPerTrio === 0 ? "plane" : wingPerTrio === 1 ? "plane1" : "plane2";
    return { type, rank: sequence[sequence.length - 1], len: trioCount, size: total };
  }
  return null;
}

function combo(type: ComboType, rank: number, len: number, size: number): Combo {
  return { type, rank, len, size };
}

function countMap(cards: Card[]): Map<number, number> {
  const result = new Map<number, number>();
  for (const [rank, group] of groupByRank(cards)) result.set(rank, group.length);
  return result;
}

function isExactJokerSet(counts: Map<number, number>, size: number): boolean {
  return [...counts.keys()].every((rank) => rank === RANK_SMALL_JOKER || rank === RANK_BIG_JOKER) && size > 0;
}

/** Return the legal牌型 for an exact selected set of cards, or null. */
export function detectCombo(cards: Card[]): Combo | null {
  const size = cards.length;
  if (size === 0) return null;
  if (size === 1) return combo("single", cards[0].rank, 1, 1);
  const counts = countMap(cards);
  const ranks = [...counts.keys()].sort((a, b) => a - b);
  const distinct = ranks.length;
  const highest = ranks[ranks.length - 1];

  // Jokers have special combinations. Three jokers, mixed joker groups, and
  // any joker used in a non-joker combination are illegal.
  if (isExactJokerSet(counts, size)) {
    const small = counts.get(RANK_SMALL_JOKER) ?? 0;
    const big = counts.get(RANK_BIG_JOKER) ?? 0;
    if (small === 2 && big === 2 && size === 4) return combo("kingbomb", RANK_BIG_JOKER, 1, 4);
    if (small === 1 && big === 1 && size === 2) return combo("rocket", RANK_BIG_JOKER, 1, 2);
    if (size === 2 && (small === 2 || big === 2)) return combo("pair", highest, 1, 2);
    return null;
  }
  if (ranks.some((rank) => rank >= RANK_SMALL_JOKER)) return null;

  if (distinct === 1) {
    const count = counts.get(ranks[0])!;
    if (count === 2) return combo("pair", ranks[0], 1, 2);
    if (count === 3) return combo("trio", ranks[0], 1, 3);
    if (count >= 4) return combo("bomb", ranks[0], 1, size);
  }

  const hasCount = (expected: number) => ranks.every((rank) => counts.get(rank) === expected);

  if (size === 4) {
    const trio = ranks.find((rank) => (counts.get(rank) ?? 0) >= 3 && size - 3 === 1);
    if (trio !== undefined) return combo("trio1", trio, 1, size);
  }
  if (size === 5) {
    const trio = ranks.find((rank) => (counts.get(rank) ?? 0) >= 3 && ranks.some((other) => other !== rank && (counts.get(other) ?? 0) >= 2));
    if (trio !== undefined) return combo("trio2", trio, 1, size);
  }

  if (size >= 5 && size <= 12 && distinct === size && highest <= MAX_CHAIN_RANK && isConsecutive(ranks)) {
    return combo("straight", highest, size, size);
  }
  if (size >= 6 && size % 2 === 0 && distinct === size / 2 && hasCount(2) && highest <= MAX_CHAIN_RANK && isConsecutive(ranks)) {
    return combo("pairStraight", highest, distinct, size);
  }
  if (size >= 6 && size % 3 === 0 && distinct === size / 3 && hasCount(3) && highest <= MAX_CHAIN_RANK && isConsecutive(ranks)) {
    return combo("plane", highest, distinct, size);
  }

  if (size === 6) {
    const quad = ranks.find((rank) => (counts.get(rank) ?? 0) >= 4);
    if (quad !== undefined) return combo("four2", quad, 1, size);
  }
  if (size === 8) {
    const quad = ranks.find((rank) => (counts.get(rank) ?? 0) >= 4);
    if (quad !== undefined) {
      let pairCount = 0;
      let valid = true;
      for (const rank of ranks) {
        if (rank === quad) continue;
        const count = counts.get(rank)!;
        if (count % 2 !== 0) {
          valid = false;
          break;
        }
        pairCount += count / 2;
      }
      if (valid && pairCount === 2) return combo("four2pair", quad, 1, size);
    }
  }

  if (size >= 8 && size % 4 === 0) {
    const plane = makePlane(counts, size, size / 4, 1);
    if (plane) return plane;
  }
  if (size >= 10 && size % 5 === 0) {
    const plane = makePlane(counts, size, size / 5, 2);
    if (plane) return plane;
  }
  return null;
}

/** Whether a combo doubles the multiplier and receives bomb effects. */
export function isBomb(value: Combo | null | undefined): boolean {
  return value?.type === "bomb" || value?.type === "rocket" || value?.type === "kingbomb";
}

/** Compare a candidate combo against the current table combo. */
export function canBeat(previous: Combo | null, next: Combo): boolean {
  if (!previous) return true;
  if (previous.type === "kingbomb") return false;
  if (next.type === "kingbomb") return true;
  if (previous.type === "rocket") return false;
  if (next.type === "rocket") return true;

  const previousBomb = previous.type === "bomb";
  const nextBomb = next.type === "bomb";
  if (nextBomb && !previousBomb) return true;
  if (previousBomb && !nextBomb) return false;
  if (nextBomb && previousBomb) {
    if (next.size !== previous.size) return next.size > previous.size;
    return next.rank > previous.rank;
  }
  if (next.type !== previous.type || next.len !== previous.len) return false;
  return next.rank > previous.rank;
}
