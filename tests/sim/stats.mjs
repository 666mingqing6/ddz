import assert from "node:assert/strict";
import { simulateGame } from "./shared.mjs";

const rate = (wins, total) => total ? `${wins}/${total} (${(100 * wins / total).toFixed(2)}%)` : "0/0 (n/a)";

// A farmer wins when either they or a teammate goes out. Count a side once
// per game and individual AI seats separately. Never pool these denominators.
export function summarize(players, games, seats) {
  const bids = [0, 0, 0, 0];
  let landlordWins = 0, rounds = 0, turns = 0, maxTurns = 0, bombs = 0;
  let aiLandlords = 0, aiLandlordWins = 0, aiFarmerWins = 0;
  for (const game of games) {
    const { landlord, winner, deltas } = game;
    assert.equal(deltas.length, players);
    assert.equal(deltas.reduce((sum, delta) => sum + delta, 0), 0, "non-zero settlement");
    assert.ok(deltas[winner] > 0);
    assert.equal(game.multiplier, game.bid * 2 ** (game.bombs + Number(game.spring)));
    assert.ok(game.turns > 0);
    if (landlord === winner) landlordWins++;
    rounds += 1 + game.redeals;
    turns += game.turns;
    maxTurns = Math.max(maxTurns, game.turns);
    bombs += game.bombs;
    game.bids.forEach((count, score) => { bids[score] += count; });
    for (const seat of seats) {
      const won = (seat === landlord) === (landlord === winner);
      assert.equal(deltas[seat] > 0, won);
      if (seat === landlord) {
        aiLandlords++;
        if (won) aiLandlordWins++;
      } else if (won) aiFarmerWins++;
    }
  }
  const n = games.length;
  const aiSeats = seats.length * n;
  const bidCount = bids.reduce((a, b) => a + b, 0);
  return {
    players, games: n, redeals: rounds - n,
    landlord: rate(landlordWins, n), farmers: rate(n - landlordWins, n),
    aiWins: rate(aiLandlordWins + aiFarmerWins, aiSeats),
    aiLandlord: rate(aiLandlordWins, aiLandlords), aiFarmer: rate(aiFarmerWins, aiSeats - aiLandlords),
    avgTurns: +(turns / n).toFixed(2), maxTurns, bombs,
    bids: bids.map((count, score) => `${score}=${rate(count, bidCount)}`).join(" ")
  };
}

export function runBenchmarks(samples) {
  // T3 gives every seat the same bidding policy, even for the random-play
  // baseline. Bids include passes and redeals, not skipped seats after a 3.
  for (const players of [2, 3, 4]) {
    const games = Array.from({ length: samples }, () => simulateGame(players, true));
    console.log("PASS AI self-play / seat 0 wins / all bids", summarize(players, games, [0]));
  }
  const random = Array.from({ length: samples }, () => simulateGame(3, false));
  console.log("PASS AI seat 0 vs random play / all bids", summarize(3, random, [0]));
}
