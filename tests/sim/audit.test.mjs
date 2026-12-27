// node --test tests/sim/audit.test.mjs (the project's Vitest include skips tests/sim)
import assert from "node:assert/strict";
import test from "node:test";
import { checkAction, checkBid, checkSettlement } from "./audit.mjs";
import { createDeck, detectCombo, VARIANTS } from "./shared.mjs";
import { summarize } from "./stats.mjs";

test("only an all-pass auction redeals, including the last zero bid", () => {
  const before = { phase: "bidding", turn: 1, players: [{ bid: 0 }, { bid: null }] };
  const bid = { seat: 1, score: 0 };
  checkBid(before, bid, {}, true);
  assert.throws(() => checkBid(before, bid, {}, false), /redeal/);
  before.players[0].bid = 2;
  assert.throws(() => checkBid(before, bid, {}, true), /redeal/);
  assert.throws(() => checkBid(before, { ...bid, score: 2 }, {}, false), /raise/);
  assert.throws(() => checkBid(before, { ...bid, seat: 0 }, {}, false), /turn/);
});

test("a free lead cannot pass and a legal single still has to beat the table", () => {
  const [low, high] = createDeck();
  const players = [0, 1].map(seat => ({ seat, handCount: 2, passed: false }));
  const before = { phase: "playing", turn: 1, lastPlay: null, players, multiplier: 1 };
  const pass = { t: "pass", seat: 1 };
  const after = { ...before, turn: 0 };
  assert.throws(() => checkAction(before, pass, after), /free lead/);
  before.lastPlay = { seat: 0, cards: [high], combo: detectCombo([high]) };
  checkAction(before, pass, after);
  const play = { t: "play", seat: 1, cards: [low], combo: detectCombo([low]), bomb: false };
  assert.throws(() => checkAction(before, play, after), /did not beat/);
  assert.throws(() => checkAction(before, { ...play, cards: [low, high] }, after), /combination/);
  assert.throws(() => checkAction(before, { ...play, seat: 0 }, after), /turn/);
});

function settlement() {
  const deck = createDeck();
  const history = deck.slice(0, 37).map(card => ({ seat: 0, cards: [card] }));
  const before = { players: [{ score: 10 }, { score: -10 }] };
  const state = {
    players: [{ seat: 0, score: 30, handCount: 0 }, { seat: 1, score: -30, handCount: 17 }],
    settings: { baseScore: 10 }, variant: VARIANTS[2], bottom: deck.slice(17, 37),
    landlordSeat: 0, multiplier: 2,
    result: {
      winnerSeat: 0, winnerRole: "landlord", landlordSeat: 0, baseScore: 10, bombCount: 0,
      spring: true, multiplier: 2, deltas: [20, -20], scores: [30, -30],
      handCards: { 0: [], 1: deck.slice(37) }
    }
  };
  return { state, verify: () => checkSettlement(before, state, history, 1, 0) };
}

test("settlement catches both non-zero sums and wrong zero-sum payments", () => {
  const { state, verify } = settlement();
  verify();
  state.result.deltas = [20, -10];
  assert.throws(verify, /Non-zero settlement/);
  state.result.deltas = [10, -10];
  assert.throws(verify, /Incorrect payouts/);
});

test("a concealed hand cannot recycle spent cards or contain a landlord bottom card", () => {
  const { state, verify } = settlement();
  const remaining = state.result.handCards[1];
  state.bottom[0] = remaining[0];
  assert.throws(verify, /Bottom card/);
  remaining[0] = createDeck()[0];
  assert.throws(verify, /Duplicate or missing/);
});

test("farmer teammates share a win, with separate seat, round and bid denominators", () => {
  const result = summarize(4, [{
    landlord: 1, winner: 0, deltas: [30, -90, 30, 30], bid: 3, multiplier: 3,
    bombs: 0, spring: false, bids: [3, 1, 0, 1], redeals: 1, turns: 40
  }], [1, 2, 3]);
  assert.equal(result.farmers, "1/1 (100.00%)");
  assert.equal(result.aiWins, "2/3 (66.67%)");
  assert.equal(result.aiFarmer, "2/2 (100.00%)");
  assert.equal(result.aiLandlord, "0/1 (0.00%)");
  assert.match(result.bids, /^0=3\/5 /);
});
