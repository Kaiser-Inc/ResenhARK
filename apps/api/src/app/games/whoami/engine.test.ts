import assert from "node:assert/strict";
import { test } from "node:test";
import { SYSTEM_ACTOR } from "../system.js";
import {
  COUNTDOWN_MS,
  REVEAL_MS,
  type WhoamiState,
  nextDeadline,
  ranking,
  tick,
} from "./engine.js";
import { ROUND_MS, act, ctxAt, drawn, errorOf, game, openRound, write } from "./test-helpers.js";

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

const guess = (s: WhoamiState, id: string, text: string, now: number) =>
  act(s, id, { type: "guess", text }, now);
/** Everyone in `ids` solves their own word at `now`. */
const solve = (s: WhoamiState, ids: string[], now: number) =>
  ids.reduce((cur, id) => guess(cur, id, drawn(cur, id).word, now).state, s);
const START = COUNTDOWN_MS;

test("a right guess records the time since the round opened", () => {
  const s = openRound(3);
  const { state, events } = guess(s, "p1", drawn(s, "p1").word.toUpperCase(), START + 42_000);
  assert.equal(state.solved.p1, 42_000);
  assert.deepEqual(events, [{ type: "word-solved", playerId: "p1", ms: 42_000 }]);
  assert.equal(
    errorOf(state, "p1", { type: "guess", text: "x" }, START + 50_000),
    "already-guessed",
  );
});

test("a wrong guess is kept and blocks the next one for 3 s", () => {
  const s = openRound(3);
  const { state, events } = guess(s, "p1", "nada a ver", START + 1000);
  assert.deepEqual(events, [{ type: "guess-missed", playerId: "p1" }]);
  assert.equal(state.guesses[0]?.text, "nada a ver");
  assert.equal(state.guesses[0]?.atMs, 1000);
  assert.equal(errorOf(state, "p1", { type: "guess", text: "y" }, START + 3999), "cooldown");
  assert.equal(errorOf(state, "p2", { type: "guess", text: "y" }, START + 1000), null);
  assert.equal(guess(state, "p1", "y", START + 4000).state.guesses.length, 2);
});

test("guessing needs an open round and a word of your own", () => {
  assert.equal(errorOf(game(2).state, "p1", { type: "guess", text: "x" }), "wrong-phase");
  const two = act(write(game(3).state, ["p1", "p2"]), SYSTEM_ACTOR, { type: "start-round" }).state;
  const open = tick(two, ctxAt(START)).state;
  assert.equal(errorOf(open, "p3", { type: "guess", text: "x" }, START), "no-word");
});

test("the last solve reveals the round at once", () => {
  const s = solve(openRound(3), ["p1", "p2"], START + 1000);
  assert.equal(s.phase, "guessing");
  const { state, events } = guess(s, "p3", drawn(s, "p3").word, START + 2000);
  assert.equal(state.phase, "reveal");
  assert.equal(nextDeadline(state), START + 2000 + REVEAL_MS);
  assert.deepEqual(events.at(-1), { type: "whoami-revealed", round: 1 });
});

test("the time limit reveals the round, then the next one starts with writing", () => {
  const solved = solve(openRound(3), ["p1"], START + 1000);
  const end = START + ROUND_MS;
  assert.equal(tick(solved, ctxAt(end - 1)).state.phase, "guessing");
  const revealed = tick(solved, ctxAt(end)).state;
  assert.equal(revealed.phase, "reveal");
  assert.deepEqual(
    revealed.results[0]?.results.map((r) => [r.playerId, r.ms]),
    [
      ["p1", 1000],
      ["p2", null],
      ["p3", null],
    ],
  );
  const next = tick(revealed, ctxAt(end + REVEAL_MS));
  assert.equal(next.state.phase, "writing");
  assert.equal(next.state.round, 2);
  assert.equal(nextDeadline(next.state), null);
  assert.deepEqual(next.events, [{ type: "writing-opened", round: 2 }]);
});

test("a room nobody watches still runs the round out and stops at writing", () => {
  let s = openRound(2);
  for (const id of ["p1", "p2"]) s = act(s, id, { type: "set-online", online: false }, START).state;
  assert.equal(nextDeadline(s), START + ROUND_MS);
  const hours = START + 5 * 60 * 60 * 1000;
  s = tick(s, ctxAt(hours)).state;
  assert.equal(s.phase, "reveal");
  s = tick(s, ctxAt(hours + REVEAL_MS)).state;
  assert.equal(s.phase, "writing");
  assert.equal(nextDeadline(s), null);
});

