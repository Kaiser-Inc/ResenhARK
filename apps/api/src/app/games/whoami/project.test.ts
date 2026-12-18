import assert from "node:assert/strict";
import { test } from "node:test";
import type { WhoamiView } from "@resenhark/shared";
import { COUNTDOWN_MS, TURN_REVEAL_MS, type WhoamiState, tick } from "./engine.js";
import { project } from "./project.js";
import {
  ROUND_MS,
  act,
  ctxAt,
  drawn,
  game,
  openRound,
  playerIds,
  spotCfg,
  wordOf,
  write,
} from "./test-helpers.js";

const sees = (view: WhoamiView, word: string) => JSON.stringify(view).includes(word);

test("while writing, each player gets only their own word back", () => {
  for (const state of [write(game(3).state, ["p1", "p2"]), write(game(3).state, playerIds(3))])
    for (const viewer of [...playerIds(3), "zed"]) {
      const view = project(state, viewer);
      for (const author of playerIds(3)) {
        const own = author === viewer && state.words[author] !== undefined;
        assert.equal(sees(view, wordOf(author)), own, `${viewer} on ${author}`);
      }
    }
  const view = project(write(game(3).state, ["p1"]), "p2");
  assert.equal(view.myWritten, null);
  assert.deepEqual(
    view.players.map((p) => p.wrote),
    [true, false, false],
  );
});

test("in the round, everyone sees every word and author but their own", () => {
  const state = openRound(4);
  for (const viewer of [...playerIds(4), "zed"]) {
    const view = project(state, viewer);
    for (const player of view.players) {
      const { word, authorId } = drawn(state, player.id);
      const hidden = player.id === viewer;
      assert.equal(player.hasWord, true);
      assert.equal(player.word, hidden ? null : word);
      assert.equal(player.authorId, hidden ? null : authorId);
      assert.equal(sees(view, word), !hidden, `${viewer} on ${player.id}`);
    }
  }
});

test("a player who wrote nothing has no word in the round", () => {
  const state = { ...openRound(3) };
  state.draw = state.draw.filter((d) => d.playerId !== "p3");
  const p3 = project(state, "p1").players.find((p) => p.id === "p3");
  assert.equal(p3?.hasWord, false);
  assert.equal(p3?.word, null);
});

const find = (view: WhoamiView, id: string) => view.players.find((p) => p.id === id);

test("solving shows the word and its author to who solved", () => {
  const s = openRound(3);
  const { word, authorId } = drawn(s, "p1");
  const { state } = act(s, "p1", { type: "guess", text: word }, COUNTDOWN_MS + 5000);
  const me = find(project(state, "p1"), "p1");
  assert.deepEqual([me?.word, me?.authorId, me?.solvedMs], [word, authorId, 5000]);
  assert.equal(sees(project(state, "p2"), drawn(s, "p2").word), false);
});

test("the reveal shows everything to everyone", () => {
  const state = tick(openRound(3), ctxAt(COUNTDOWN_MS + ROUND_MS)).state;
  for (const viewer of [...playerIds(3), "zed"]) {
    const view = project(state, viewer);
    for (const p of view.players) {
      assert.equal(p.word, drawn(state, p.id).word);
      assert.equal(p.authorId, drawn(state, p.id).authorId);
      assert.equal(p.totalMs, ROUND_MS);
    }
    assert.equal(view.rounds.length, 1);
    assert.equal(view.ranking.length, 3);
  }
});

test("only the latest 20 guesses of each player go out, with the total", () => {
  let s = openRound(2);
  for (let i = 0; i < 25; i++)
    s = act(s, "p1", { type: "guess", text: `errado ${i}` }, COUNTDOWN_MS + i * 3000).state;
  const p1 = find(project(s, "p2"), "p1");
  assert.equal(p1?.guessCount, 25);
  assert.deepEqual([p1?.guesses.length, p1?.guesses[0]?.text], [20, "errado 5"]);
  assert.equal(project(s, "p1").cooldownUntil, COUNTDOWN_MS + 24 * 3000 + 3000);
  assert.equal(project(s, "p2").cooldownUntil, null);
});

test("a viewer gets all their questions and the latest 5 of each other player", () => {
  let s = openRound(3);
  for (let i = 0; i < 8; i++)
    for (const id of playerIds(3))
      s = act(s, id, { type: "ask", text: `${id} ${i}` }, COUNTDOWN_MS + i * 2000).state;
  const asked = (viewer: string, asker: string) =>
    project(s, viewer)
      .questions.filter((q) => q.askerId === asker)
      .map((q) => q.text);
  assert.equal(asked("p1", "p1").length, 8);
  assert.deepEqual(asked("p1", "p2"), ["p2 3", "p2 4", "p2 5", "p2 6", "p2 7"]);
  assert.equal(project(s, "zed").questions.length, 15);
});

