import { shuffle } from "../../core/shuffle.js";

/** `playerId` has to guess the word `authorId` wrote. */
export type Assignment = { playerId: string; authorId: string };

const MAX_TRIES = 50;

/**
 * Everyone gets the word of the author before them in a random cycle, so nobody gets their own.
 * Cycles that repeat a pair of `previous` are avoided; with 2 authors that is impossible.
 */
export function drawWords(
  authors: string[],
  previous: Assignment[],
  rng: () => number,
): Assignment[] {
  const cycle = (order: string[]): Assignment[] =>
    order.map((authorId, i) => ({ authorId, playerId: order[(i + 1) % order.length] }));
  const repeats = (draw: Assignment[]) =>
    draw.filter((d) => previous.some((p) => p.authorId === d.authorId && p.playerId === d.playerId))
      .length;

  let best = cycle(shuffle(authors, rng));
  for (let i = 1; i < MAX_TRIES && repeats(best) > 0; i++) {
    const next = cycle(shuffle(authors, rng));
    if (repeats(next) < repeats(best)) best = next;
  }
  // Reversing a cycle of 3 or more changes every pair in it, whatever the rng does.
  const reversed = best.map(({ playerId, authorId }) => ({
    playerId: authorId,
    authorId: playerId,
  }));
  return repeats(reversed) < repeats(best) ? reversed : best;
}
