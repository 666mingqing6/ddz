import assert from "node:assert/strict";
import { canBeat, createDeck, detectCombo, isBomb, settle, sortCards, VARIANTS } from "./shared.mjs";

const count = state => state.players.map(player => player.handCount);
const scores = state => state.players.map(player => player.score);

export function checkBid(before, bid, after, redeal) {
  assert.equal(before.phase, "bidding");
  assert.equal(bid.seat, before.turn, "Bid out of turn");
  const bids = before.players.map(p => p.bid);
  assert.equal(bids[bid.seat], null, "Repeated bidder");
  assert.ok([0, 1, 2, 3].includes(bid.score));
  assert.ok(!bid.score || bid.score > Math.max(...bids), "Bid failed to raise");
  bids[bid.seat] = bid.score;
  const high = Math.max(...bids);
  const done = high === 3 || !bids.includes(null);
  assert.equal(redeal, done && !high, "Missing or spurious redeal");
  if (redeal) return;
  assert.deepEqual(after.players.map(p => p.bid), bids);
  if (!done) {
    assert.equal(after.phase, "bidding");
    assert.equal(after.turn, (bid.seat + 1) % bids.length);
    return;
  }
  const landlord = bids.indexOf(high);
  assert.equal(after.phase, "playing");
  assert.equal(after.turn, landlord);
  assert.equal(after.landlordSeat, landlord);
  assert.equal(after.multiplier, high);
  assert.equal(after.bottomRevealed, true);
  assert.equal(after.bottom.length, after.variant.bottom);
  assert.equal(new Set(after.bottom.map(card => card.id)).size, after.variant.bottom);
  assert.deepEqual(count(after), bids.map((_, i) => after.variant.handSize + (i === landlord ? after.variant.bottom : 0)));
  assert.deepEqual(after.players.map(p => p.role), bids.map((_, i) => i === landlord ? "landlord" : "farmer"));
}

export function checkAction(before, action, after) {
  const { seat } = action;
  const last = before.lastPlay;
  const counts = count(before);
  assert.equal(before.phase, "playing");
  assert.equal(seat, before.turn, "Action out of turn");
  assert.equal(after.landlordSeat, before.landlordSeat);
  assert.deepEqual(after.bottom, before.bottom);
  if (action.t === "pass") {
    assert.ok(last && last.seat !== seat, "Passed on a free lead");
    const allPass = before.players.filter(p => p.passed).length + 1 === counts.length - 1;
    assert.deepEqual(after.lastPlay, allPass ? null : last, "Incorrect lead after pass");
    assert.deepEqual(after.players.map(p => p.passed), before.players.map(p => !allPass && (p.passed || p.seat === seat)));
  } else {
    const { cards, combo, bomb } = action;
    const detected = detectCombo(cards);
    assert.ok(detected, "Illegal combination");
    assert.deepEqual(combo, detected);
    assert.ok(canBeat(last?.combo ?? null, detected), "Play did not beat the table");
    assert.equal(bomb, isBomb(detected));
    counts[seat] -= cards.length;
    assert.ok(counts[seat] >= 0);
    assert.deepEqual(after.lastPlay, { seat, cards, combo });
    assert.ok(after.players.every(p => !p.passed));
  }
  assert.deepEqual(count(after), counts);
  assert.equal(after.phase, counts[seat] ? "playing" : "settled");
  if (counts[seat]) {
    assert.equal(after.turn, (seat + 1) % counts.length);
    assert.equal(after.multiplier, before.multiplier * (action.bomb ? 2 : 1));
  }
}

