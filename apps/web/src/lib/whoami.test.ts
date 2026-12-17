import assert from "node:assert/strict";
import { test } from "node:test";
import type { WhoamiQuestionView, WhoamiView } from "@resenhark/shared";
import { formatClock, splitQuestions } from "./whoami";

test("times read as mm:ss", () => {
  assert.equal(formatClock(0), "00:00");
  assert.equal(formatClock(222_000), "03:42");
  assert.equal(formatClock(59_999), "00:59");
  assert.equal(formatClock(21 * 60_000), "21:00");
});

const question = (
  id: string,
  askerId: string,
  answers: Partial<WhoamiQuestionView["quick"]> = {},
  tips: WhoamiQuestionView["tips"] = [],
): WhoamiQuestionView => ({
  id,
  askerId,
  text: id,
  atMs: 0,
  quick: { yes: [], no: [], kinda: [], ...answers },
  tips,
});
const player = (id: string, solvedMs: number | null = null) =>
  ({ id, solvedMs }) as WhoamiView["players"][number];
const view = {
  phase: "guessing",
  players: [player("ana"), player("bia"), player("cid", 1000)],
  questions: [
    question("q1", "ana"),
    question("q2", "bia"),
    question("q3", "ana", { yes: ["bia"] }),
    question("q4", "ana", {}, [{ playerId: "bia", text: "quase" }]),
    question("q5", "cid"),
    question("q6", "ana"),
  ],
} as unknown as WhoamiView;
const ids = (questions: WhoamiQuestionView[]) => questions.map((q) => q.id);

test("pending questions come oldest first; answered ones and solved askers go apart", () => {
  const split = splitQuestions(view, "bia");
  assert.deepEqual(ids(split.pending), ["q1", "q6"]);
  assert.deepEqual(ids(split.others), ["q5", "q4", "q3"]);
  assert.deepEqual(ids(split.mine), ["q2"]);
});

test("who solved still has pending questions from the others", () => {
  assert.deepEqual(ids(splitQuestions(view, "cid").pending), ["q1", "q2", "q3", "q4", "q6"]);
});

test("a spectator has nothing to answer", () => {
  const split = splitQuestions(view, "zed");
  assert.deepEqual(ids(split.pending), []);
  assert.equal(split.others.length, 6);
});
