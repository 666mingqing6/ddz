import { describe, expect, it } from "vitest";
import { autoAction, chooseFollow, chooseLead, decidePlay } from "../../shared/ai";
import { countCards } from "../../shared/ai-count";
import { controlCards, decompose, minHands } from "../../shared/ai-decompose";
import { createDeck, groupByRank, randomInt, shuffle, takeCards } from "../../shared/cards";
import { enumerateCombos } from "../../shared/hints";
import { canBeat, detectCombo } from "../../shared/rules";
import { VARIANTS, type AiContext, type Card, type Combo } from "../../shared/types";

function cards(...ranks: number[]) {
  const groups = groupByRank(createDeck(2));
  return ranks.map(rank => {
    const card = groups.get(rank)?.shift();
    if (!card) throw new Error(`Too many cards of rank ${rank}`);
    return card;
  });
}
const combo = (...ranks: number[]) => detectCombo(cards(...ranks))!;
const ranks = (play: Card[] | null) => play?.map(c => c.rank).sort((a, b) => a - b);
const farmer: AiContext = { mySeat: 1, landlordSeat: 0, lastPlaySeat: 0, handCounts: [15, 10, 13] };
const landlord: AiContext = { ...farmer, mySeat: 0, lastPlaySeat: 1 };

function verify(hand: Card[], play: Card[] | null, prev: Combo | null) {
  if (play === null) {
    expect(prev).not.toBeNull();
    return;
  }
  const taken = takeCards(hand, play.map(c => c.id));
  expect(taken).not.toBeNull();
  const result = detectCombo(taken!.picked);
  expect(result).not.toBeNull();
  expect(canBeat(prev, result!)).toBe(true);
}

describe("decomposition", () => {
  it("counts complete runs, loose cards and controls", () => {
    expect(minHands([])).toBe(0);
    expect(minHands(cards(3, 4, 5, 6, 7, 8, 8, 8, 10, 10, 16, 17))).toBe(3);
    expect(minHands(cards(3, 3, 4, 4, 5, 5, 9, 9, 9, 11))).toBe(2);
    expect(controlCards(cards(3, 5, 7, 7))).toBe(0);
    expect(controlCards(cards(16, 17))).toBeGreaterThan(controlCards(cards(14, 15)));
    expect(controlCards(cards(4, 4, 4, 4))).toBeGreaterThan(0);
  });

  it("agrees with exhaustive legal subsets on small endgames", () => {
    function exact(hand: Card[]): number {
      if (!hand.length) return 0;
      let best = hand.length;
      // Every partition plays the first card in exactly one of its groups.
      for (let mask = 1; mask < 1 << hand.length; mask += 2) {
        const picked = hand.filter((_, i) => mask & (1 << i));
        if (detectCombo(picked)) {
          best = Math.min(best, 1 + exact(hand.filter((_, i) => !(mask & (1 << i)))));
        }
      }
      return best;
    }
    const deck = createDeck(2).filter(c => c.rank <= 8 || c.rank >= 15);
    for (let i = 0; i < 80; i++) {
      const hand = shuffle(deck).slice(0, 8);
      expect(minHands(hand)).toBe(exact(hand));
    }
  });

  it("generates unique, physical choices even for overlapping double-deck wings", () => {
    const hand = cards(3, 3, 3, 3, 3, 4, 4, 4, 5, 5, 5, 5, 6, 6, 16, 16, 17, 17);
    const { moves } = decompose(hand);
    expect(new Set(moves.map(m => ranks(m.cards)!.join(","))).size).toBe(moves.length);
    for (const move of moves) verify(hand, move.cards, null);
    expect(moves.some(m => m.combo.type === "plane2")).toBe(true);
    expect(moves.some(m => m.combo.type === "kingbomb")).toBe(true);
  });

  it("covers the rank choices of the shared hint generator on small and classic hands", () => {
    for (let i = 0; i < 60; i++) {
      const deck = createDeck(1 + i % 2);
      const hand = shuffle(deck).slice(0, 6 + randomInt(12));
      const { moves, leavesOne } = decompose(hand);
      const choices = new Set(moves.map(m => ranks(m.cards)!.join(",")));
      const missing = enumerateCombos(hand).filter(play => !choices.has(ranks(play)!.join(",")));
      expect(missing).toEqual([]);
      for (const move of moves) {
        const rest = hand.filter(c => !move.cards.includes(c));
        expect(leavesOne(move)).toBe(Boolean(detectCombo(rest)));
      }
    }
  });
});

