import type { AiContext, Card, Combo, LastPlay } from "./types";
import { sortCards } from "./cards";
import { detectCombo, isBomb } from "./rules";
import { enumerateCombos, findBeats } from "./hints";

function isBombCombo(cards: Card[]): boolean {
  return isBomb(detectCombo(cards));
}

export function chooseLead(hand: Card[], _ctx: AiContext): Card[] {
  const combos = enumerateCombos(hand);
  const finish = combos.find((cards) => cards.length === hand.length);
  if (finish) return finish;
  const nonBomb = combos.filter((cards) => !isBombCombo(cards));
  const pool = nonBomb.length ? nonBomb : combos;
  const scored = pool.map((cards) => {
    const combo = detectCombo(cards)!;
    return { cards, value: cards.length * 2 - combo.rank * 0.9 };
  });
  scored.sort((a, b) => b.value - a.value);
  return scored[0]?.cards ?? hand.slice(0, 1);
}

export function chooseFollow(hand: Card[], previous: Combo, ctx: AiContext): Card[] | null {
  const beats = findBeats(hand, previous);
  if (!beats.length) return null;
  const opponentClose = ctx.landlordSeat !== null
    ? ctx.handCounts.some((count, seat) => seat !== ctx.mySeat && count > 0 && count <= 2)
    : false;
  const iAmLandlord = ctx.landlordSeat === ctx.mySeat;
  const previousIsTeammate = ctx.lastPlaySeat !== null && !iAmLandlord && ctx.lastPlaySeat !== ctx.landlordSeat && ctx.landlordSeat !== null;
  if (previousIsTeammate && ctx.lastPlaySeat !== null && ctx.handCounts[ctx.lastPlaySeat] <= 2) return null;
  if (previousIsTeammate && hand.length > 4 && previous.rank >= 13) return null;
  const safe = beats.filter((cards) => !isBombCombo(cards));
  if (safe.length) return beats.find((cards) => cards.length === hand.length) ?? safe[0];
  if (opponentClose) return beats.find((cards) => cards.length === hand.length) ?? beats[0];
  return null;
}

export function decidePlay(hand: Card[], previous: LastPlay | null, ctx: AiContext): Card[] | null {
  const sorted = sortCards(hand);
  if (!previous) return chooseLead(sorted, ctx);
  return chooseFollow(sorted, previous.combo, { ...ctx, lastPlaySeat: previous.seat });
}

export function autoAction(hand: Card[], previous: LastPlay | null, ctx: AiContext): { type: "play"; cards: Card[] } | { type: "pass" } {
  const cards = decidePlay(hand, previous, ctx);
  return cards?.length ? { type: "play", cards } : { type: "pass" };
}

/** Placeholder retained for the T3 bidding-AI rewrite. */
export function chooseBid(_hand: Card[], _ctx: AiContext): 0 | 1 | 2 | 3 {
  return 0;
}
