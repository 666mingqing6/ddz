import { groupByRank, randomInt } from "./cards";
import { controlCards, decompose } from "./ai-decompose";
import type { AiContext, Card } from "./types";

/** Absolute willingness to bid. The auction owner enforces the current high bid. */
export function chooseBid(hand: Card[], ctx: AiContext): 0 | 1 | 2 | 3 {
  const groups = groupByRank(hand);
  const twos = groups.get(15)?.length ?? 0;
  let bombs = 0;
  let sets = 0;
  for (const [rank, cards] of groups) {
    if (cards.length >= 4) bombs++;
    else if (cards.length === 3) sets += 0.8;
    else if (cards.length === 2) sets += rank >= 11 ? 0.6 : 0.15;
  }
  if (groups.has(16) && groups.has(17)) return 3;
  const doubleDeck = ctx.variant ? ctx.variant.decks > 1 : ctx.handCounts.length === 4;
  if (bombs >= (doubleDeck ? 3 : 2)) return 3;
  const control = controlCards(hand);
  if (!control) return 0;

  const plan = decompose(hand);
  const turns = plan.remainingHands();
  const bigSet = doubleDeck ? 4 : 3;
  if (twos >= bigSet - 1 && turns <= (twos >= bigSet ? 6 : 4)) return 3;
  // Count only the best run, not every overlapping sub-straight or wing choice.
  let run = 0;
  for (const { combo, breaksBomb } of plan.moves) {
    if (combo.len > 1 && !breaksBomb) run = Math.max(run, (combo.size - 4) * 0.35);
  }
  // Four players start with 25 cards and many more sets. Centre each scale
  // around a typical deal before applying a small tie-break at the margins.
  const shape = sets + run + 0.8 * (7 - turns);
  const strength = doubleDeck ? (control + shape - 6) * 0.65 : control + shape;
  const score = strength + (randomInt(5) - 2) * 0.1;
  return score >= 14 ? 3 : score >= 11 ? 2 : score >= 8.5 ? 1 : 0;
}