describe("leading and finishing", () => {
  it.each([
    [3], [6, 6], [3, 3, 3, 9], [3, 4, 5, 6, 7], [3, 3, 4, 4, 5, 5],
    [3, 3, 3, 4, 4, 4, 5, 5, 7, 7], [6, 6, 6, 6, 7, 8], [5, 5, 5, 5, 5],
    [16, 17], [16, 16, 17, 17]
  ].map(hand => ({ hand })))("finishes a whole legal hand $hand", ({ hand }) => {
    const all = cards(...hand);
    expect(chooseLead(all, landlord)).toEqual(all);
  });

  it("leads a long run intact and saves the only control", () => {
    const hand = cards(3, 4, 5, 6, 7, 15);
    expect(ranks(chooseLead(hand, landlord))).toEqual([3, 4, 5, 6, 7]);
  });

  it("leaves one legal hand when following, even if a lower card would beat", () => {
    const hand = cards(4, 5, 6, 7, 8, 12);
    expect(ranks(chooseFollow(hand, combo(3), farmer))).toEqual([12]);
  });

  it("can split a quad into a straight and a trio to finish in two plays", () => {
    const hand = cards(3, 3, 3, 3, 4, 5, 6, 7);
    const play = chooseLead(hand, landlord);
    const rest = takeCards(hand, play.map(c => c.id))!.rest;
    expect(detectCombo(rest)).not.toBeNull();
    expect([detectCombo(play)?.type, detectCombo(rest)?.type].sort()).toEqual(["straight", "trio"]);
  });

  it("blocks a last single with a group or the highest available single", () => {
    const ctx = { ...landlord, handCounts: [5, 12, 1] };
    expect(ranks(chooseLead(cards(3, 4, 6, 6, 11), ctx))).toEqual([6, 6]);
    expect(ranks(chooseLead(cards(3, 5, 7, 11, 15), ctx))).toEqual([15]);
    expect(ranks(chooseLead(cards(4, 4, 9), { ...farmer, handCounts: [1, 3, 6] }))).toEqual([4, 4]);
  });

  it("does not offer a low pair to a landlord with two cards", () => {
    expect(ranks(chooseLead(cards(3, 3, 14), { ...farmer, handCounts: [2, 3, 8] }))).toEqual([14]);
  });

  it("feeds a low single or pair to a short partner", () => {
    const hand = cards(3, 5, 5, 7, 9, 10, 11, 12, 13, 15);
    expect(ranks(chooseLead(hand, { ...farmer, handCounts: [12, 10, 1] }))).toEqual([3]);
    expect(ranks(chooseLead(hand, { ...farmer, handCounts: [12, 10, 2] }))).toEqual([5, 5]);
  });

  it("passes with an empty hand and keeps the action contract", () => {
    expect(decidePlay([], null, landlord)).toBeNull();
    expect(autoAction([], null, landlord)).toEqual({ type: "pass" });
    const hand = cards(10, 10);
    expect(autoAction(hand, null, landlord)).toEqual({ type: "play", cards: hand });
  });
});

describe("cooperation and interception", () => {
  const hand = cards(4, 5, 6, 7, 8, 9, 11, 11, 13, 15);
  const partner = { seat: 2, combo: combo(3) };

  it.each([[5, 10, 1], [1, 10, 2], [7, 10, 8]])("respects the previous seat at %i/%i/%i", (...handCounts) => {
    const ctx = { ...farmer, handCounts };
    expect(decidePlay(hand, partner, ctx)).toBeNull();
    expect(autoAction(hand, partner, ctx)).toEqual({ type: "pass" });
  });

  it("can go out over a partner's play", () => {
    expect(ranks(decidePlay(cards(4), partner, { ...farmer, handCounts: [1, 1, 1] }))).toEqual([4]);
  });

  it("can cover a partner's low play before the landlord gets a turn", () => {
    const ctx = { ...farmer, mySeat: 2, handCounts: [1, 6, 10] };
    expect(ranks(decidePlay(hand, { seat: 1, combo: combo(5) }, ctx))).toEqual([15]);
    expect(decidePlay(hand, { seat: 1, combo: combo(11) }, ctx)).toBeNull();
    expect(decidePlay(cards(4, 5, 8), { seat: 1, combo: combo(3) }, ctx)).toBeNull();
    expect(decidePlay(hand, { seat: 1, combo: combo(5, 5) }, ctx)).toBeNull();
  });

  it("does not cover a partner when the landlord already passed", () => {
    expect(decidePlay(hand, partner, { ...farmer, handCounts: [1, 10, 6] })).toBeNull();
  });

  it("saves a high card when the landlord's known last card cannot beat the partner", () => {
    const ctx = { ...farmer, mySeat: 2, handCounts: [1, 6, 10], bottomCards: cards(3), playedCards: [] };
    expect(decidePlay(hand, { seat: 1, combo: combo(5) }, ctx)).toBeNull();
  });

  it("intercepts a landlord with one or two cards, ignoring a stale context seat", () => {
    for (const n of [1, 2]) {
      const ctx = { ...farmer, lastPlaySeat: 2, handCounts: [n, 10, 5] };
      expect(ranks(decidePlay(hand, { seat: 0, combo: combo(4) }, ctx))).toEqual([15]);
    }
  });

  it("does not confuse a third farmer with a threat", () => {
    const ctx = { ...farmer, handCounts: [12, 10, 7, 1], variant: VARIANTS[4] };
    expect(decidePlay(hand, partner, ctx)).toBeNull();
    expect(ranks(chooseFollow(cards(5, 7, 9, 15), combo(4), ctx))).toEqual([5]);
  });
});

