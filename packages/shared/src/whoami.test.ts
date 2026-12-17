import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_WHOAMI_CONFIG, whoamiConfigSchema, whoamiIntentSchema } from "./whoami.js";

test("the default is 5 minutes and 2 rounds, and passes its own schema", () => {
  assert.deepEqual(DEFAULT_WHOAMI_CONFIG, { minutes: 5, rounds: 2 });
  assert.deepEqual(whoamiConfigSchema.parse(DEFAULT_WHOAMI_CONFIG), DEFAULT_WHOAMI_CONFIG);
});

test("only 3, 5 or 7 minutes and 1 to 3 rounds are accepted", () => {
  const ok = (minutes: number, rounds: number) =>
    whoamiConfigSchema.safeParse({ minutes, rounds }).success;
  for (const minutes of [3, 5, 7]) for (const rounds of [1, 2, 3]) assert.ok(ok(minutes, rounds));
  assert.equal(ok(4, 2), false);
  assert.equal(ok(5, 0), false);
  assert.equal(ok(5, 4), false);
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
