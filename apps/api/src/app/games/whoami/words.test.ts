import assert from "node:assert/strict";
import { test } from "node:test";
import { leaksWord, matchesWord } from "./words.js";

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
  assert.ok(matchesWord("pokemon", "Pokémon™"));
});

test("a tip leaks when it holds the whole word, whatever the case or accents", () => {
  assert.ok(leaksWord("é o PELE!", "Pelé"));
  assert.ok(leaksWord("começa com Homem-Aranha", "homem aranha"));
  assert.ok(leaksWord("gosto de c++", "C++"));
  assert.ok(leaksWord("um 🦈 grande", "🦈"));
});

test("a tip with part of the word, or the word inside another, passes", () => {
  assert.equal(leaksWord("ele é solteiro", "Sol"), false);
  assert.equal(leaksWord("Senna", "Ayrton Senna"), false);
  assert.equal(leaksWord("gosto de C#", "C++"), false);
});

test("version noise the title rules drop does not hide a leak", () => {
  assert.ok(leaksWord("dica - é o Pelé", "Pelé"));
  assert.ok(leaksWord("boa (é o Pelé)", "Pelé"));
});
