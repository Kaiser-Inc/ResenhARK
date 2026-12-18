import {
  type MemberView,
  WHOAMI_DEFAULT_MINUTES,
  WHOAMI_MAX_PLAYERS,
  type WhoamiConfig,
  type WhoamiMode,
  type WhoamiQuestionView,
  type WhoamiView,
} from "@resenhark/shared";

export const MODE_LABEL: Record<WhoamiMode, string> = {
  rotation: "Rotação",
  spotlight: "Jogador da rodada",
};

/** Rooms saved before the modes existed have none: they were rotation. */
export const modeOf = (config: WhoamiConfig): WhoamiMode => config.mode ?? "rotation";

/** The longest a game can take, pauses aside: in spotlight every player gets a turn each round. */
export function maxMinutes(config: WhoamiConfig, players: number): number {
  const turns = modeOf(config) === "spotlight" ? Math.min(players, WHOAMI_MAX_PLAYERS) : 1;
  return config.minutes * config.rounds * turns;
}

/** The minutes of one mode make no sense in the other, so they go back to the new mode's default. */
export function withMode(config: WhoamiConfig, mode: WhoamiMode): WhoamiConfig {
  return mode === "spotlight"
    ? { mode, minutes: WHOAMI_DEFAULT_MINUTES.spotlight, rounds: config.rounds }
    : { mode, minutes: WHOAMI_DEFAULT_MINUTES.rotation, rounds: config.rounds };
}

/** Milliseconds as mm:ss, rounded down. */
export function formatClock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}

/** Words and answers outlive whoever wrote them, so the author may be gone from the room. */
export function memberName(members: MemberView[], id: string | null): string {
  return members.find((member) => member.id === id)?.name ?? "Alguém que saiu";
}

export function joinNames(names: string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`;
}

function answeredBy(question: WhoamiQuestionView, id: string): boolean {
  return (
    Object.values(question.quick).some((ids) => ids.includes(id)) ||
    question.tips.some((tip) => tip.playerId === id)
  );
}

/** `pending` waits for the viewer's answer, oldest first; the rest reads newest first. */
export function splitQuestions(view: WhoamiView, you: string) {
  const player = view.players.some((p) => p.id === you);
  const solved = new Set(view.players.filter((p) => p.solvedMs !== null).map((p) => p.id));
  const mine = view.questions.filter((q) => q.askerId === you).reverse();
  const rest = view.questions.filter((q) => q.askerId !== you);
  // In spotlight only the focus's questions can still be answered.
  const isPending = (q: WhoamiQuestionView) =>
    player &&
    !solved.has(q.askerId) &&
    (!view.focus || q.askerId === view.focus) &&
    !answeredBy(q, you);
  return {
    pending: rest.filter(isPending),
    others: rest.filter((q) => !isPending(q)).reverse(),
    mine,
  };
}

/** Writing the words; in spotlight the countdowns between turns are still the round. */
export const isWriting = (view: WhoamiView) =>
  view.phase === "writing" || (view.phase === "countdown" && !view.focus);

/** Where a player stands in the spotlight order; null in rotation or without a turn. */
export function turnOf(view: WhoamiView, id: string): "done" | "now" | "next" | null {
  const mine = view.turns.indexOf(id);
  if (mine < 0) return null;
  const focus = view.turns.indexOf(view.focus ?? "");
  if (mine < focus || (mine === focus && view.phase === "turn-reveal")) return "done";
  return mine === focus ? "now" : "next";
}
