import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_WHOAMI_CONFIG,
  WHOAMI_DEFAULT_MINUTES,
  WHOAMI_MINUTES,
  whoamiConfigSchema,
  whoamiIntentSchema,
} from "./whoami.js";

test("the default is rotation, 5 minutes and 2 rounds, and passes its own schema", () => {
  assert.deepEqual(DEFAULT_WHOAMI_CONFIG, { mode: "rotation", minutes: 5, rounds: 2 });
  assert.deepEqual(whoamiConfigSchema.parse(DEFAULT_WHOAMI_CONFIG), DEFAULT_WHOAMI_CONFIG);
});

test("rotation takes 3, 5 or 7 minutes and 1 to 3 rounds", () => {
  const ok = (minutes: number, rounds: number) =>
    whoamiConfigSchema.safeParse({ mode: "rotation", minutes, rounds }).success;
  for (const minutes of [3, 5, 7]) for (const rounds of [1, 2, 3]) assert.ok(ok(minutes, rounds));
  assert.equal(ok(2, 2), false);
  assert.equal(ok(4, 2), false);
  assert.equal(ok(5, 0), false);
  assert.equal(ok(5, 4), false);
});

test("spotlight takes 2, 3 or 5 minutes per turn", () => {
  const ok = (minutes: number) =>
    whoamiConfigSchema.safeParse({ mode: "spotlight", minutes, rounds: 1 }).success;
  for (const minutes of [2, 3, 5]) assert.ok(ok(minutes));
  assert.equal(ok(7), false);
});

test("a config saved before the modes existed reads as rotation", () => {
  assert.deepEqual(whoamiConfigSchema.parse({ minutes: 7, rounds: 1 }), {
    mode: "rotation",
    minutes: 7,
    rounds: 1,
  });
});

test("each mode's default minutes is one of its own options", () => {
  for (const mode of ["rotation", "spotlight"] as const)
    assert.ok(WHOAMI_MINUTES[mode].includes(WHOAMI_DEFAULT_MINUTES[mode]));
  assert.equal(WHOAMI_DEFAULT_MINUTES.spotlight, 3);
});

test("only the focus can give up, so the intent carries nothing", () => {
  assert.deepEqual(whoamiIntentSchema.safeParse({ type: "give-up" }).data, { type: "give-up" });
});

const parse = (intent: object) => whoamiIntentSchema.safeParse(intent);

test("a written word is trimmed and may be made of symbols or emoji", () => {
  assert.deepEqual(parse({ type: "write-word", word: "  Ayrton Senna " }).data, {
    type: "write-word",
    word: "Ayrton Senna",
  });
  for (const word of ["C++", "🦈", "!!!"]) assert.ok(parse({ type: "write-word", word }).success);
});

test("text with nothing visible in it is rejected", () => {
  for (const word of ["", "   ", "​", "​‍"])
    assert.equal(parse({ type: "write-word", word }).success, false, JSON.stringify(word));
});

const answer = (text: string) => ({
  type: "answer",
  questionId: "q",
  answer: { kind: "tip", text },
});

for (const [name, max, build] of [
  ["word", 40, (word: string) => ({ type: "write-word", word })],
  ["guess", 40, (text: string) => ({ type: "guess", text })],
  ["question", 120, (text: string) => ({ type: "ask", text })],
  ["tip", 80, answer],
] as const)
  test(`a ${name} takes up to ${max} characters`, () => {
    assert.equal(parse(build("a".repeat(max))).success, true);
    assert.equal(parse(build("a".repeat(max + 1))).success, false);
    assert.equal(parse(build(" ")).success, false);
  });

test("a quick answer is yes, no or kinda", () => {
  const quick = (value: string) =>
    parse({ type: "answer", questionId: "q", answer: { kind: "quick", value } }).success;
  for (const value of ["yes", "no", "kinda"]) assert.ok(quick(value));
  assert.equal(quick("maybe"), false);
});
