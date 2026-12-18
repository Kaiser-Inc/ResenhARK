import type { WhoamiConfig, WhoamiEvent } from "@resenhark/shared";
import { fixedCtx } from "../hitline/test-deck.js";
import type { Ctx } from "../system.js";
import {
  COUNTDOWN_MS,
  type EngineResult,
  type WhoamiAction,
  type WhoamiState,
  apply,
  create,
  tick,
} from "./engine.js";

export const cfg: WhoamiConfig = { mode: "rotation", minutes: 3, rounds: 2 };
export const spotCfg: WhoamiConfig = { mode: "spotlight", minutes: 3, rounds: 2 };
/** Also one spotlight turn, as both configs use 3 minutes. */
export const ROUND_MS = 180_000;

// One id sequence for the whole file, so guesses and questions never share an id.
let ids = 0;
export const ctxAt = (now: number): Ctx => ({ ...fixedCtx(now), newId: () => `n${++ids}` });

/** The words look like nothing else in a view, so a leak shows up in its JSON. */
export const wordOf = (authorId: string) => `secret-of-${authorId}`;
export const playerIds = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

export const game = (n = 3, config: WhoamiConfig = cfg) => create(config, playerIds(n));

export function act(
  s: WhoamiState,
  actor: string,
  action: WhoamiAction,
  now = 0,
): { state: WhoamiState; events: WhoamiEvent[] } {
  const r: EngineResult = apply(s, actor, action, ctxAt(now));
  if (!r.ok) throw new Error(`expected ok, got ${r.error}`);
  return r;
}

export const errorOf = (s: WhoamiState, actor: string, action: WhoamiAction, now = 0) => {
  const r = apply(s, actor, action, ctxAt(now));
  return r.ok ? null : r.error;
};

export function write(s: WhoamiState, authors: string[], now = 0): WhoamiState {
  return authors.reduce(
    (cur, id) => act(cur, id, { type: "write-word", word: wordOf(id) }, now).state,
    s,
  );
}

/** A round open at `at`, with a word for each of the `n` players. */
export function openRound(n = 3, at = COUNTDOWN_MS, config: WhoamiConfig = cfg): WhoamiState {
  const written = write(game(n, config).state, playerIds(n), at - COUNTDOWN_MS);
  return tick(written, ctxAt(at)).state;
}

export const drawn = (s: WhoamiState, playerId: string) => {
  const found = s.draw.find((d) => d.playerId === playerId);
  if (!found) throw new Error(`${playerId} has no word`);
  return found;
};
