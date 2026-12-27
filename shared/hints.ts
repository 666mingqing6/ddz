import type { Card, Combo } from "./types";
import { sortCards } from "./cards";
import { canBeat, detectCombo, isBomb } from "./rules";

export interface CardGroup {
  rank: number;
  cards: Card[];
}

export function groupsOf(hand: Card[]): CardGroup[] {
  const groups = new Map<number, Card[]>();
  for (const card of sortCards(hand)) {
    const group = groups.get(card.rank);
    if (group) group.push(card);
    else groups.set(card.rank, [card]);
  }
  return [...groups.entries()]
    .map(([rank, cards]) => ({ rank, cards }))
    .sort((a, b) => a.rank - b.rank);
}

function combinations<T>(items: T[], size: number, limit = 2048): T[][] {
  if (size < 0 || size > items.length || limit <= 0) return [];
  if (size === 0) return [[]];
  const result: T[][] = [];
  const picked: T[] = [];
  const visit = (start: number) => {
    if (result.length >= limit) return;
    if (picked.length === size) {
      result.push(picked.slice());
      return;
    }
    const need = size - picked.length;
    for (let i = start; i <= items.length - need && result.length < limit; i += 1) {
      picked.push(items[i]);
      visit(i + 1);
      picked.pop();
    }
  };
  visit(0);
  return result;
}

function addSubsets(result: Card[][], cards: Card[], min: number, max: number): void {
  for (let size = min; size <= Math.min(max, cards.length); size += 1) {
    result.push(...combinations(cards, size, 512));
  }
}

/** Enumerate legal plays from a hand. The final validation also deduplicates. */
export function enumerateCombos(hand: Card[]): Card[][] {
  const result: Card[][] = [];
  const groups = groupsOf(hand);
  const byRank = new Map(groups.map((group) => [group.rank, group.cards]));

  // Singles, pairs, trios, and every available-size bomb. Taking combinations
  // instead of a fixed prefix preserves distinct two-deck joker/card choices.
  for (const group of groups) addSubsets(result, group.cards, 1, group.cards.length);

  // Trio with wings. Wings can come from another rank or from spare cards of a
  // core rank, which is why they are selected from the complete remainder.
  for (const group of groups) {
    if (group.cards.length < 3) continue;
    const core = group.cards.slice(0, 3);
    const remainder = hand.filter((card) => !core.some((picked) => picked.id === card.id));
    for (const wing of combinations(remainder, 1, 1024)) result.push([...core, ...wing]);
    for (const wing of combinations(remainder, 2, 1024)) result.push([...core, ...wing]);
  }

  // Straights and consecutive pairs.
  for (let length = 5; length <= 12; length += 1) {
    for (let start = 3; start + length - 1 <= 14; start += 1) {
      const cards: Card[] = [];
      let valid = true;
      for (let rank = start; rank < start + length; rank += 1) {
        const group = byRank.get(rank);
        if (!group) {
          valid = false;
          break;
        }
        cards.push(group[0]);
      }
      if (valid) result.push(cards);
    }
  }
  for (let length = 3; length <= 12; length += 1) {
    for (let start = 3; start + length - 1 <= 14; start += 1) {
      const cards: Card[] = [];
      let valid = true;
      for (let rank = start; rank < start + length; rank += 1) {
        const group = byRank.get(rank);
        if (!group || group.length < 2) {
          valid = false;
          break;
        }
        cards.push(group[0], group[1]);
      }
      if (valid) result.push(cards);
    }
  }

  // Plane cores and their single/pair wings. The core uses the first three
  // cards of each rank, while wing subsets are taken from all remaining cards,
  // including same-rank leftovers such as 333444 + 55.
  for (let length = 2; length <= 6; length += 1) {
    for (let start = 3; start + length - 1 <= 14; start += 1) {
      const core: Card[] = [];
      let valid = true;
      for (let rank = start; rank < start + length; rank += 1) {
        const group = byRank.get(rank);
        if (!group || group.length < 3) {
          valid = false;
          break;
        }
        core.push(...group.slice(0, 3));
      }
      if (!valid) continue;
      result.push(core);
      const remainder = hand.filter((card) => !core.some((picked) => picked.id === card.id));
      for (const wing of combinations(remainder, length, 2048)) result.push([...core, ...wing]);

      const pairGroups: Card[][] = [];
      for (const group of groups) {
        const pairs = combinations(group.cards, 2, 64);
        pairGroups.push(...pairs);
      }
      for (const wings of combinations(pairGroups, length, 512)) {
        const flat = wings.flat();
        if (flat.every((card) => !core.some((picked) => picked.id === card.id))) {
          result.push([...core, ...flat]);
        }
      }
    }
  }

  // Four with two singles, including a two-card same-rank wing, and four with
  // two pairs. A five-of-a-kind can contribute any four cards to the core.
  for (const group of groups) {
    if (group.cards.length < 4) continue;
    for (const quad of combinations(group.cards, 4, 64)) {
      const remainder = hand.filter((card) => !quad.some((picked) => picked.id === card.id));
      for (const wings of combinations(remainder, 2, 1024)) result.push([...quad, ...wings]);
      const pairGroups = groups
        .flatMap((other) => combinations(other.cards.filter((card) => !quad.some((picked) => picked.id === card.id)), 2, 32));
      for (const wings of combinations(pairGroups, 2, 1024)) result.push([...quad, ...wings.flat()]);
    }
  }

  const seen = new Set<string>();
  const valid: Card[][] = [];
  for (const cards of result) {
    const key = cards.map((card) => card.id).sort().join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    if (detectCombo(cards)) valid.push(cards);
  }
  return valid;
}

interface Candidate {
  cards: Card[];
  combo: Combo;
}

export function findBeats(hand: Card[], previous: Combo | null): Card[][] {
  const candidates: Candidate[] = [];
  for (const cards of enumerateCombos(hand)) {
    const combo = detectCombo(cards);
    if (combo && canBeat(previous, combo)) candidates.push({ cards, combo });
  }
  candidates.sort((a, b) => {
    const bombOrder = Number(isBomb(a.combo)) - Number(isBomb(b.combo));
    if (bombOrder !== 0) return bombOrder;
    if (a.combo.size !== b.combo.size) return a.combo.size - b.combo.size;
    if (a.combo.rank !== b.combo.rank) return a.combo.rank - b.combo.rank;
    return a.cards.map((card) => card.id).join(",").localeCompare(b.cards.map((card) => card.id).join(","));
  });
  return candidates.map((candidate) => candidate.cards);
}

export function suggestPlay(hand: Card[], previous: Combo | null): Card[] | null {
  return findBeats(hand, previous)[0] ?? null;
}
