import { describe, expect, it } from "vitest";
import { chooseBid } from "../../shared/ai";
import { createDeck, groupByRank, shuffle } from "../../shared/cards";
import { VARIANTS, type AiContext } from "../../shared/types";

const auction: AiContext = {
  mySeat: 0, landlordSeat: null, handCounts: [17, 17, 17], lastPlaySeat: null, variant: VARIANTS[3]
};

describe("chooseBid", () => {
  it.each([
    [3, [3, 4, 5, 6, 7, 8, 9, 9, 9, 9, 11, 14, 15, 15, 15, 16, 17]],
    [3, [3, 3, 3, 3, 5, 5, 5, 5, 6, 6, 8, 9, 10, 10, 11, 12, 13]],
    [3, [3, 4, 5, 6, 7, 8, 9, 10, 11, 11, 12, 12, 14, 14, 15, 15, 15]],
    [2, [3, 3, 6, 6, 7, 7, 8, 8, 8, 9, 9, 9, 11, 11, 11, 13, 17]],
    [1, [3, 3, 5, 5, 6, 7, 8, 8, 9, 10, 11, 11, 12, 14, 14, 15, 16]],
    [0, [3, 3, 4, 4, 5, 5, 7, 7, 8, 8, 9, 9, 11, 11, 12, 12, 13]]
  ] satisfies [number, number[]][])("stays at %i away from a threshold for %j", (bid, ranks) => {
    const groups = groupByRank(createDeck());
    const hand = ranks.map(r => groups.get(r)!.shift()!);
    for (let i = 0; i < 20; i++) expect(chooseBid(shuffle(hand), auction)).toBe(bid);
  });

  it("bids three with both pairs of jokers in a two-deck game", () => {
    const deck = createDeck(2);
    const hand = [...deck.filter(c => c.suit === "J"), ...deck.slice(0, 21)];
    expect(chooseBid(hand, { ...auction, handCounts: [25, 25, 25, 25], variant: VARIANTS[4] })).toBe(3);
  });

  it("has a useful spread over 500 randomly dealt hands", () => {
    const deck = createDeck();
    const bids = [0, 0, 0, 0];
    for (let i = 0; i < 500; i++) {
      const bid = chooseBid(shuffle(deck).slice(0, 17), auction);
      expect([0, 1, 2, 3]).toContain(bid);
      bids[bid]++;
    }
    console.table([{ bid0: bids[0], bid1: bids[1], bid2: bids[2], bid3: bids[3] }]);
    const rate = 1 - bids[0] / 500;
    expect(rate).toBeGreaterThanOrEqual(0.25);
    expect(rate).toBeLessThanOrEqual(0.95);
    expect(bids[3] / 500).toBeLessThan(0.45);
  });
});
