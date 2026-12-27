import { RANK_BIG_JOKER, RANK_SMALL_JOKER } from "./cards";
import { canBeat, isBomb } from "./rules";
import { VARIANTS, type AiContext, type Card, type Combo } from "./types";

export function isTeammate(seat: number | null, ctx: AiContext): boolean {
  return seat !== null && seat !== ctx.mySeat && ctx.landlordSeat !== null
    && ctx.mySeat !== ctx.landlordSeat && seat !== ctx.landlordSeat;
}

export interface CardCount {
  /** Cards whose locations are unknown, excluding live, revealed bottom cards. */
  unseen: number[];
  strongestBomb: Combo | null;
  /** No opponent can beat this in kind. A non-bomb may still be bombed. */
  isTop(combo: Combo): boolean;
}

/** Only use public information. Each possible reply must fit in a single enemy hand. */
export function countCards(hand: Card[], ctx: AiContext): CardCount | null {
  if (!ctx.playedCards) return null;
  const decks = ctx.variant?.decks ?? VARIANTS[ctx.handCounts.length]?.decks ?? 1;
  const unseen = Array.from({ length: 18 }, (_, rank) =>
    rank < 3 ? 0 : decks * (rank < RANK_SMALL_JOKER ? 4 : 1)
  );
  const seen = new Set<string>();
  function observe(card: Card): boolean {
    if (seen.has(card.id)) return false;
    seen.add(card.id);
    unseen[card.rank] = Math.max(0, unseen[card.rank] - 1);
    return true;
  }
  hand.forEach(observe);
  ctx.playedCards.forEach(observe);
  const bottom = Array<number>(18).fill(0);
  let live = 0;
  for (const card of ctx.bottomCards ?? []) {
    if (observe(card)) {
      bottom[card.rank]++;
      live++;
    }
  }

  const highest = [0, 0, 0, 0];
  let largestHand = 0;
  let strongestBomb: Combo | null = null;
  function consider(bomb: Combo) {
    if (canBeat(strongestBomb, bomb)) strongestBomb = bomb;
  }
  ctx.handCounts.forEach((size, seat) => {
    if (seat === ctx.mySeat || isTeammate(seat, ctx) || size <= 0) return;
    largestHand = Math.max(largestHand, size);
    const landlord = seat === ctx.landlordSeat;
    const slots = Math.max(0, size - (landlord ? live : 0));
    const known = (rank: number) => landlord ? bottom[rank] : 0;
    for (let rank = 3; rank <= RANK_BIG_JOKER; rank++) {
      const max = Math.min(size, known(rank) + Math.min(slots, unseen[rank]));
      for (let n = 1; n <= Math.min(3, max); n++) highest[n] = Math.max(highest[n], rank);
      if (max >= 4) consider({ type: "bomb", rank, len: 1, size: max });
    }
    // Both colours must fit together in the remaining unknown slots.
    for (let copies = 1; copies <= decks; copies++) {
      const small = Math.max(0, copies - known(RANK_SMALL_JOKER));
      const big = Math.max(0, copies - known(RANK_BIG_JOKER));
      if (small + big <= slots && small <= unseen[RANK_SMALL_JOKER] && big <= unseen[RANK_BIG_JOKER]) {
        consider({ type: copies === 1 ? "rocket" : "kingbomb", rank: 17, len: 1, size: copies * 2 });
      }
    }
  });
  return {
    unseen,
    strongestBomb,
    isTop(combo) {
      if (isBomb(combo)) return !strongestBomb || !canBeat(combo, strongestBomb);
      if (combo.size > largestHand) return true;
      if (combo.type === "single" || combo.type === "pair" || combo.type === "trio") {
        return combo.rank >= highest[combo.size];
      }
      return false;
    }
  };
}
