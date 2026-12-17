import type { MemberView, WhoamiQuestionView, WhoamiView } from "@resenhark/shared";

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
  const isPending = (q: WhoamiQuestionView) =>
    player && !solved.has(q.askerId) && !answeredBy(q, you);
  return {
    pending: rest.filter(isPending),
    others: rest.filter((q) => !isPending(q)).reverse(),
    mine,
  };
}
