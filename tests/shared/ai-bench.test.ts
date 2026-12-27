import { describe, expect, it } from "vitest";
import { settle, simulateGame } from "./ai-sim";

describe("AI match simulator", () => {
  it("doubles for each bomb and for either kind of spring, with zero-sum payouts", () => {
    expect(settle(1, 1, 2, 2, [0, 3, 0])).toEqual({
      spring: true, multiplier: 16, deltas: [-160, 320, -160]
    });
    expect(settle(0, 2, 3, 1, [1, 3, 4, 0])).toEqual({
      spring: true, multiplier: 12, deltas: [-360, 120, 120, 120]
    });
    expect(settle(1, 0, 1, 0, [5, 2])).toEqual({
      spring: false, multiplier: 1, deltas: [10, -10]
    });
  });

  it.each([2, 3, 4] as const)("finishes all-AI games with %i seats", players => {
    for (let i = 0; i < 5; i++) {
      const game = simulateGame(players, true);
      expect(game.deltas.reduce((a, b) => a + b)).toBe(0);
      expect(game.deltas[game.winner]).toBeGreaterThan(0);
      expect(game.multiplier).toBe(game.bid * 2 ** (game.bombs + Number(game.spring)));
    }
  });

  it("wins over 65% of 400 three-player games against random legal play", () => {
    const games = 400;
    const bids = [0, 0, 0, 0];
    let wins = 0;
    let landlords = 0;
    let landlordWins = 0;
    let turns = 0;
    let redeals = 0;
    for (let i = 0; i < games; i++) {
      const game = simulateGame();
      expect(game.deltas.reduce((a, b) => a + b)).toBe(0);
      const won = (game.landlord === 0) === (game.winner === game.landlord);
      expect(game.deltas[0] > 0).toBe(won);
      if (won) wins++;
      if (game.landlord === 0) {
        landlords++;
        if (won) landlordWins++;
      }
      turns += game.turns;
      redeals += game.redeals;
      game.bids.forEach((n, bid) => { bids[bid] += n; });
    }
    console.table([{
      games, wins, winPct: 100 * wins / games, avgTurns: turns / games, redeals,
      asLandlord: `${landlordWins}/${landlords}`,
      asFarmer: `${wins - landlordWins}/${games - landlords}`,
      bid0: bids[0], bid1: bids[1], bid2: bids[2], bid3: bids[3]
    }]);
    expect(wins / games).toBeGreaterThan(0.65);
  }, 30_000);
});
