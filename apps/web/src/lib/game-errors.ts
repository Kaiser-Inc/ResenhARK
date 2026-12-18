import type { ErrorCode } from "@resenhark/shared";

import { ERROR_MESSAGES } from "@/lib/error-messages";
import type { GameType } from "@/lib/game-rules";

const WHOAMI_MESSAGES: Partial<Record<ErrorCode, string>> = {
  "not-enough-players": "Precisa de pelo menos 2 jogadores online para começar.",
  "already-guessed": "Essa palavra já foi descoberta.",
  "invalid-target": "Isso não está mais disponível.",
  "not-your-turn": "Agora é a vez de outra pessoa. Responda às perguntas dela.",
};

export function gameErrorMessage(error: ErrorCode, game?: GameType): string {
  if (game === "whoami" && WHOAMI_MESSAGES[error]) return WHOAMI_MESSAGES[error];
  if (game === "taleclue" && error === "invalid-hint")
    return "Pista inválida: use de 1 a 30 caracteres.";
  if (game === "taleclue" && error === "no-deck") return "Não há cartas suficientes para começar.";
  return ERROR_MESSAGES[error] ?? "Não deu certo. Tenta de novo.";
}

/** Lobby actions the components get from the room: send an event, know if the socket is up. */
export type Send = (event: string, payload?: unknown) => Promise<import("@resenhark/shared").Ack>;