test("the round after the last one is the podium, with the lowest total on top", () => {
  const s = solve(
    openRound(3, START, { mode: "rotation", minutes: 3, rounds: 1 }),
    ["p1", "p2"],
    START + 60_000,
  );
  const revealed = tick(s, ctxAt(START + ROUND_MS)).state;
  const over = tick(revealed, ctxAt(START + ROUND_MS + REVEAL_MS));
  assert.equal(over.state.phase, "game-over");
  assert.deepEqual(over.events, [
    { type: "game-over", winners: ["p1", "p2"], reason: "rounds-done" },
  ]);
  assert.deepEqual(ranking(over.state), [
    { playerId: "p1", position: 1, totalMs: 60_000, solved: 1 },
    { playerId: "p2", position: 1, totalMs: 60_000, solved: 1 },
    { playerId: "p3", position: 3, totalMs: ROUND_MS, solved: 0 },
  ]);
});

test("a player without a word adds the full round", () => {
  const two = act(write(game(3).state, ["p1", "p2"]), SYSTEM_ACTOR, { type: "start-round" }).state;
  const s = solve(tick(two, ctxAt(START)).state, ["p1", "p2"], START + 1000);
  assert.equal(s.phase, "reveal");
  assert.deepEqual(s.results[0]?.results[2], {
    playerId: "p3",
    word: null,
    authorId: null,
    ms: null,
  });
  assert.equal(ranking(s).find((r) => r.playerId === "p3")?.totalMs, ROUND_MS);
});

test("a game nobody solved has no winner", () => {
  const revealed = tick(
    openRound(2, START, { mode: "rotation", minutes: 3, rounds: 1 }),
    ctxAt(START + ROUND_MS),
  );
  const over = tick(revealed.state, ctxAt(START + ROUND_MS + REVEAL_MS)).state;
  assert.deepEqual(over.winners, []);
  assert.equal(over.endReason, "rounds-done");
});

test("ending mid-round drops that round and crowns nobody", () => {
  const s = solve(openRound(3), ["p1"], START + 1000);
  const over = act(s, SYSTEM_ACTOR, { type: "end" }, START + 2000).state;
  assert.deepEqual(over.results, []);
  assert.deepEqual(over.winners, []);
  assert.equal(over.endReason, "ended");
});

test("the author accepts a refused guess, which counts from when it was sent", () => {
  const s = guess(openRound(3), "p1", "Edson Arantes", START + 30_000).state;
  const guessId = s.guesses[0]?.id as string;
  const { authorId } = drawn(s, "p1");
  const stranger = ["p2", "p3"].find((id) => id !== authorId) as string;
  const accept = { type: "accept-guess", guessId } as const;
  assert.equal(errorOf(s, stranger, accept, START + 90_000), "not-author");
  assert.equal(errorOf(s, "p1", accept, START + 90_000), "not-author");
  const { state, events } = act(s, authorId, accept, START + 90_000);
  assert.equal(state.solved.p1, 30_000);
  assert.deepEqual(events, [{ type: "word-solved", playerId: "p1", ms: 30_000 }]);
  assert.equal(errorOf(state, authorId, accept, START + 91_000), "already-guessed");
  assert.equal(
    errorOf(s, authorId, { type: "accept-guess", guessId: "nope" }, START + 90_000),
    "invalid-target",
  );
});

test("accepting during the reveal fixes the result and the total", () => {
  const s = guess(openRound(3), "p1", "Edson Arantes", START + 30_000).state;
  const guessId = s.guesses[0]?.id as string;
  const { authorId } = drawn(s, "p1");
  const revealed = tick(s, ctxAt(START + ROUND_MS)).state;
  assert.equal(ranking(revealed).find((r) => r.playerId === "p1")?.totalMs, ROUND_MS);
  const accept = { type: "accept-guess", guessId } as const;
  const fixed = act(revealed, authorId, accept, START + ROUND_MS + 1000).state;
  assert.equal(fixed.phase, "reveal");
  assert.equal(nextDeadline(fixed), START + ROUND_MS + REVEAL_MS);
  assert.equal(ranking(fixed)[0]?.playerId, "p1");
  assert.equal(ranking(fixed)[0]?.totalMs, 30_000);
  const next = tick(revealed, ctxAt(START + ROUND_MS + REVEAL_MS)).state;
  assert.equal(errorOf(next, authorId, accept, START + ROUND_MS + REVEAL_MS), "wrong-phase");
});

test("an accepted guess that solves the last word reveals the round", () => {
  const missed = guess(openRound(3), "p1", "Edson Arantes", START + 1000).state;
  const s = solve(missed, ["p2", "p3"], START + 2000);
  const guessId = s.guesses[0]?.id as string;
  const { state } = act(
    s,
    drawn(s, "p1").authorId,
    { type: "accept-guess", guessId },
    START + 3000,
  );
  assert.equal(state.phase, "reveal");
});

