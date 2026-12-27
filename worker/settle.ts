interface SettlementInput {
  winnerSeat: number;
  landlordSeat: number;
  plays: readonly number[];
  baseScore: number;
  /** Includes the winning bid and all bombs, before spring. */
  multiplier: number;
  bombCount: number;
}

export function computeSettlement(input: SettlementInput) {
  const { winnerSeat, landlordSeat, plays, baseScore, bombCount } = input;
  const landlordWon = winnerSeat === landlordSeat;
  const spring = landlordWon
    ? plays.every((count, seat) => seat === landlordSeat || count === 0)
    : plays[landlordSeat] === 1;
  const multiplier = input.multiplier * (spring ? 2 : 1);
  const unit = baseScore * multiplier;
  const farmerDelta = landlordWon ? -unit : unit;
  const deltas = plays.map((_, seat) => seat === landlordSeat ? -farmerDelta * (plays.length - 1) : farmerDelta);
  return { spring, multiplier, unit, deltas, bombCount };
}
