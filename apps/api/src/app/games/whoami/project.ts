import type { WhoamiView } from "@resenhark/shared";
import type { WhoamiState } from "./engine.js";

// Every field is built explicitly: never spread a state object here, or a hidden word leaks.
export function project(s: WhoamiState, viewerId: string): WhoamiView {
  const roundOpen = s.phase === "guessing" || s.phase === "reveal";
  return {
    phase: s.phase,
    config: { minutes: s.config.minutes, rounds: s.config.rounds },
    round: s.round,
    deadline: s.deadline,
    players: s.players.map((p) => {
      const drawn = roundOpen ? s.draw.find((d) => d.playerId === p.id) : undefined;
      // Nobody gets their own word, nor who wrote it, before solving it or the reveal.
      const visible = p.id !== viewerId || s.phase === "reveal" ? drawn : undefined;
      return {
        id: p.id,
        online: p.online,
        wrote: s.words[p.id] !== undefined,
        hasWord: drawn !== undefined,
        word: visible?.word ?? null,
        authorId: visible?.authorId ?? null,
        solvedMs: null,
        guesses: [],
        guessCount: 0,
        totalMs: 0,
      };
    }),
    myWritten: s.words[viewerId] ?? null,
    cooldownUntil: null,
    questions: [],
    rounds: [],
    ranking: [],
    winners: [...s.winners],
    endReason: s.endReason,
  };
}
