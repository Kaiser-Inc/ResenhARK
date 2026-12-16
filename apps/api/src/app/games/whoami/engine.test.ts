import assert from "node:assert/strict";
import { test } from "node:test";
import { SYSTEM_ACTOR } from "../system.js";
import { COUNTDOWN_MS, nextDeadline, tick } from "./engine.js";
import { ROUND_MS, act, ctxAt, errorOf, game, openRound, write } from "./test-helpers.js";

test("a game starts waiting for words, with no deadline", () => {
  const { state, events } = game(3);
  assert.equal(state.phase, "writing");
  assert.equal(state.round, 1);
  assert.equal(nextDeadline(state), null);
  assert.deepEqual(events, [{ type: "game-started" }]);
});

test("the last word starts a 3 s countdown, then the round opens with its own deadline", () => {
  const two = write(game(3).state, ["p1", "p2"], 1000);
  assert.equal(two.phase, "writing");
  const { state, events } = act(two, "p3", { type: "write-word", word: "x" }, 1000);
  assert.equal(state.phase, "countdown");
  assert.equal(nextDeadline(state), 1000 + COUNTDOWN_MS);
  assert.deepEqual(events, [
    { type: "word-written", playerId: "p3" },
    { type: "countdown-started" },
  ]);
  assert.equal(tick(state, ctxAt(3999)).state.phase, "countdown");
  const open = tick(state, ctxAt(4000));
  assert.equal(open.state.phase, "guessing");
  assert.equal(nextDeadline(open.state), 4000 + ROUND_MS);
  assert.deepEqual(open.events, [{ type: "guessing-opened", round: 1 }]);
});

test("a word can change until the round opens, without restarting the countdown", () => {
  const counting = write(game(2).state, ["p1", "p2"], 0);
  const { state } = act(counting, "p1", { type: "write-word", word: "Outra" }, 2000);
  assert.equal(nextDeadline(state), COUNTDOWN_MS);
  const open = tick(state, ctxAt(COUNTDOWN_MS)).state;
  assert.equal(open.draw.find((d) => d.authorId === "p1")?.word, "Outra");
  assert.equal(
    errorOf(open, "p1", { type: "write-word", word: "Tarde" }, COUNTDOWN_MS),
    "wrong-phase",
  );
});

test("the room can start without who is missing once there are 2 words", () => {
  const one = write(game(3).state, ["p1"]);
  assert.equal(errorOf(one, SYSTEM_ACTOR, { type: "start-round" }), "not-enough-players");
  const two = write(one, ["p2"]);
  assert.equal(errorOf(two, "p1", { type: "start-round" }), "wrong-phase");
  const counting = act(two, SYSTEM_ACTOR, { type: "start-round" }).state;
  assert.equal(counting.phase, "countdown");
  const open = tick(counting, ctxAt(COUNTDOWN_MS)).state;
  assert.deepEqual(open.draw.map((d) => d.playerId).sort(), ["p1", "p2"]);
});

test("someone outside the game cannot write", () => {
  assert.equal(errorOf(game(2).state, "zed", { type: "write-word", word: "x" }), "not-a-player");
});

test("hours without a tick move one phase and count the round from now", () => {
  const counting = write(game(2).state, ["p1", "p2"], 0);
  const later = 5 * 60 * 60 * 1000;
  const { state } = tick(counting, ctxAt(later));
  assert.equal(state.phase, "guessing");
  assert.equal(nextDeadline(state), later + ROUND_MS);
});

test("the owner ending the game leaves no winner", () => {
  const { state, events } = act(openRound(2), SYSTEM_ACTOR, { type: "end" });
  assert.equal(state.phase, "game-over");
  assert.deepEqual(events, [{ type: "game-over", winners: [], reason: "ended" }]);
});
