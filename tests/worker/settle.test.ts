import { describe, expect, it } from "vitest";
import { computeSettlement } from "../../worker/settle";

describe.each([2, 3, 4])("%i-player settlement", (players) => {
  it.each([
    { winner: "landlord", spring: false },
    { winner: "landlord", spring: true },
    { winner: "farmer", spring: false },
    { winner: "farmer", spring: true }
  ])("$winner wins, spring=$spring", ({ winner, spring }) => {
    const landlordSeat = players - 1;
    const landlordWon = winner === "landlord";
    const plays = Array<number>(players).fill(0);
    plays[landlordSeat] = !landlordWon && spring ? 1 : 2;
    plays[0] = landlordWon && spring ? 0 : 1;
    const result = computeSettlement({
      winnerSeat: landlordWon ? landlordSeat : 0, landlordSeat, plays: Object.freeze(plays),
      baseScore: 10, multiplier: 12, bombCount: 2
    });
    expect(result.spring).toBe(spring);
    expect(result.bombCount).toBe(2);
    expect(result.multiplier).toBe(spring ? 24 : 12);
    expect(result.unit).toBe(spring ? 240 : 120);
    const farmerDelta = landlordWon ? -result.unit : result.unit;
    expect(result.deltas).toEqual([...Array(players - 1).fill(farmerDelta), -(players - 1) * farmerDelta]);
    expect(result.deltas.reduce((sum, delta) => sum + delta, 0)).toBe(0);
  });
});

it("only one landlord play qualifies for a reverse spring", () => {
  const result = computeSettlement({
    winnerSeat: 2, landlordSeat: 0, plays: [0, 0, 1], baseScore: 5, multiplier: 3, bombCount: 0
  });
  expect(result).toEqual({ spring: false, multiplier: 3, unit: 15, deltas: [-30, 15, 15], bombCount: 0 });
});
