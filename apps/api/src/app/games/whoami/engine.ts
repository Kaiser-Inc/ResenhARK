import {
  WHOAMI_MIN_PLAYERS,
  type WhoamiAnswer,
  type WhoamiConfig,
  type WhoamiEndReason,
  type WhoamiEvent,
  type WhoamiGuess,
  type WhoamiIntent,
  type WhoamiPhase,
  type WhoamiRoundView,
  type WhoamiView,
} from "@resenhark/shared";
import { shuffle } from "../../core/shuffle.js";
import { type Ctx, SYSTEM_ACTOR, type SystemAction } from "../system.js";
import { type Assignment, drawWords } from "./draw.js";
import { leaksWord, matchesWord } from "./words.js";

export const COUNTDOWN_MS = 3_000;
export const REVEAL_MS = 15_000;
/** Spotlight: how long the word of a finished turn shows before the next countdown. */
export const TURN_REVEAL_MS = 5_000;
export const MISS_PAUSE_MS = 3_000;
/** Only stops scripted floods: questions have no limit per round. */
export const ASK_PAUSE_MS = 2_000;

export type Player = { id: string; online: boolean };
export type DrawnWord = Assignment & { word: string };
export type Guess = WhoamiGuess & { playerId: string };
export type Question = {
  id: string;
  askerId: string;
  text: string;
  atMs: number;
  answers: { playerId: string; answer: WhoamiAnswer }[];
};
export type WhoamiState = {
  config: WhoamiConfig;
  players: Player[];
  phase: WhoamiPhase;
  /** 1-based. */
  round: number;
  /** Words for the round about to open, by author. */
  words: Record<string, string>;
  /** The open round's words; while writing, still the previous round's, so its pairs are avoided. */
  draw: DrawnWord[];
  startedAt: number;
  /** Time each player took in the open round. */
  solved: Record<string, number>;
  /** Refused guesses of the open round, oldest first. */
  guesses: Guess[];
  questions: Question[];
  /** Until when each player's next guess is refused. */
  guessPause: Record<string, number>;
  askPause: Record<string, number>;
  /** Spotlight: the open round's turn order, drawn when it opens; empty otherwise. */
  turns: string[];
  /** Spotlight: whose turn is open, counting down or just ended; null otherwise. */
  focus: string | null;
  /** Revealed rounds; an interrupted round never gets here. */
  results: WhoamiRoundView[];
  /** Null while writing (no limit) and once the game is over. */
  deadline: number | null;
  winners: string[];
  endReason: WhoamiEndReason | null;
};
/** `start-round` and `skip-turn` are the owner's: the gateway checks who asked and sends them as the system. */
export type WhoamiAction =
  | WhoamiIntent
  | SystemAction
  | { type: "start-round" }
  | { type: "skip-turn" };
export type RuleError =
  | "not-a-player"
  | "wrong-phase"
  | "not-your-turn"
  | "not-enough-players"
  | "no-word"
  | "already-guessed"
  | "cooldown"
  | "not-author"
  | "invalid-target"
  | "word-leak";
export type EngineResult =
  | { ok: true; state: WhoamiState; events: WhoamiEvent[] }
  | { ok: false; error: RuleError };

/** A round in rotation, a turn in spotlight: what an unsolved word costs either way. */
export const roundMs = (s: WhoamiState) => s.config.minutes * 60_000;
const spotlight = (s: WhoamiState) => s.config.mode === "spotlight";

/** A copy to change, filling what a game saved before the modes existed lacks. */
function draft(state: WhoamiState): WhoamiState {
  const s = structuredClone(state);
  s.turns ??= [];
  s.focus ??= null;
  return s;
}

export function create(
  config: WhoamiConfig,
  playerIds: string[],
): { state: WhoamiState; events: WhoamiEvent[] } {
  return {
    state: {
      config: { ...config },
      players: playerIds.map((id) => ({ id, online: true })),
      phase: "writing",
      round: 1,
      words: {},
      draw: [],
      startedAt: 0,
      solved: {},
      guesses: [],
      questions: [],
      guessPause: {},
      askPause: {},
      turns: [],
      focus: null,
      results: [],
      deadline: null,
      winners: [],
      endReason: null,
    },
    events: [{ type: "game-started" }],
  };
}

