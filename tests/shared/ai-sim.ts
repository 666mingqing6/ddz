import { chooseBid, decidePlay } from "../../shared/ai";
import { createDeck, randomInt, shuffle, takeCards } from "../../shared/cards";
import { enumerateCombos } from "../../shared/hints";
import { canBeat, detectCombo, isBomb } from "../../shared/rules";
import { VARIANTS, type AiContext, type Card, type LastPlay } from "../../shared/types";

/** Baseline: uniform among physical legal plays, passing only when forced. */
function randomPlay(hand: Card[], last: LastPlay | null): Card[] | null {
  const plays = enumerateCombos(hand).filter(cards => canBeat(last?.combo ?? null, detectCombo(cards)!));
  return plays.length ? plays[randomInt(plays.length)] : null;
}

export function settle(landlord: number, winner: number, bid: number, bombs: number, plays: number[]) {
  const landlordWon = winner === landlord;
  const spring = landlordWon
    ? plays.every((n, seat) => seat === landlord || !n)
    : plays[landlord] === 1;
  const multiplier = bid * 2 ** (bombs + Number(spring));
  const unit = 10 * multiplier;
  const deltas = plays.map((_, seat) => (seat === landlord ? plays.length - 1 : -1)
    * (landlordWon ? unit : -unit));
  return { spring, multiplier, deltas };
}

/** Public-state simulator. With no options, only seat 0 uses the new play policy. */
export function simulateGame(players: 2 | 3 | 4 = 3, allAI = false) {
  const variant = VARIANTS[players];
  const deck = createDeck(variant.decks);
  const bids = [0, 0, 0, 0];
  for (let redeals = 0; redeals < 100; redeals++) {
    const dealt = shuffle(deck);
    const hands = Array.from({ length: players }, (_, seat) =>
      dealt.slice(seat * variant.handSize, (seat + 1) * variant.handSize));
    const bottomCards = dealt.slice(-variant.bottom);
    const first = randomInt(players);
    let landlord = -1;
    let highest = 0;
    for (let i = 0; i < players && highest < 3; i++) {
      const seat = (first + i) % players;
      const want = chooseBid(hands[seat], {
        mySeat: seat, landlordSeat: null, lastPlaySeat: null, handCounts: hands.map(h => h.length), variant
      });
      const score = want > highest ? want : 0;
      bids[score]++;
      if (score) {
        landlord = seat;
        highest = score;
      }
    }
    if (landlord === -1) continue;
    hands[landlord].push(...bottomCards);
    let seat = landlord;
    let last: LastPlay | null = null;
    let passes = 0;
    let bombs = 0;
    const plays = Array<number>(players).fill(0);
    const playedCards: Card[] = [];
    // Every complete trip around the table must consume at least one card.
    for (let turns = 1; turns <= players * deck.length; turns++) {
      const hand = hands[seat];
      const ctx: AiContext = {
        mySeat: seat, landlordSeat: landlord, lastPlaySeat: last?.seat ?? null,
        handCounts: hands.map(h => h.length), playedCards, bottomCards, variant
      };
      const cards = allAI || seat === 0 ? decidePlay(hand, last, ctx) : randomPlay(hand, last);
      if (!cards) {
        if (!last) throw new Error("Passed on a free lead");
        if (++passes === players - 1) {
          seat = last.seat;
          last = null;
          passes = 0;
          continue;
        }
      } else {
        const taken = takeCards(hand, cards.map(c => c.id));
        const combo = taken && detectCombo(taken.picked);
        if (!taken || !combo || !canBeat(last?.combo ?? null, combo)) {
          throw new Error(`Illegal play on turn ${turns}, seat ${seat}: ${cards.map(c => c.id)}`);
        }
        hands[seat] = taken.rest;
        playedCards.push(...taken.picked);
        passes = 0;
        plays[seat]++;
        if (isBomb(combo)) bombs++;
        last = { seat, cards: taken.picked, combo };
        if (!taken.rest.length) {
          return { winner: seat, landlord, turns, bids, redeals, bombs, bid: highest,
            ...settle(landlord, seat, highest, bombs, plays) };
        }
      }
      seat = (seat + 1) % players;
    }
    throw new Error("Exceeded the turn limit");
  }
  throw new Error("Exceeded the redeal limit");
}
