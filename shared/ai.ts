import type { AiContext, Card, Combo, LastPlay } from "./types";
import { canBeat, detectCombo, isBomb } from "./rules";
import { isTeammate } from "./ai-count";
import { decompose, type Move } from "./ai-decompose";
import { assessTable, cheapest, intercept, needsCover } from "./ai-endgame";

export { chooseBid } from "./ai-bid";

type Previous = Pick<LastPlay, "combo" | "seat"> & Partial<Pick<LastPlay, "cards">>;

export function chooseLead(hand: Card[], ctx: AiContext): Card[] {
  if (!hand.length || detectCombo(hand)) return hand.slice();
  const { moves, remainingHands, leavesOne } = decompose(hand);
  const { enemy, partner, top, closingMove } = assessTable(hand, ctx);
  const ordinary = moves.filter(m => !isBomb(m.combo) && !m.breaksBomb);
  let pool = enemy <= 2 || !ordinary.length ? moves : moves.filter(m => !isBomb(m.combo));

  if (enemy === 1) {
    const multi = pool.filter(m => m.cards.length > 1);
    if (!multi.length) return intercept(pool).cards;
    pool = multi;
  }

  const close = closingMove(pool, leavesOne, "lead");
  if (close) return close.cards;
  if (enemy > 2 && ordinary.length) pool = ordinary;

  // Offer a smaller partner a chance to take over without opening a route
  // for a landlord who is about to go out.
  if (partner < hand.length && enemy > 2) {
    const feeds = pool.filter(m => m.combo.rank <= 10 && (m.combo.type === "single"
      || (m.combo.type === "pair" && partner >= 2)));
    if (feeds.length) {
      return cheapest(feeds, m => m.cost + m.combo.rank + 3 * remainingHands(m)
        - (partner === m.cards.length ? 12 : 0)).cards;
    }
  }

  return cheapest(pool, m => {
    const { rank, size, len } = m.combo;
    const exposure = enemy === 2 && !top(m) ? (size === 2 ? 18 : size === 1 ? 8 : 0) : 0;
    return remainingHands(m) * 12 + m.cost + exposure + (isBomb(m.combo) ? 18 : 0)
      + rank * 0.7 + (rank >= 14 ? 5 : 0) - size * 1.2 - len;
  }).cards;
}

export function chooseFollow(hand: Card[], previous: Combo, ctx: AiContext): Card[] | null {
  const finish = detectCombo(hand);
  if (finish && canBeat(previous, finish)) return hand.slice();
  const partnerLed = isTeammate(ctx.lastPlaySeat, ctx);
  if (partnerLed && !needsCover(previous, ctx)) return null;
  const { enemy, top, unbeatable, closingMove } = assessTable(hand, ctx);
  if (partnerLed && unbeatable(previous)) return null;

  const { moves, remainingHands, leavesOne } = decompose(hand);
  const beats = moves.filter(m => canBeat(previous, m.combo));
  if (!beats.length) return null;
  if (partnerLed) {
    const blocks = beats.filter(m => m.combo.rank >= 14 || isBomb(m.combo));
    return blocks.length ? intercept(blocks).cards : null;
  }
  if (enemy <= 2) return intercept(beats).cards;

  const close = closingMove(beats, leavesOne, "follow");
  if (close) return close.cards;

  const endgame = hand.length <= 8;
  const threat = enemy <= 4 && (previous.size >= 5 || isBomb(previous));
  const affordable = beats.filter(m => {
    if (isBomb(m.combo) || m.breaksBomb) return threat;
    return endgame || previous.type !== "single" || previous.rank > 10 || m.combo.rank < 15;
  });
  if (!affordable.length) return null;
  function cost(m: Move): number {
    const { rank } = m.combo;
    return m.cost + (isBomb(m.combo) ? 35 : 0) + remainingHands(m) * 8
      + rank + (rank >= 15 ? 5 : 0) - (top(m) ? (endgame ? 9 : 3) : 0);
  }
  return cheapest(affordable, cost).cards;
}

export function decidePlay(hand: Card[], previous: Previous | null, ctx: AiContext): Card[] | null {
  if (!hand.length) return null;
  if (!previous) return chooseLead(hand, ctx);
  return chooseFollow(hand, previous.combo, { ...ctx, lastPlaySeat: previous.seat });
}

export function autoAction(hand: Card[], previous: Previous | null, ctx: AiContext): { type: "play"; cards: Card[] } | { type: "pass" } {
  const cards = decidePlay(hand, previous, ctx);
  return cards?.length ? { type: "play", cards } : { type: "pass" };
}