function startCountdown(s: WhoamiState, ctx: Ctx, events: WhoamiEvent[]): void {
  s.phase = "countdown";
  s.deadline = ctx.now + COUNTDOWN_MS;
  events.push({ type: "countdown-started" });
}

function openRound(s: WhoamiState, ctx: Ctx, events: WhoamiEvent[]): void {
  s.draw = drawWords(Object.keys(s.words), s.draw, ctx.rng).map((d) => ({
    ...d,
    word: s.words[d.authorId] as string,
  }));
  s.words = {};
  events.push({ type: "guessing-opened", round: s.round });
  if (spotlight(s)) {
    s.turns = shuffle(
      s.draw.map((d) => d.playerId),
      ctx.rng,
    );
    s.focus = s.turns[0] ?? null;
  }
  openClock(s, ctx, events);
}

/** Starts the round's clock, or in spotlight the focus's turn. */
function openClock(s: WhoamiState, ctx: Ctx, events: WhoamiEvent[]): void {
  s.phase = "guessing";
  s.startedAt = ctx.now;
  s.deadline = ctx.now + roundMs(s);
  if (s.focus) events.push({ type: "turn-opened", playerId: s.focus });
}

const nextInTurn = (s: WhoamiState) => s.turns[s.turns.indexOf(s.focus ?? "") + 1] ?? null;

/** Ends the focus's turn; the last one of the round goes straight to the round's reveal. */
function endTurn(s: WhoamiState, ms: number | null, ctx: Ctx, events: WhoamiEvent[]): void {
  events.push({ type: "turn-ended", playerId: s.focus as string, ms });
  if (nextInTurn(s) === null) {
    reveal(s, ctx, events);
    return;
  }
  s.phase = "turn-reveal";
  s.deadline = ctx.now + TURN_REVEAL_MS;
}

function countDownTo(s: WhoamiState, next: string | null, ctx: Ctx, events: WhoamiEvent[]): void {
  if (next === null) {
    reveal(s, ctx, events);
    return;
  }
  s.focus = next;
  startCountdown(s, ctx, events);
}

function reveal(s: WhoamiState, ctx: Ctx, events: WhoamiEvent[]): void {
  s.results.push({
    round: s.round,
    results: s.players.map(({ id }) => {
      const drawn = s.draw.find((d) => d.playerId === id);
      return {
        playerId: id,
        word: drawn?.word ?? null,
        authorId: drawn?.authorId ?? null,
        ms: s.solved[id] ?? null,
      };
    }),
  });
  s.phase = "reveal";
  s.deadline = ctx.now + REVEAL_MS;
  events.push({ type: "whoami-revealed", round: s.round });
}

function revealIfAllSolved(s: WhoamiState, ctx: Ctx, events: WhoamiEvent[]): void {
  if (s.phase === "guessing" && s.draw.every((d) => s.solved[d.playerId] !== undefined)) {
    reveal(s, ctx, events);
  }
}

function afterReveal(s: WhoamiState, events: WhoamiEvent[]): void {
  if (s.round >= s.config.rounds) {
    finish(s, "rounds-done", events);
    return;
  }
  s.round += 1;
  s.phase = "writing";
  s.deadline = null;
  s.solved = {};
  s.guesses = [];
  s.questions = [];
  s.guessPause = {};
  s.askPause = {};
  s.turns = [];
  s.focus = null;
  events.push({ type: "writing-opened", round: s.round });
}

/** Players by total time over the revealed rounds; not solving one adds its full time. */
export function ranking(s: WhoamiState): WhoamiView["ranking"] {
  const totals = s.players.map(({ id }) => {
    const mine = s.results.flatMap((r) => r.results.filter((x) => x.playerId === id));
    return {
      playerId: id,
      totalMs: mine.reduce((sum, r) => sum + (r.ms ?? roundMs(s)), 0),
      solved: mine.filter((r) => r.ms !== null).length,
    };
  });
  return totals
    .map((t) => ({ ...t, position: 1 + totals.filter((o) => o.totalMs < t.totalMs).length }))
    .sort((a, b) => a.position - b.position);
}

