import { countCards, isTeammate } from "./ai-count";
import { decompose, type Move } from "./ai-decompose";
import { canBeat, detectCombo, isBomb } from "./rules";
import type { AiContext, Card, Combo } from "./types";

/** The closest opponent and partner matter separately, especially with four seats. */
export function assessTable(hand: Card[], ctx: AiContext) {
  let enemy = Infinity;
  let partner = Infinity;
  ctx.handCounts.forEach((remaining, seat) => {
    if (seat === ctx.mySeat || remaining <= 0) return;
    if (isTeammate(seat, ctx)) partner = Math.min(partner, remaining);
    else enemy = Math.min(enemy, remaining);
  });
  const count = countCards(hand, ctx);
  function top(move: Move): boolean {
    return count?.isTop(move.combo) ?? (move.combo.type === "single" && move.combo.rank === 17);
  }
  function unbeatable(combo: Combo): boolean {
    return !!count?.isTop(combo) && (isBomb(combo) || !count.strongestBomb);
  }
  function closingMove(moves: Move[], leavesOne: (move: Move) => boolean, turn: "lead" | "follow") {
    const two = moves.filter(leavesOne);
    const sure = two.filter(m => unbeatable(m.combo));
    if (!sure.length) {
      const win = forcedFinish(hand, moves, unbeatable);
      if (win) return win;
      if (!two.length) return;
    }
    return cheapest(sure.length ? sure : two, m => {
      const { rank, size } = m.combo;
      const exposedPair = turn === "lead" && enemy === 2 && size === 2 && !top(m);
      return m.cost + rank + (isBomb(m.combo) ? 16 : 0) - (top(m) ? 18 : 0)
        - (turn === "lead" ? size : 0) + (exposedPair ? 16 : 0);
    });
  }
  return { enemy, partner, top, unbeatable, closingMove };
}

/** A landlord between the previous player and us has already passed. */
export function needsCover(previous: Combo, ctx: AiContext): boolean {
  const { lastPlaySeat, landlordSeat, mySeat, handCounts } = ctx;
  if (lastPlaySeat === null || landlordSeat === null || handCounts[lastPlaySeat] <= 2) return false;
  const distance = (seat: number) => (seat - mySeat + handCounts.length) % handCounts.length;
  return distance(landlordSeat) < distance(lastPlaySeat) && previous.rank <= 10
    && handCounts[landlordSeat] <= 2 && previous.size <= handCounts[landlordSeat];
}

/** Prefer the highest ordinary block. If it breaks a bomb, keep the bomb whole. */
export function intercept(beats: Move[]): Move {
  let ordinary: Move | undefined;
  let bomb: Move | undefined;
  for (const move of beats) {
    if (isBomb(move.combo)) {
      if (!bomb || canBeat(bomb.combo, move.combo)) bomb = move;
    } else if (!ordinary || canBeat(ordinary.combo, move.combo)
      || (ordinary.combo.rank === move.combo.rank && move.cost < ordinary.cost)) {
      ordinary = move;
    }
  }
  return bomb && (!ordinary || ordinary.breaksBomb) ? bomb : ordinary!;
}

/**
 * In short endings, look for an uninterrupted route to the last play.
 * Opponents' possible cards stay fixed while they pass. Each recursive call
 * consumes at least one card, and only known unbeatable moves are expanded.
 */
function forcedFinish(hand: Card[], moves: Move[], unbeatable: (combo: Combo) => boolean): Move | undefined {
  if (hand.length > 8) return;
  for (const move of moves) {
    if (isBomb(move.combo) || move.breaksBomb || !unbeatable(move.combo)) continue;
    const rest = hand.filter(card => !move.cards.includes(card));
    if (detectCombo(rest) || forcedFinish(rest, decompose(rest).moves, unbeatable)) return move;
  }
}

export function cheapest(moves: Move[], cost: (move: Move) => number): Move {
  let best = moves[0];
  let low = Infinity;
  for (const move of moves) {
    const value = cost(move);
    if (value < low) {
      low = value;
      best = move;
    }
  }
  return best;
}