const remove = (s: WhoamiState, playerId: string, now: number) =>
  act(s, SYSTEM_ACTOR, { type: "remove", playerId }, now);

test("a word stays in play after its author leaves", () => {
  const s = openRound(4);
  const { authorId, word } = drawn(s, "p1");
  const { state } = remove(s, authorId, START + 1000);
  assert.equal(drawn(state, "p1").word, word);
  assert.equal(guess(state, "p1", word, START + 2000).state.solved.p1, 2000);
  assert.equal(
    ranking(state).some((r) => r.playerId === authorId),
    false,
  );
});

test("the round closes when the only one still guessing leaves", () => {
  const s = solve(openRound(3), ["p1", "p2"], START + 1000);
  assert.equal(remove(s, "p3", START + 2000).state.phase, "reveal");
});

test("leaving before the draw drops the word", () => {
  const waiting = write(game(3).state, ["p1", "p2"]);
  assert.equal(remove(waiting, "p3", 0).state.phase, "countdown");
  const counting = act(waiting, SYSTEM_ACTOR, { type: "start-round" }).state;
  const back = remove(counting, "p1", 1000).state;
  assert.equal(back.phase, "writing");
  assert.equal(nextDeadline(back), null);
  assert.deepEqual(Object.keys(back.words), ["p2"]);
});

test("with one player left the game ends, won only by a closed round", () => {
  const open = solve(openRound(2), ["p1"], START + 1000);
  const early = remove(open, "p2", START + 2000);
  assert.deepEqual(early.events, [
    { type: "game-over", winners: [], reason: "not-enough-players" },
  ]);
  const closed = solve(open, ["p2"], START + 2000);
  assert.equal(closed.phase, "reveal");
  assert.deepEqual(remove(closed, "p2", START + 3000).state.winners, ["p1"]);
});

const ask = (s: WhoamiState, id: string, now: number, text = "É homem?") =>
  act(s, id, { type: "ask", text }, now).state;
const quick = (questionId: string, value: "yes" | "no") =>
  ({ type: "answer", questionId, answer: { kind: "quick", value } }) as const;
const tip = (questionId: string, text: string) =>
  ({ type: "answer", questionId, answer: { kind: "tip", text } }) as const;

test("questions are unlimited, 2 s apart", () => {
  const s = ask(openRound(2), "p1", START);
  assert.equal(errorOf(s, "p1", { type: "ask", text: "?" }, START + 1999), "cooldown");
  assert.equal(ask(s, "p1", START + 2000).questions.length, 2);
  assert.equal(ask(s, "p2", START).questions.length, 2);
});

test("each player has one answer per question, and a new one replaces it", () => {
  const s = ask(openRound(3), "p1", START);
  const q = s.questions[0]?.id as string;
  let next = act(s, "p2", quick(q, "yes"), START).state;
  next = act(next, "p2", quick(q, "no"), START).state;
  next = act(next, "p3", tip(q, "Já foi"), START).state;
  assert.deepEqual(next.questions[0]?.answers, [
    { playerId: "p2", answer: { kind: "quick", value: "no" } },
    { playerId: "p3", answer: { kind: "tip", text: "Já foi" } },
  ]);
  assert.equal(errorOf(s, "p1", quick(q, "yes"), START), "invalid-target");
  assert.equal(errorOf(s, "p2", quick("nope", "yes"), START), "invalid-target");
  assert.equal(errorOf(s, "zed", quick(q, "yes"), START), "not-a-player");
});

test("a tip with the asker's word is refused", () => {
  const s = ask(openRound(3), "p1", START);
  const q = s.questions[0]?.id as string;
  assert.equal(errorOf(s, "p2", tip(q, `é ${drawn(s, "p1").word}!`), START), "word-leak");
});

test("who solved still answers but no longer asks, nor needs answers", () => {
  const asked = ask(ask(openRound(3), "p1", START), "p2", START);
  const [mine, theirs] = asked.questions.map((q) => q.id) as [string, string];
  const s = solve(asked, ["p1"], START + 5000);
  assert.equal(errorOf(s, "p1", { type: "ask", text: "?" }, START + 9000), "already-guessed");
  assert.equal(errorOf(s, "p1", quick(theirs, "yes"), START + 9000), null);
  assert.equal(errorOf(s, "p3", quick(mine, "yes"), START + 9000), "already-guessed");
});

test("guesses and questions do not cross into the next round", () => {
  const s = ask(guess(openRound(2), "p1", "nada", START).state, "p1", START);
  const revealed = tick(s, ctxAt(START + ROUND_MS)).state;
  const next = tick(revealed, ctxAt(START + ROUND_MS + REVEAL_MS)).state;
  assert.deepEqual([next.guesses, next.questions, next.solved], [[], [], {}]);
});