function finish(s: WhoamiState, reason: WhoamiEndReason, events: WhoamiEvent[]): void {
  s.phase = "game-over";
  s.deadline = null;
  s.endReason = reason;
  if (reason !== "ended") {
    s.winners = ranking(s)
      .filter((r) => r.position === 1 && r.solved > 0)
      .map((r) => r.playerId);
  }
  events.push({ type: "game-over", winners: [...s.winners], reason });
}

function solve(
  s: WhoamiState,
  playerId: string,
  ms: number,
  ctx: Ctx,
  events: WhoamiEvent[],
): void {
  s.solved[playerId] = ms;
  events.push({ type: "word-solved", playerId, ms });
  if (s.phase === "reveal") {
    const result = s.results.at(-1)?.results.find((r) => r.playerId === playerId);
    if (result) result.ms = ms;
  } else if (!spotlight(s)) revealIfAllSolved(s, ctx, events);
  // A guess accepted after its turn only records the time.
  else if (s.phase === "guessing" && playerId === s.focus) endTurn(s, ms, ctx, events);
}

/**
 * The word a departed player wrote stays with who is guessing it, unless the draw has not happened
 * yet: then it is dropped, and the countdown goes back to writing with fewer than 2 words.
 */
function removePlayer(s: WhoamiState, id: string, ctx: Ctx, events: WhoamiEvent[]): void {
  const wasFocus = s.focus === id;
  const next = wasFocus ? nextInTurn(s) : null;
  s.players = s.players.filter((p) => p.id !== id);
  s.turns = s.turns.filter((t) => t !== id);
  delete s.words[id];
  if (s.players.length < WHOAMI_MIN_PLAYERS) {
    finish(s, "not-enough-players", events);
    return;
  }
  // In spotlight the round stays open through the countdowns between turns.
  const roundOpen =
    s.phase === "guessing" ||
    s.phase === "turn-reveal" ||
    s.phase === "reveal" ||
    (s.phase === "countdown" && s.focus !== null);
  if (roundOpen) {
    s.draw = s.draw.filter((d) => d.playerId !== id);
    s.questions = s.questions.filter((q) => q.askerId !== id);
    if (!spotlight(s)) revealIfAllSolved(s, ctx, events);
    else if (wasFocus && s.phase !== "reveal") {
      if (s.phase === "guessing") events.push({ type: "turn-ended", playerId: id, ms: null });
      countDownTo(s, next, ctx, events);
    }
  } else if (s.phase === "countdown") {
    if (Object.keys(s.words).length < WHOAMI_MIN_PLAYERS) {
      s.phase = "writing";
      s.deadline = null;
    }
  } else if (everyoneWrote(s)) startCountdown(s, ctx, events);
}

const everyoneWrote = (s: WhoamiState) => s.players.every((p) => s.words[p.id] !== undefined);

/** Why this player cannot act on their own word right now, or null when they can. */
function ownWordError(s: WhoamiState, id: string): RuleError | null {
  if (s.phase !== "guessing") return "wrong-phase";
  if (spotlight(s) && s.focus !== id) return "not-your-turn";
  if (!s.draw.some((d) => d.playerId === id)) return "no-word";
  return s.solved[id] === undefined ? null : "already-guessed";
}

