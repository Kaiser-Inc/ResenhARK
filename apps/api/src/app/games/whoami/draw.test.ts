import assert from "node:assert/strict";
import { test } from "node:test";
import { type Assignment, drawWords } from "./draw.js";

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 2 ** 32;
    return state / 2 ** 32;
  };
}
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

function assertValid(draw: Assignment[], authors: string[]) {
  assert.deepEqual(draw.map((d) => d.authorId).sort(), [...authors].sort());
  assert.deepEqual(draw.map((d) => d.playerId).sort(), [...authors].sort());
  for (const d of draw) assert.notEqual(d.playerId, d.authorId);
}

const repeats = (draw: Assignment[], previous: Assignment[]) =>
  draw.filter((d) => previous.some((p) => p.playerId === d.playerId && p.authorId === d.authorId));

test("every author gives one word and gets one written by someone else", () => {
  for (let n = 2; n <= 12; n++)
    for (let seed = 1; seed <= 200; seed++)
      assertValid(drawWords(ids(n), [], seeded(seed)), ids(n));
});

test("with 3 or more authors no pair repeats from the previous round", () => {
  for (let n = 3; n <= 12; n++)
    for (let seed = 1; seed <= 200; seed++) {
      const rng = seeded(seed);
      const first = drawWords(ids(n), [], rng);
      const second = drawWords(ids(n), first, rng);
      assertValid(second, ids(n));
      assert.deepEqual(repeats(second, first), [], `${n} players, seed ${seed}`);
    }
});

test("two authors swap words again in the next round", () => {
  const first = drawWords(ids(2), [], seeded(1));
  assertValid(drawWords(ids(2), first, seeded(2)), ids(2));
});

test("a constant rng still ends with a valid draw that avoids the previous pairs", () => {
  for (let n = 3; n <= 12; n++) {
    const first = drawWords(ids(n), [], () => 0.5);
    const second = drawWords(ids(n), first, () => 0.5);
    assertValid(second, ids(n));
    assert.deepEqual(repeats(second, first), [], `${n} players`);
  }
});
