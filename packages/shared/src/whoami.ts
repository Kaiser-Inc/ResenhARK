import { z } from "zod";

export const WHOAMI_MIN_PLAYERS = 2;
export const WHOAMI_MAX_PLAYERS = 12;
export const WORD_MAX_LENGTH = 40;
export const QUESTION_MAX_LENGTH = 120;
export const TIP_MAX_LENGTH = 80;

export const whoamiConfigSchema = z.object({
  minutes: z.union([z.literal(3), z.literal(5), z.literal(7)]),
  rounds: z.union([z.literal(1), z.literal(2), z.literal(3)]),
});
export type WhoamiConfig = z.infer<typeof whoamiConfigSchema>;
export const DEFAULT_WHOAMI_CONFIG: WhoamiConfig = { minutes: 5, rounds: 2 };

export type WhoamiPhase = "writing" | "countdown" | "guessing" | "reveal" | "game-over";
export type WhoamiEndReason = "rounds-done" | "ended" | "not-enough-players";
export type WhoamiQuick = "yes" | "no" | "kinda";
export type WhoamiAnswer = { kind: "quick"; value: WhoamiQuick } | { kind: "tip"; text: string };

export type WhoamiGuess = {
  id: string;
  text: string;
  /** Time since the round opened. */
  atMs: number;
};

export type WhoamiPlayerView = {
  id: string;
  online: boolean;
  /** Already wrote a word for the round about to open. */
  wrote: boolean;
  /** Has a word to guess in this round. */
  hasWord: boolean;
  /** Null while hidden from the viewer, or when the player has no word. */
  word: string | null;
  authorId: string | null;
  solvedMs: number | null;
  /** The latest ones, oldest first; `guessCount` has the total. */
  guesses: WhoamiGuess[];
  guessCount: number;
  /** Sum of the closed rounds. */
  totalMs: number;
};

export type WhoamiQuestionView = {
  id: string;
  askerId: string;
  text: string;
  atMs: number;
  /** Player ids by quick answer. */
  quick: Record<WhoamiQuick, string[]>;
  tips: { playerId: string; text: string }[];
};

export type WhoamiResult = {
  playerId: string;
  /** Null for a player who had no word. */
  word: string | null;
  authorId: string | null;
  /** Null when the player did not solve it, which counts as the full round. */
  ms: number | null;
};
export type WhoamiRoundView = { round: number; results: WhoamiResult[] };

export type WhoamiView = {
  phase: WhoamiPhase;
  config: WhoamiConfig;
  /** 1-based. */
  round: number;
  /** When the current phase ends; null while writing or over. */
  deadline: number | null;
  players: WhoamiPlayerView[];
  /** The word the viewer wrote for the round about to open. */
  myWritten: string | null;
  /** Until when the viewer's next guess is refused. */
  cooldownUntil: number | null;
  /** All of the viewer's questions and the latest of everyone else's, oldest first. */
  questions: WhoamiQuestionView[];
  /** Revealed rounds, oldest first. */
  rounds: WhoamiRoundView[];
  /** Players by total time; ties share the position. */
  ranking: { playerId: string; position: number; totalMs: number; solved: number }[];
  winners: string[];
  endReason: WhoamiEndReason | null;
};

/** Sent to every member alike, so none of them may carry a word. */
export type WhoamiEvent =
  | { type: "game-started" }
  | { type: "word-written"; playerId: string }
  | { type: "countdown-started" }
  | { type: "guessing-opened"; round: number }
  | { type: "guess-missed"; playerId: string }
  | { type: "word-solved"; playerId: string; ms: number }
  | { type: "question-asked"; askerId: string }
  | { type: "whoami-revealed"; round: number }
  | { type: "writing-opened"; round: number }
  | { type: "game-over"; winners: string[]; reason: WhoamiEndReason };

export type WhoamiIntent =
  | { type: "write-word"; word: string }
  | { type: "guess"; text: string }
  | { type: "accept-guess"; guessId: string }
  | { type: "ask"; text: string }
  | { type: "answer"; questionId: string; answer: WhoamiAnswer };

/** Trimmed, up to `max` characters, with something visible in it (not only zero-width ones). */
const visibleText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/[\p{L}\p{N}\p{P}\p{S}]/u);

export const whoamiIntentSchema: z.ZodType<WhoamiIntent> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("write-word"), word: visibleText(WORD_MAX_LENGTH) }),
  z.object({ type: z.literal("guess"), text: visibleText(WORD_MAX_LENGTH) }),
  z.object({ type: z.literal("accept-guess"), guessId: z.string() }),
  z.object({ type: z.literal("ask"), text: visibleText(QUESTION_MAX_LENGTH) }),
  z.object({
    type: z.literal("answer"),
    questionId: z.string(),
    answer: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("quick"), value: z.enum(["yes", "no", "kinda"]) }),
      z.object({ kind: z.literal("tip"), text: visibleText(TIP_MAX_LENGTH) }),
    ]),
  }),
]);
