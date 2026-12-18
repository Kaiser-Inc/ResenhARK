import assert from "node:assert/strict";
import { test } from "node:test";
import { SYSTEM_ACTOR } from "../system.js";
import {
  COUNTDOWN_MS,
  REVEAL_MS,
  TURN_REVEAL_MS,
  type WhoamiState,
  nextDeadline,
  ranking,
  tick,
} from "./engine.js";
import {
  ROUND_MS,
  act,
  ctxAt,
  drawn,
  errorOf,
  game,
  openRound,
  playerIds,
  spotCfg,
  wordOf,
  write,
} from "./test-helpers.js";

const T0 = COUNTDOWN_MS;
const open = (n = 3) => openRound(n, T0, spotCfg);
const focusOf = (s: WhoamiState) => {
  if (!s.focus) throw new Error("no focus");
  return s.focus;
};
const solveFocus = (s: WhoamiState, now: number) => {
  const id = focusOf(s);
  return act(s, id, { type: "guess", text: wordOf(drawn(s, id).authorId) }, now);
};
/** From the end of a turn to the next one open: the 5 s reveal, then the 3 s countdown. */
const nextTurn = (s: WhoamiState, endedAt: number) => {
  const counting = tick(s, ctxAt(endedAt + TURN_REVEAL_MS)).state;
  return tick(counting, ctxAt(endedAt + TURN_REVEAL_MS + COUNTDOWN_MS));
};

test("CA5: the round opens the first turn, in an order drawn among who has a word", () => {
  const s = open();
  assert.deepEqual([...s.turns].sort(), ["p1", "p2", "p3"]);
  assert.equal(s.focus, s.turns[0]);
  assert.equal(s.phase, "guessing");
  assert.equal(nextDeadline(s), T0 + ROUND_MS);
});

test("CA5: the opening events name the round and whose turn it is", () => {
  const written = write(game(3, spotCfg).state, playerIds(3));
  const { state, events } = tick(written, ctxAt(COUNTDOWN_MS));
  assert.deepEqual(events, [
    { type: "guessing-opened", round: 1 },
    { type: "turn-opened", playerId: focusOf(state) },
  ]);
});

test("CA7: only the focus asks, guesses or gives up", () => {
  const s = open();
  const other = s.turns[1] as string;
  assert.equal(errorOf(s, other, { type: "guess", text: "x" }, T0), "not-your-turn");
  assert.equal(errorOf(s, other, { type: "ask", text: "Sou real?" }, T0), "not-your-turn");
  assert.equal(errorOf(s, other, { type: "give-up" }, T0), "not-your-turn");
});

test("CA7: the others answer the focus's questions", () => {
  const s = open();
  const asked = act(s, focusOf(s), { type: "ask", text: "Sou real?" }, T0).state;
  const question = asked.questions[0];
  assert.ok(question);
  const answered = act(
    asked,
    s.turns[1] as string,
    { type: "answer", questionId: question.id, answer: { kind: "quick", value: "yes" } },
    T0,
  ).state;
  assert.equal(answered.questions[0]?.answers.length, 1);
});

test("CA8: a solve ends the turn, shows the word for 5 s, then counts down to the next", () => {
  const s = open();
  const first = focusOf(s);
  const { state, events } = solveFocus(s, T0 + 30_000);
  assert.deepEqual(events, [
    { type: "word-solved", playerId: first, ms: 30_000 },
    { type: "turn-ended", playerId: first, ms: 30_000 },
  ]);
  assert.equal(state.phase, "turn-reveal");
  assert.equal(state.focus, first);
  assert.equal(nextDeadline(state), T0 + 30_000 + TURN_REVEAL_MS);
  const counting = tick(state, ctxAt(T0 + 30_000 + TURN_REVEAL_MS)).state;
  assert.equal(counting.phase, "countdown");
  assert.equal(counting.focus, s.turns[1]);
});

test("CA6: each turn's clock starts at 0 when it opens", () => {
  const solved = solveFocus(open(), T0 + 30_000).state;
  const at = T0 + 30_000 + TURN_REVEAL_MS + COUNTDOWN_MS;
  const { state, events } = nextTurn(solved, T0 + 30_000);
  assert.equal(state.phase, "guessing");
  assert.deepEqual(events, [{ type: "turn-opened", playerId: focusOf(state) }]);
  assert.equal(nextDeadline(state), at + ROUND_MS);
  const missed = act(state, focusOf(state), { type: "guess", text: "nope" }, at + 7_000).state;
  assert.equal(missed.guesses.at(-1)?.atMs, 7_000);
});

test("CA9: time running out ends the turn with no time", () => {
  const s = open();
  const { state, events } = tick(s, ctxAt(T0 + ROUND_MS));
  assert.deepEqual(events, [{ type: "turn-ended", playerId: focusOf(s), ms: null }]);
  assert.equal(state.phase, "turn-reveal");
  assert.equal(state.solved[focusOf(s)], undefined);
});

test("CA10: the focus giving up ends the turn with no time", () => {
  const s = open();
  const { state, events } = act(s, focusOf(s), { type: "give-up" }, T0 + 10_000);
  assert.deepEqual(events, [{ type: "turn-ended", playerId: focusOf(s), ms: null }]);
  assert.equal(state.phase, "turn-reveal");
});