describe("response costs and bombs", () => {
  const hand = cards(6, 6, 6, 6, 8, 10, 12);
  it("preserves a bomb on the lead and against an early single", () => {
    expect(ranks(chooseLead(hand, farmer))).toEqual([8]);
    expect(ranks(chooseFollow(hand, combo(4), farmer))).toEqual([8]);
    expect(chooseFollow(hand, combo(13), farmer)).toBeNull();
    expect(chooseFollow(cards(3, 5, 7, 16, 17), combo(12), farmer)).toBeNull();
  });

  it("keeps a long run, a pair, and expensive controls when cheaper responses exist", () => {
    expect(ranks(chooseFollow(cards(4, 5, 6, 7, 8, 10, 12, 15), combo(3), farmer))).toEqual([10]);
    expect(ranks(chooseFollow(cards(4, 4, 5, 7, 11, 15), combo(3), farmer))).toEqual([5]);
    expect(chooseFollow(cards(3, 3, 5, 5, 7, 8, 9, 15, 17), combo(10), farmer)).toBeNull();
  });

  it("uses a bomb to intercept or leave a single legal hand", () => {
    const ctx = { ...farmer, handCounts: [1, 7, 8] };
    expect(ranks(chooseFollow(hand, combo(13), ctx))).toEqual([6, 6, 6, 6]);
    expect(ranks(chooseFollow(cards(6, 6, 6, 6, 9), combo(13), farmer))).toEqual([6, 6, 6, 6]);
    expect(chooseFollow(hand, combo(16, 17), ctx)).toBeNull();
    const rocket = cards(4, 6, 7, 8, 10, 16, 17);
    expect(ranks(chooseFollow(rocket, combo(3), ctx))).toEqual([16, 17]);
  });

  it("answers a rocket only with a king bomb in four-player play", () => {
    const ctx = { ...farmer, handCounts: [2, 6, 8, 7], variant: VARIANTS[4] };
    const play = chooseFollow(cards(4, 6, 16, 16, 17, 17), combo(16, 17), ctx);
    expect(detectCombo(play!)?.type).toBe("kingbomb");
  });
});

describe("public card counting", () => {
  it("runs consecutive unbeatable controls before a vulnerable final card", () => {
    const hand = cards(3, 14, 15);
    const playedCards = createDeck().filter(c => c.rank >= 15 && c.id !== hand[2].id);
    const ctx = { ...farmer, handCounts: [3, 3, 4], playedCards };
    const first = chooseLead(hand, ctx);
    expect([14, 15]).toContain(first[0].rank);
    const rest = takeCards(hand, first.map(c => c.id))!.rest;
    const second = chooseLead(rest, { ...ctx, playedCards: playedCards.concat(first) });
    expect(ranks([...first, ...second])).toEqual([14, 15]);
  });

  it("cashes an ace when both jokers and every two are gone, with a conservative legacy fallback", () => {
    const hand = cards(3, 14);
    const ctx = { ...farmer, handCounts: [10, 2, 7], playedCards: cards(15, 15, 15, 15, 16, 17) };
    expect(countCards(hand, ctx)?.isTop(combo(14))).toBe(true);
    expect(ranks(chooseLead(hand, ctx))).toEqual([14]);
    expect(countCards(hand, farmer)).toBeNull();
    expect(ranks(chooseLead(hand, farmer))).toEqual([3]);
    expect(ranks(chooseLead(hand, { ...ctx, playedCards: cards(15, 15, 15, 15, 16) }))).toEqual([3]);
  });

  it("deduplicates bottom cards already held or played by ID", () => {
    const bottomCards = cards(13, 14, 15);
    const count = countCards([bottomCards[1]], {
      ...landlord, bottomCards, playedCards: [bottomCards[0], bottomCards[2], bottomCards[2]]
    })!;
    expect(count.unseen.slice(13, 16)).toEqual([3, 3, 3]);
    expect(count.unseen.reduce((sum, n) => sum + n)).toBe(51);
  });

  it("accounts for unplayed bottom cards in the landlord's remaining slots", () => {
    const hand = cards(14, 14, 14);
    const ctx = { ...farmer, handCounts: [2, 3, 9], playedCards: [] };
    const known = countCards(hand, { ...ctx, bottomCards: cards(3, 17) })!;
    expect(known.isTop(combo(14))).toBe(false);
    expect(known.isTop(combo(14, 14))).toBe(true);
    expect(known.isTop(combo(14, 14, 14))).toBe(true);
    expect(known.strongestBomb).toBeNull();
    const unknown = countCards(hand, { ...ctx, bottomCards: cards(17) })!;
    expect(unknown.strongestBomb?.type).toBe("rocket");
  });

  it("counts double-deck pairs, long bombs and both kinds of joker bomb", () => {
    const ctx = { ...landlord, variant: VARIANTS[4], handCounts: [2, 12, 10, 8], playedCards: [] };
    const hand = cards(15, 15);
    const full = countCards(hand, ctx)!;
    expect(full.unseen.slice(14)).toEqual([8, 6, 2, 2]);
    expect(full.isTop(combo(15, 15))).toBe(false);
    expect(full.isTop(combo(16, 17))).toBe(false);
    expect(full.strongestBomb?.type).toBe("kingbomb");
    const noJokers = countCards(hand, { ...ctx, playedCards: cards(16, 16, 17, 17) })!;
    expect(noJokers.strongestBomb).toEqual(combo(14, 14, 14, 14, 14, 14, 14, 14));
    expect(noJokers.isTop(combo(15, 15))).toBe(true);
    expect(noJokers.isTop(combo(15, 15, 15, 15))).toBe(false);
  });
});

