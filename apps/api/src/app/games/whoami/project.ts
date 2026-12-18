import type { WhoamiQuestionView, WhoamiQuick, WhoamiView } from "@resenhark/shared";
import { type Question, type WhoamiState, ranking } from "./engine.js";

/** What goes out per player, so a long round does not grow every packet without end. */
const GUESSES_SENT = 20;
const QUESTIONS_SENT = 5;

// Every field is built explicitly: never spread a state object here, or a hidden word leaks.
export function project(s: WhoamiState, viewerId: string): WhoamiView {
  const totals = ranking(s);
  const turns = s.turns ?? [];
  const focus = s.focus ?? null;
  // In spotlight the round stays open through the countdowns between turns.
  const roundOpen =
    s.phase === "guessing" ||
    s.phase === "turn-reveal" ||
    s.phase === "reveal" ||
    (s.phase === "countdown" && focus !== null);
  /** Spotlight: the player's turn is over, so their word is no secret anymore. */
  const turnOver = (id: string) =>
    turns.includes(id) &&
    (turns.indexOf(id) < turns.indexOf(focus ?? "") || (id === focus && s.phase === "turn-reveal"));
  const config: WhoamiView["config"] =
    s.config.mode === "spotlight"
      ? { mode: "spotlight", minutes: s.config.minutes, rounds: s.config.rounds }
      : { mode: "rotation", minutes: s.config.minutes, rounds: s.config.rounds };
  return {
    phase: s.phase,
    config,
    round: s.round,
    deadline: s.deadline,
    players: s.players.map((p) => {
      const drawn = roundOpen ? s.draw.find((d) => d.playerId === p.id) : undefined;
      // Nobody gets their own word, nor who wrote it, before solving it, their turn ending or the reveal.
      const visible =
        p.id !== viewerId || s.phase === "reveal" || s.solved[p.id] !== undefined || turnOver(p.id)
          ? drawn
          : undefined;
      const guesses = s.guesses.filter((g) => g.playerId === p.id);
      return {
        id: p.id,
        online: p.online,
        wrote: s.words[p.id] !== undefined,
        hasWord: drawn !== undefined,
        word: visible?.word ?? null,
        authorId: visible?.authorId ?? null,
        solvedMs: s.solved[p.id] ?? null,
        guesses: guesses
          .slice(-GUESSES_SENT)
          .map((g) => ({ id: g.id, text: g.text, atMs: g.atMs })),
        guessCount: guesses.length,
        totalMs: totals.find((t) => t.playerId === p.id)?.totalMs ?? 0,
      };
    }),
    myWritten: s.words[viewerId] ?? null,
    cooldownUntil: s.guessPause[viewerId] ?? null,
    questions: sentQuestions(s, viewerId).map(questionView),
    turns: [...turns],
    focus,
    rounds: structuredClone(s.results),
    ranking: totals,
    winners: [...s.winners],
    endReason: s.endReason,
  };
}

/**
 * All of the viewer's own and, in spotlight, all of the focus's, since everyone answers them;
 * the latest of each other player, in the order they were asked.
 */
function sentQuestions(s: WhoamiState, viewerId: string): Question[] {
  const latest = new Set(
    s.players.flatMap(({ id }) =>
      s.questions
        .filter((q) => q.askerId === id)
        .slice(id === viewerId || id === s.focus ? 0 : -QUESTIONS_SENT)
        .map((q) => q.id),
    ),
  );
  return s.questions.filter((q) => latest.has(q.id));
}

function questionView(q: Question): WhoamiQuestionView {
  const by = (value: WhoamiQuick) =>
    q.answers
      .filter((a) => a.answer.kind === "quick" && a.answer.value === value)
      .map((a) => a.playerId);
  return {
    id: q.id,
    askerId: q.askerId,
    text: q.text,
    atMs: q.atMs,
    quick: { yes: by("yes"), no: by("no"), kinda: by("kinda") },
    tips: q.answers.flatMap((a) =>
      a.answer.kind === "tip" ? [{ playerId: a.playerId, text: a.answer.text }] : [],
    ),
  };
}