export function checkSettlement(before, state, history, bid, bombs) {
  const { players, result, landlordSeat, settings } = state;
  const winner = history.at(-1).seat;
  assert.equal(players[winner].handCount, 0);
  assert.equal(result.winnerSeat, winner);
  assert.equal(result.winnerRole, winner === landlordSeat ? "landlord" : "farmer");
  assert.equal(result.landlordSeat, landlordSeat);
  assert.equal(result.bombCount, bombs);
  assert.equal(result.baseScore, settings.baseScore);
  assert.equal(result.deltas.reduce((a, b) => a + b, 0), 0, "Non-zero settlement");
  const plays = players.map(p => history.filter(h => h.seat === p.seat).length);
  // T3's independent payout oracle uses base 10. All T8 rooms use that base.
  assert.equal(settings.baseScore, 10);
  const expected = settle(landlordSeat, winner, bid, bombs, plays);
  assert.deepEqual(result.deltas, expected.deltas, "Incorrect payouts");
  assert.equal(result.spring, expected.spring);
  assert.equal(result.multiplier, expected.multiplier);
  assert.equal(state.multiplier, expected.multiplier);
  assert.deepEqual(result.scores, scores(before).map((value, i) => value + result.deltas[i]));
  assert.deepEqual(scores(state), result.scores);

  // The other hands are hidden during play. At settlement, reconstruct each
  // starting hand from its history and remainder, then reconcile physical ids.
  const hands = players.map(({ seat, handCount }) => {
    const left = result.handCards[seat];
    assert.equal(left.length, handCount);
    return [...left, ...history.filter(h => h.seat === seat).flatMap(h => h.cards)];
  });
  assert.deepEqual(sortCards(hands.flat()), sortCards(createDeck(state.variant.decks)), "Duplicate or missing cards");
  for (const card of state.bottom) {
    assert.deepEqual(hands[landlordSeat].find(c => c.id === card.id), card, "Bottom card outside landlord hand");
  }
}

// Consume the uninterrupted spectator stream, including the final bid and new
// deal in a single frame when nobody bids. Return a sample only on settlement.
export function auditGame(initial) {
  const n = initial.players.length;
  const variant = VARIANTS[n];
  const history = [];
  const bids = [0, 0, 0, 0];
  let before = initial, bid = 0, bombs = 0, turns = 0, deals = 0;
  return ({ state, events }) => {
    const ofType = t => events.filter(e => e.t === t);
    const deal = ofType("deal").length === 1;
    const settled = state.phase === "settled";
    const actions = events.filter(e => ["bid", "play", "pass"].includes(e.t));
    assert.equal(actions.length, deals ? 1 : 0, "Missing or duplicate action");
    assert.equal(ofType("deal").length, Number(deal));
    assert.equal(ofType("settle").length, Number(settled));
    assert.deepEqual(ofType("turn"), settled ? [] : [{ t: "turn", seat: state.turn }]);
    assert.equal(state.round, before.round + Number(deal));
    assert.deepEqual(state.variant, variant);
    assert.ok(state.players.every((p, i) => p.seat === i && p.isBot === (i !== initial.hostSeat)));
    assert.ok(!state.log.some(text => /异常|超时/.test(text)), "Worker recorded an unexpected fallback");
    if (!settled) {
      assert.ok(state.deadline > state.serverTime && state.deadline <= state.serverTime + state.turnSeconds * 1000);
      assert.deepEqual(scores(state), scores(before));
      assert.equal(state.result, null);
    } else assert.equal(state.deadline, 0);
    const action = actions[0];
    if (action?.t === "bid") {
      checkBid(before, action, state, deal);
      if (before.players[action.seat].isBot) bids[action.score]++;
      if (state.phase === "playing") bid = state.multiplier;
    } else if (action) {
      assert.ok(!deal);
      checkAction(before, action, state);
      assert.ok(++turns <= n * 54 * variant.decks, "Exceeded turn bound");
      if (action.t === "play") {
        const { seat, combo, cards } = action;
        history.push({ seat, combo, cards, action: "play" });
        if (action.bomb) bombs++;
      }
    } else assert.ok(deal, "Expected an opening deal");
    if (deal) {
      assert.ok(++deals <= 100, "Exceeded redeal bound");
      assert.equal(state.phase, "bidding");
      assert.ok(state.players.every(p => p.bid === null));
    }
    if (state.phase === "bidding") {
      assert.ok(state.players.every(p => p.handCount === variant.handSize));
      assert.equal(state.landlordSeat, null);
      assert.equal(state.bottomRevealed, false);
      assert.deepEqual(state.bottom, []);
      assert.equal(state.lastPlay, null);
    }
    assert.deepEqual(state.history, history);
    if (settled) {
      assert.deepEqual(ofType("settle")[0].result, state.result);
      checkSettlement(before, state, history, bid, bombs);
      const { winnerSeat, landlordSeat, deltas, multiplier, spring } = state.result;
      return { winner: winnerSeat, landlord: landlordSeat, deltas, multiplier, spring, bids,
        bid, bombs, turns, redeals: deals - 1 };
    }
    before = state;
  };
}