// Events go to every socket in the room: never put a word in one.
export function apply(
  state: WhoamiState,
  actorId: string,
  action: WhoamiAction,
  ctx: Ctx,
): EngineResult {
  const s = draft(state);
  const events: WhoamiEvent[] = [];
  const system = actorId === SYSTEM_ACTOR;
  const fail = (error: RuleError): EngineResult => ({ ok: false, error });
  const me = s.players.find((p) => p.id === actorId);
  if (!system && !me) return fail("not-a-player");
  if (s.phase === "game-over") return fail("wrong-phase");

  switch (action.type) {
    case "end":
      finish(s, "ended", events);
      break;
    case "start-round":
      if (!system || s.phase !== "writing") return fail("wrong-phase");
      if (Object.keys(s.words).length < WHOAMI_MIN_PLAYERS) return fail("not-enough-players");
      startCountdown(s, ctx, events);
      break;
    case "write-word":
      if (system || (s.phase !== "writing" && s.phase !== "countdown")) return fail("wrong-phase");
      s.words[actorId] = action.word;
      events.push({ type: "word-written", playerId: actorId });
      if (s.phase === "writing" && everyoneWrote(s)) startCountdown(s, ctx, events);
      break;
    case "guess": {
      const error = ownWordError(s, actorId);
      if (error) return fail(error);
      if (ctx.now < (s.guessPause[actorId] ?? 0)) return fail("cooldown");
      const atMs = ctx.now - s.startedAt;
      const { word } = s.draw.find((d) => d.playerId === actorId) as DrawnWord;
      if (matchesWord(action.text, word)) {
        solve(s, actorId, atMs, ctx, events);
        break;
      }
      s.guesses.push({ id: ctx.newId(), playerId: actorId, text: action.text, atMs });
      s.guessPause[actorId] = ctx.now + MISS_PAUSE_MS;
      events.push({ type: "guess-missed", playerId: actorId });
      break;
    }
    case "give-up": {
      if (!spotlight(s)) return fail("wrong-phase");
      const error = ownWordError(s, actorId);
      if (error) return fail(error);
      endTurn(s, null, ctx, events);
      break;
    }
    case "skip-turn":
      if (!system || !spotlight(s) || s.phase !== "guessing") return fail("wrong-phase");
      endTurn(s, null, ctx, events);
      break;
    case "accept-guess": {
      if (s.phase !== "guessing" && s.phase !== "turn-reveal" && s.phase !== "reveal")
        return fail("wrong-phase");
      const guess = s.guesses.find((g) => g.id === action.guessId);
      const drawn = s.draw.find((d) => d.playerId === guess?.playerId);
      if (!guess || !drawn) return fail("invalid-target");
      if (drawn.authorId !== actorId) return fail("not-author");
      if (s.solved[guess.playerId] !== undefined) return fail("already-guessed");
      solve(s, guess.playerId, guess.atMs, ctx, events);
      break;
    }
    case "ask": {
      const error = ownWordError(s, actorId);
      if (error) return fail(error);
      if (ctx.now < (s.askPause[actorId] ?? 0)) return fail("cooldown");
      s.questions.push({
        id: ctx.newId(),
        askerId: actorId,
        text: action.text,
        atMs: ctx.now - s.startedAt,
        answers: [],
      });
      s.askPause[actorId] = ctx.now + ASK_PAUSE_MS;
      events.push({ type: "question-asked", askerId: actorId });
      break;
    }
    case "answer": {
      if (system || s.phase !== "guessing") return fail("wrong-phase");
      const question = s.questions.find((q) => q.id === action.questionId);
      const drawn = s.draw.find((d) => d.playerId === question?.askerId);
      if (!question || !drawn || question.askerId === actorId) return fail("invalid-target");
      if (spotlight(s) && question.askerId !== s.focus) return fail("invalid-target");
      if (s.solved[question.askerId] !== undefined) return fail("already-guessed");
      if (action.answer.kind === "tip" && leaksWord(action.answer.text, drawn.word)) {
        return fail("word-leak");
      }
      const mine = question.answers.find((a) => a.playerId === actorId);
      if (mine) mine.answer = action.answer;
      else question.answers.push({ playerId: actorId, answer: action.answer });
      break;
    }
    case "remove":
      if (!system) return fail("wrong-phase");
      if (!s.players.some((p) => p.id === action.playerId)) return fail("not-a-player");
      removePlayer(s, action.playerId, ctx, events);
      break;
    case "set-online":
      if (!me) return fail("wrong-phase");
      me.online = action.online;
      break;
    default:
      return fail("wrong-phase");
  }
  return { ok: true, state: s, events };
}

/** The clock never pauses; each step sets its deadline from now, so one step per tick is enough. */
export function tick(state: WhoamiState, ctx: Ctx): { state: WhoamiState; events: WhoamiEvent[] } {
  const s = draft(state);
  const events: WhoamiEvent[] = [];
  if (s.deadline === null || ctx.now < s.deadline) return { state: s, events };
  if (s.phase === "countdown") {
    if (s.focus) openClock(s, ctx, events);
    else openRound(s, ctx, events);
  } else if (s.phase === "guessing") {
    if (spotlight(s)) endTurn(s, null, ctx, events);
    else reveal(s, ctx, events);
  } else if (s.phase === "turn-reveal") countDownTo(s, nextInTurn(s), ctx, events);
  else afterReveal(s, events);
  return { state: s, events };
}

export const nextDeadline = (s: WhoamiState): number | null => s.deadline;