test("answers are grouped by option, tips apart", () => {
  let s = act(openRound(4), "p1", { type: "ask", text: "?" }, COUNTDOWN_MS).state;
  const questionId = s.questions[0]?.id as string;
  for (const [id, answer] of [
    ["p2", { kind: "quick", value: "yes" }],
    ["p3", { kind: "quick", value: "yes" }],
    ["p4", { kind: "tip", text: "quase" }],
  ] as const)
    s = act(s, id, { type: "answer", questionId, answer }, COUNTDOWN_MS).state;
  const q = project(s, "p1").questions[0];
  assert.deepEqual(q?.quick, { yes: ["p2", "p3"], no: [], kinda: [] });
  assert.deepEqual(q?.tips, [{ playerId: "p4", text: "quase" }]);
});

test("a full room with a busy round stays under 100 KB per viewer", (t) => {
  const ids = playerIds(12);
  let s: WhoamiState = openRound(12, COUNTDOWN_MS, { mode: "rotation", minutes: 7, rounds: 3 });
  for (let i = 0; i < 25; i++)
    for (const id of ids)
      s = act(
        s,
        id,
        { type: "guess", text: `${i} `.padEnd(40, "x") },
        COUNTDOWN_MS + i * 3000,
      ).state;
  for (let i = 0; i < 30; i++)
    for (const id of ids)
      s = act(
        s,
        id,
        { type: "ask", text: `${i} `.padEnd(120, "x") },
        COUNTDOWN_MS + i * 3000,
      ).state;
  // Answered straight in the state: 3960 applies only to fill it would dominate the suite.
  for (const q of s.questions)
    q.answers = ids
      .filter((id) => id !== q.askerId)
      .map((playerId, i) => ({
        playerId,
        answer: i % 4 ? { kind: "quick", value: "yes" } : { kind: "tip", text: "y".repeat(80) },
      }));
  const bytes = Buffer.byteLength(JSON.stringify(project(s, "p1")));
  t.diagnostic(`payload: ${bytes} bytes`);
  assert.ok(bytes < 100_000, `${bytes} bytes`);
});

const spotOpen = () => openRound(3, COUNTDOWN_MS, spotCfg);

test("CA16: in spotlight a word stays hidden from its player until their turn ends", () => {
  const s = spotOpen();
  const [first, second] = s.turns as [string, string];
  const wordFor = (state: WhoamiState, id: string) => wordOf(drawn(state, id).authorId);
  assert.equal(sees(project(s, second), wordFor(s, second)), false);
  assert.equal(sees(project(s, first), wordFor(s, first)), false);
  const ended = act(s, first, { type: "give-up" }, COUNTDOWN_MS + 1000).state;
  assert.equal(project(ended, first).players.find((p) => p.id === first)?.word, wordFor(s, first));
  const counting = tick(ended, ctxAt(COUNTDOWN_MS + 1000 + TURN_REVEAL_MS)).state;
  assert.equal(sees(project(counting, first), wordFor(s, first)), true);
  assert.equal(sees(project(counting, second), wordFor(s, second)), false);
});

test("in spotlight everyone gets all of the focus's questions", () => {
  let s = spotOpen();
  const focus = s.focus as string;
  for (let i = 0; i < 8; i++)
    s = act(s, focus, { type: "ask", text: `q${i}` }, COUNTDOWN_MS + i * 2000).state;
  for (const viewer of [...playerIds(3), "zed"])
    assert.equal(project(s, viewer).questions.length, 8);
});

test("the view carries the mode, the order and the focus", () => {
  const s = spotOpen();
  const view = project(s, "p1");
  assert.deepEqual(view.config, spotCfg);
  assert.deepEqual(view.turns, s.turns);
  assert.equal(view.focus, s.focus);
});

test("a game saved before the modes existed projects as rotation, with no turns", () => {
  const { turns: _t, focus: _f, ...old } = openRound(3);
  const legacy = { ...old, config: { minutes: 3, rounds: 2 } } as unknown as WhoamiState;
  const view = project(legacy, "p1");
  assert.equal(view.config.mode, "rotation");
  assert.deepEqual(view.turns, []);
  assert.equal(view.focus, null);
});
