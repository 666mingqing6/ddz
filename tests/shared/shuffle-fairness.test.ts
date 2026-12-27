import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createDeck, shuffle } from "../../shared/cards";

const trials = 100_000;
const sizes = [1, 2] as const;
// Three families per deck. A union bound needs no independence between rows.
const comparisons = sizes.reduce((sum, decks) => sum + 3 * 54 * decks, 0);
const tail = Math.log(comparisons / 1e-4);

function checkRows(label: string, rows: Uint32Array[]) {
  const bins = rows[0].length;
  const df = bins - 1;
  const expected = trials / bins;
  // Pearson's asymptotic chi-square reference, with a conservative upper
  // threshold P(X >= df + 2 sqrt(df*t) + 2t) <= exp(-t) for X ~ chi²(df).
  const cutoff = df + 2 * Math.sqrt(df * tail) + 2 * tail;
  let max = 0;
  let worst = 0;
  for (const [i, row] of rows.entries()) {
    expect(row.reduce((sum, count) => sum + count, 0)).toBe(trials);
    const chi2 = row.reduce((sum, count) => sum + (count - expected) ** 2 / expected, 0);
    expect(chi2, `${label} row ${i}, df=${df}`).toBeLessThan(cutoff);
    if (chi2 > max) {
      max = chi2;
      worst = i;
    }
  }
  console.log(`${label}: max χ²=${max.toFixed(3)} row=${worst} df=${df} cutoff=${cutoff.toFixed(3)}`);
}

describe("shuffle fairness", () => {
  it("uses crypto.getRandomValues for shuffling and the opening seat, without Math.random", () => {
    const cards = readFileSync(new URL("../../shared/cards.ts", import.meta.url), "utf8");
    const room = readFileSync(new URL("../../worker/room.ts", import.meta.url), "utf8");
    const weak = /\bMath\s*(?:\.\s*random\b|\[\s*["']random["']\s*\])/;
    expect(cards).not.toMatch(weak);
    expect(room).not.toMatch(weak);
    expect(cards).toMatch(/\bcrypto\.getRandomValues\s*\(/);
    expect(room).toMatch(/\bshuffle\s*\(\s*createDeck\s*\([^)]+\)\s*\)/);
    expect(room).toMatch(/\.turn\s*=\s*randomInt\s*\(\s*room\.seats\.length\s*\)/);

    // Check the default runtime path too. Rejection sampling may need extra draws.
    const draws = vi.spyOn(crypto, "getRandomValues");
    try {
      const deck = createDeck();
      shuffle(deck);
      expect(draws.mock.calls.length).toBeGreaterThanOrEqual(deck.length - 1);
    } finally {
      draws.mockRestore();
    }
  });

  it.each(sizes)("checks 100,000 real shuffles of %i deck(s)", decks => {
    const deck = createDeck(decks);
    const n = deck.length;
    const index = new Map(deck.map((card, i) => [card.id, i]));
    expect(index.size).toBe(54 * decks);
    const positions = deck.map(() => new Uint32Array(n));
    const cards = deck.map(() => new Uint32Array(n));
    const neighbors = deck.map(() => new Uint32Array(n - 1));
    const seen = new Uint32Array(n);
    for (let trial = 1; trial <= trials; trial++) {
      const shuffled = shuffle(deck);
      if (shuffled.length !== n) throw new Error(`Wrong deck size on shuffle ${trial}`);
      // Wrap the last card to the first. Each card has one successor per shuffle,
      // uniform over n-1 other ids. Rotating a fixed deck would fail this check.
      let prev = index.get(shuffled[n - 1].id)!;
      for (let pos = 0; pos < n; pos++) {
        const id = index.get(shuffled[pos].id);
        if (id === undefined || seen[id] === trial) throw new Error(`Invalid permutation on shuffle ${trial}`);
        seen[id] = trial;
        positions[pos][id]++;
        cards[id][pos]++;
        neighbors[prev][id < prev ? id : id - 1]++;
        prev = id;
      }
    }
    checkRows(`${n} cards / position`, positions);
    checkRows(`${n} cards / card`, cards);
    checkRows(`${n} cards / successor`, neighbors);
  }, 120_000);
});
