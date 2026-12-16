import { matchesTitle, normalizeTitle } from "../hitline/normalize.js";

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
  if (hasSymbols(word)) return fold(guess) === fold(word);
  return matchesTitle(guess, word);
}
