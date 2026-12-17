import { levenshtein, matchesTitle, normalizeTitle } from "../hitline/normalize.js";

/** Lowercase and without accents, keeping every symbol. */
const fold = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "");

/** Symbols carry meaning in words such as "C++" or an emoji, which the title rules would erase. */
const hasSymbols = (text: string) => /[\p{S}#]/u.test(text) || !normalizeTitle(text);

/** The typed guess against the hidden word, with Hitline's typo tolerance. */
export function matchesWord(guess: string, word: string): boolean {
  if (!hasSymbols(word)) return matchesTitle(guess, word);
  const answer = fold(word);
  return levenshtein(fold(guess), answer) <= Math.floor(answer.length * 0.2);
}

/** Bare words between spaces. Unlike the title rules, it drops no part of the text. */
const plain = (text: string) =>
  ` ${fold(text)
    .replace(/['\u2019`\u00b4]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;

/** True when the tip holds the whole word, or the part of it that already counts as a right guess. */
export function leaksWord(tip: string, word: string): boolean {
  if (hasSymbols(word)) return fold(tip).includes(fold(word));
  return [word, normalizeTitle(word)].some((answer) => plain(tip).includes(plain(answer)));
}
