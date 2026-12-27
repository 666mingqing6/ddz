import type { Card, HistoryItem } from "@shared/types";

export const COUNTER_RANKS = [17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3] as const;

export function calculateRemaining(
  history: HistoryItem[],
  hand: Card[] = [],
  bottom: Card[] = [],
  decks = 1,
  includeHand = true
): Map<number, number> {
  const remaining = new Map<number, number>(COUNTER_RANKS.map((rank) => [rank, rank >= 16 ? 2 * decks : 4 * decks]));
  const seen = [...history.flatMap((item) => item.cards), ...(includeHand ? hand : []), ...bottom];
  for (const card of seen) remaining.set(card.rank, Math.max(0, (remaining.get(card.rank) ?? 0) - 1));
  return remaining;
}