test("CA11: skipping is the system's, and only while a turn is open", () => {
  const s = open();
  assert.equal(errorOf(s, "p1", { type: "skip-turn" }, T0), "wrong-phase");
  const { state, events } = act(s, SYSTEM_ACTOR, { type: "skip-turn" }, T0 + 1_000);
  assert.deepEqual(events, [{ type: "turn-ended", playerId: focusOf(s), ms: null }]);
  assert.equal(errorOf(state, SYSTEM_ACTOR, { type: "skip-turn" }, T0 + 1_000), "wrong-phase");
});

test("CA13: the focus leaving ends the turn at once and the next one counts down", () => {
  const s = open();
  const { state, events } = act(s, SYSTEM_ACTOR, { type: "remove", playerId: focusOf(s) }, T0);
  assert.deepEqual(events, [
    { type: "turn-ended", playerId: focusOf(s), ms: null },
    { type: "countdown-started" },
  ]);
  assert.equal(state.phase, "countdown");
  assert.equal(state.focus, s.turns[1]);
  assert.deepEqual(state.turns, s.turns.slice(1));
});

test("CA13: someone leaving before their turn drops out of the order", () => {
  const s = open(4);
  const last = s.turns[3] as string;
  const { state } = act(s, SYSTEM_ACTOR, { type: "remove", playerId: last }, T0);
  assert.deepEqual(state.turns, s.turns.slice(0, 3));
  assert.equal(state.focus, s.focus);
  assert.equal(state.phase, "guessing");
});

test("leaving during the countdown between turns keeps the round going", () => {
  const solved = solveFocus(open(4), T0 + 1_000).state;
  const counting = tick(solved, ctxAt(T0 + 1_000 + TURN_REVEAL_MS)).state;
  const done = solved.turns[0] as string;
  const { state } = act(counting, SYSTEM_ACTOR, { type: "remove", playerId: done }, T0 + 7_000);
  assert.equal(state.phase, "countdown");
  assert.equal(state.focus, counting.focus);
});

test("CA14: the last turn goes straight to the 15 s round reveal, with every turn's time", () => {
  let s = open(2);
  const [first, second] = s.turns as [string, string];
  s = solveFocus(s, T0 + 20_000).state;
  s = nextTurn(s, T0 + 20_000).state;
  const at = T0 + 20_000 + TURN_REVEAL_MS + COUNTDOWN_MS;
  const { state, events } = act(s, second, { type: "give-up" }, at + 5_000);
  assert.equal(state.phase, "reveal");
  assert.equal(nextDeadline(state), at + 5_000 + REVEAL_MS);
  assert.deepEqual(events, [
    { type: "turn-ended", playerId: second, ms: null },
    { type: "whoami-revealed", round: 1 },
  ]);
  const results = state.results[0]?.results ?? [];
  assert.equal(results.find((r) => r.playerId === first)?.ms, 20_000);
  assert.equal(results.find((r) => r.playerId === second)?.ms, null);
  assert.equal(ranking(state).find((r) => r.playerId === second)?.totalMs, ROUND_MS);
});

test("a refused guess accepted during a later turn counts without ending that turn", () => {
  let s = open(3);
  const first = focusOf(s);
  s = act(s, first, { type: "guess", text: "quase" }, T0 + 9_000).state;
  const guessId = s.guesses[0]?.id as string;
  s = act(s, first, { type: "give-up" }, T0 + 10_000).state;
  s = nextTurn(s, T0 + 10_000).state;
  const author = drawn(s, first).authorId;
  const { state } = act(s, author, { type: "accept-guess", guessId }, T0 + 20_000);
  assert.equal(state.solved[first], 9_000);
  assert.equal(state.phase, "guessing");
  assert.equal(state.focus, s.focus);
});

test("the next round starts writing with no order", () => {
  let s = open(2);
  s = act(s, focusOf(s), { type: "give-up" }, T0).state;
  s = nextTurn(s, T0).state;
  const at = T0 + TURN_REVEAL_MS + COUNTDOWN_MS;
  s = act(s, focusOf(s), { type: "give-up" }, at).state;
  const writing = tick(s, ctxAt(at + REVEAL_MS)).state;
  assert.equal(writing.phase, "writing");
  assert.deepEqual(writing.turns, []);
  assert.equal(writing.focus, null);
});

test("a game saved before the modes existed still runs", () => {
  const { turns: _t, focus: _f, ...old } = openRound(3);
  const legacy = old as WhoamiState;
  assert.equal(
    act(legacy, SYSTEM_ACTOR, { type: "remove", playerId: "p3" }, T0).state.phase,
    "guessing",
  );
  assert.equal(tick(legacy, ctxAt(T0 + ROUND_MS)).state.phase, "reveal");
});

test("rotation has no turns, and nobody can give up or be skipped", () => {
  const s = openRound(3);
  assert.deepEqual(s.turns, []);
  assert.equal(errorOf(s, "p1", { type: "give-up" }, T0), "wrong-phase");
  assert.equal(errorOf(s, SYSTEM_ACTOR, { type: "skip-turn" }, T0), "wrong-phase");
});
