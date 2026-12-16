import assert from "node:assert/strict";
import { test } from "node:test";
import type { WhoamiView } from "@resenhark/shared";
import { project } from "./project.js";
import { drawn, game, openRound, playerIds, wordOf, write } from "./test-helpers.js";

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
