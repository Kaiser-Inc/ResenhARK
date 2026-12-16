import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesWord } from "./words.js";

test("a guess ignores case and accents and forgives small typos", () => {
  assert.ok(matchesWord("pele", "Pelé"));
  assert.ok(matchesWord("Airton Sena", "Ayrton Senna"));
  assert.ok(matchesWord("homem aranha", "Homem-Aranha"));
});

test("part of a name or another name is a miss", () => {
  assert.equal(matchesWord("Senna", "Ayrton Senna"), false);
  assert.equal(matchesWord("Batman", "Pelé"), false);
});

test("words made of symbols or emoji match only themselves", () => {
  assert.ok(matchesWord("🦈", "🦈"));
  assert.equal(matchesWord("🐬", "🦈"), false);
  assert.ok(matchesWord("c++", "C++"));
  assert.equal(matchesWord("C#", "C++"), false);
  assert.equal(matchesWord("C", "C++"), false);
});
