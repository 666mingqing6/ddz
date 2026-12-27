import { groupByRank, RANK_BIG_JOKER, RANK_SMALL_JOKER } from "./cards";
import { groupsOf } from "./hints";
import { detectCombo, isBomb, MAX_CHAIN_RANK } from "./rules";
import type { Card, Combo } from "./types";

/** Control points, with extra weight for combinations that can retake the lead. */
export function controlCards(hand: Card[]): number {
  const groups = groupByRank(hand);
  let points = 0;
  for (const [rank, cards] of groups) {
    points += Math.max(0, rank - 13) * cards.length;
    if (cards.length >= 4) points += 5 + (cards.length - 4);
  }
  return points + 3 * Math.min(groups.get(16)?.length ?? 0, groups.get(17)?.length ?? 0);
}

export interface Move {
  cards: Card[];
  combo: Combo;
  /** Cost of breaking sets or spending controls on wings. */
  cost: number;
  breaksBomb: boolean;
  key: number;
  ranks: number[];
  used: number[];
}

/**
 * One physical representative per rank multiset. Enumerating every choice of
 * suits for both a core and its wings is expensive with 33 or 37 cards.
 * The shared detector is authoritative, including for ambiguous planes.
 */
export function decompose(hand: Card[]) {
  const groups = groupsOf(hand);
  const byRank: Card[][] = Array.from({ length: 18 }, () => []);
  const counts = Array<number>(18).fill(0);
  const stride = Array<number>(18).fill(0);
  // Mixed radix: each rank's digit ranges from zero to its initial count.
  // Every legal subhand has a unique, exactly representable integer key.
  let range = 1;
  for (const { rank, cards } of groups) {
    byRank[rank] = cards;
    counts[rank] = cards.length;
    stride[rank] = range;
    range *= cards.length + 1;
  }
  const moves: Move[] = [];
  const keys = new Set<number>();
  const rocket = Math.min(counts[16], counts[17]);

  function add(cards: Card[]) {
    let key = 0;
    for (const card of cards) key += stride[card.rank];
    if (keys.has(key)) return;
    const combo = detectCombo(cards);
    if (!combo) return;
    keys.add(key);
    const used = Array<number>(18).fill(0);
    const ranks: number[] = [];
    for (const { rank } of cards) {
      if (used[rank] === 0) ranks.push(rank);
      used[rank]++;
    }
    let cost = 0;
    let breaksBomb = !isBomb(combo) && Math.min(counts[16] - used[16], counts[17] - used[17]) < rocket;
    for (const rank of ranks) {
      const rest = counts[rank] - used[rank];
      if (counts[rank] >= 4 && rest < 4 && combo.type !== "bomb") breaksBomb = true;
      if (rest > 0 && rest < 4) cost += counts[rank] === 2 ? 4 : 6;
      if (!isBomb(combo) && rank > 13 && (rank > combo.rank || rank <= combo.rank - combo.len)) {
        cost += (rank - 13) * used[rank] * 3;
      }
    }
    if (breaksBomb) cost += 24;
    moves.push({ cards, combo, key, ranks, used, cost, breaksBomb });
  }

  // Attach singles or pairs without reusing any physical card. For large
  // hands sample low, loose kickers first and bound the work per core.
  function attach(core: Card[], amount: number, width: 1 | 2) {
    if (core.length + amount * width > hand.length) return;
    const offset = Array<number>(18).fill(0);
    for (const card of core) offset[card.rank]++;
    const options = groups.map(g => g.rank)
      .filter(r => r < RANK_SMALL_JOKER && counts[r] - offset[r] >= width)
      .sort((a, b) => counts[a] - counts[b] || a - b);
    const picked = core.slice();
    let budget = hand.length <= 20 ? 256 : 12;
    function visit(start: number, left: number) {
      if (!left) {
        add(picked.slice());
        budget--;
        return;
      }
      for (let i = start; i < options.length && budget > 0; i++) {
        const r = options[i];
        if (offset[r] + width > counts[r]) continue;
        for (let j = 0; j < width; j++) picked.push(byRank[r][offset[r]++]);
        visit(i, left - 1);
        offset[r] -= width;
        picked.length -= width;
      }
    }
    visit(0, amount);
  }

  for (const { rank, cards } of groups) {
    for (let n = 1; n <= cards.length; n++) add(cards.slice(0, n));
    if (cards.length >= 3) {
      attach(cards.slice(0, 3), 1, 1);
      attach(cards.slice(0, 3), 1, 2);
    }
    if (cards.length >= 4) {
      attach(cards.slice(0, 4), 2, 1);
      attach(cards.slice(0, 4), 2, 2);
    }
    for (const width of [1, 2, 3]) {
      const chain: Card[] = [];
      for (let r = rank; r <= MAX_CHAIN_RANK && counts[r] >= width; r++) {
        chain.push(...byRank[r].slice(0, width));
        const length = r - rank + 1;
        if (length < [0, 5, 3, 2][width]) continue;
        add(chain.slice());
        if (width === 3) {
          attach(chain, length, 1);
          attach(chain, length, 2);
        }
      }
    }
  }
  if (rocket) {
    add([byRank[RANK_SMALL_JOKER][0], byRank[RANK_BIG_JOKER][0]]);
    if (rocket === 2) add([...byRank[16], ...byRank[17]]);
  }

  // Cover a constrained rank first. This removes permutations of the same
  // partition. Subproblems are shared across all possible first plays.
  moves.sort((a, b) => b.cards.length - a.cards.length || a.cost - b.cost || a.combo.rank - b.combo.rank);
  const containing: Move[][] = Array.from({ length: 18 }, () => []);
  for (const move of moves) for (const rank of move.ranks) containing[rank].push(move);
  const order = groups.map(g => g.rank).sort((a, b) => containing[a].length - containing[b].length);
  const memo = new Map<number, number>();
  let budget = hand.length <= 20 ? 12000 : 1200;
  function fits(move: Move): boolean {
    for (const r of move.ranks) if (move.used[r] > counts[r]) return false;
    return true;
  }
  function adjust(move: Move, sign: number) {
    for (const r of move.ranks) counts[r] += sign * move.used[r];
  }
  function solve(key: number): number {
    if (!key) return 0;
    if (keys.has(key)) return 1;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    const pivot = order.find(r => counts[r] > 0)!;
    let best = Infinity;
    for (const move of containing[pivot]) {
      if (!fits(move)) continue;
      adjust(move, -1);
      budget--;
      best = Math.min(best, 1 + solve(key - move.key));
      adjust(move, 1);
      // Once the budget runs out, keep a greedy legal cover as an upper bound.
      if (best === 2 || budget <= 0) break;
    }
    memo.set(key, best);
    return best;
  }
  function remainingHands(move?: Move): number {
    if (!move) return solve(range - 1);
    adjust(move, -1);
    const result = solve(range - 1 - move.key);
    adjust(move, 1);
    return result;
  }
  function leavesOne(move: Move): boolean {
    if (keys.has(range - 1 - move.key)) return true;
    // On large hands a valid complement might have fallen outside the
    // sampled wing choices. Test that exact remainder before ruling it out.
    return hand.length > 20 && !!detectCombo(hand.filter(c => !move.cards.includes(c)));
  }
  return { moves, remainingHands, leavesOne };
}

/** Minimum number of plays, bounded by a feasible partition for large hands. */
export function minHands(hand: Card[]): number {
  if (detectCombo(hand)) return 1;
  return decompose(hand).remainingHands();
}