describe("legal moves and decision time", () => {
  it.each([2, 3, 4] as const)("fuzzes physical leads and responses for %i seats", players => {
    const variant = VARIANTS[players];
    const deck = createDeck(variant.decks);
    for (let i = 0; i < 100; i++) {
      const deal = shuffle(deck);
      const size = 1 + randomInt(variant.handSize + variant.bottom);
      const hand = deal.slice(0, size);
      const before = hand.slice();
      const opponent = deal.slice(size, size + 1 + randomInt(12));
      const plays = enumerateCombos(opponent);
      const prev = detectCombo(plays[randomInt(plays.length)])!;
      const ctx: AiContext = {
        mySeat: 0, landlordSeat: i % players, lastPlaySeat: 1, variant,
        handCounts: [size, ...Array<number>(players - 1).fill(1 + randomInt(variant.handSize))]
      };
      verify(hand, decidePlay(hand, null, ctx), null);
      verify(hand, decidePlay(hand, { combo: prev, seat: 1 }, ctx), prev);
      expect(hand).toEqual(before);
    }
  });

  it("never passes a legal last-card interception, including broken sets", () => {
    const deck = createDeck();
    for (let i = 0; i < 100; i++) {
      const deal = shuffle(deck);
      const hand = deal.slice(0, 12);
      const pool = enumerateCombos(deal.slice(12, 24));
      const prev = detectCombo(pool[randomInt(pool.length)])!;
      const canBlock = enumerateCombos(hand).some(p => canBeat(prev, detectCombo(p)!));
      const reply = chooseFollow(hand, prev, { ...farmer, handCounts: [1, 12, 7] });
      expect(Boolean(reply)).toBe(canBlock);
      verify(hand, reply, prev);
    }
  });

  it("stays under 100 ms for 20 consecutive 37-card decisions", () => {
    const deck = createDeck();
    const ctx = { ...landlord, handCounts: [37, 17], variant: VARIANTS[2], playedCards: [] };
    const hands = Array.from({ length: 20 }, () => shuffle(deck).slice(0, 37));
    const times = hands.map(hand => {
      const start = performance.now();
      const play = decidePlay(hand, null, ctx);
      const elapsed = performance.now() - start;
      verify(hand, play, null);
      return elapsed;
    });
    const averageMs = times.reduce((a, b) => a + b) / times.length;
    const maxMs = Math.max(...times);
    console.table([{ cards: 37, decisions: times.length, averageMs, maxMs }]);
    expect(averageMs).toBeLessThan(100);
    expect(maxMs).toBeLessThan(100);
  });

  it("keeps a dense 12-trio plane intact in a 37-card hand", () => {
    const hand = cards(...Array.from({ length: 37 }, (_, i) => 3 + Math.floor(i / 3)));
    const ctx = { ...landlord, handCounts: [37, 17], variant: VARIANTS[2] };
    const play = chooseLead(hand, ctx);
    verify(hand, play, null);
    expect(detectCombo(play)).toMatchObject({ type: "plane", size: 36, len: 12 });
  });
});
