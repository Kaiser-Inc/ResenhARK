import {
  WHOAMI_MIN_PLAYERS,
  type WhoamiConfig,
  type WhoamiEndReason,
  type WhoamiEvent,
  type WhoamiIntent,
  type WhoamiPhase,
} from "@resenhark/shared";
import { type Ctx, SYSTEM_ACTOR, type SystemAction } from "../system.js";
import { type Assignment, drawWords } from "./draw.js";

export const COUNTDOWN_MS = 3_000;

export type Player = { id: string; online: boolean };
export type DrawnWord = Assignment & { word: string };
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
  /** Null while writing (no limit) and once the game is over. */
  deadline: number | null;
  winners: string[];
  endReason: WhoamiEndReason | null;
};
/** `start-round` is the owner's: the gateway checks who asked and sends it as the system. */
export type WhoamiAction = WhoamiIntent | SystemAction | { type: "start-round" };
export type RuleError = "not-a-player" | "wrong-phase" | "not-enough-players";
export type EngineResult =
  | { ok: true; state: WhoamiState; events: WhoamiEvent[] }
  | { ok: false; error: RuleError };

export const roundMs = (s: WhoamiState) => s.config.minutes * 60_000;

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
  s.phase = "guessing";
  s.startedAt = ctx.now;
  s.deadline = ctx.now + roundMs(s);
  events.push({ type: "guessing-opened", round: s.round });
}

function finish(s: WhoamiState, reason: WhoamiEndReason, events: WhoamiEvent[]): void {
  s.phase = "game-over";
  s.deadline = null;
  s.endReason = reason;
  events.push({ type: "game-over", winners: [...s.winners], reason });
}

// Events go to every socket in the room: never put a word in one.
export function apply(
  state: WhoamiState,
  actorId: string,
  action: WhoamiAction,
  ctx: Ctx,
): EngineResult {
  const s = structuredClone(state);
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
      if (s.phase === "writing" && s.players.every((p) => s.words[p.id] !== undefined)) {
        startCountdown(s, ctx, events);
      }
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
  const s = structuredClone(state);
  const events: WhoamiEvent[] = [];
  if (s.deadline === null || ctx.now < s.deadline) return { state: s, events };
  if (s.phase === "countdown") openRound(s, ctx, events);
  return { state: s, events };
}

export const nextDeadline = (s: WhoamiState): number | null => s.deadline;
