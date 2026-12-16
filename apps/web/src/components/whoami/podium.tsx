"use client";

import { MemberAvatar } from "@/components/avatar/member-avatar";
import { fireConfetti } from "@/components/hitline/confetti";
import { cn } from "@/lib/utils";
import { formatClock, joinNames, memberName } from "@/lib/whoami";
import type { MemberView, WhoamiView } from "@resenhark/shared";
import { useEffect, useRef } from "react";

export function winnersText(view: WhoamiView, members: MemberView[]): string {
  if (view.winners.length)
    return `${joinNames(view.winners.map((id) => memberName(members, id)))} ${view.winners.length > 1 ? "venceram" : "venceu"}!`;
  return view.endReason === "ended" ? "Partida encerrada" : "Ninguém descobriu a própria palavra";
}

function reasonText(view: WhoamiView): string {
  if (view.endReason === "ended") return "O dono encerrou a partida, então não há vencedor.";
  if (view.endReason === "not-enough-players") return "Restou menos de 2 pessoas na partida.";
  return view.winners.length
    ? "Vence a menor soma de tempos. Sem acerto, a rodada conta inteira."
    : "Sem nenhum acerto, não há vencedor.";
}

export function Podium({
  view,
  members,
  celebrate,
  owner,
}: { view: WhoamiView; members: MemberView[]; celebrate: boolean; owner: boolean }) {
  const fired = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: one burst when the podium appears
  useEffect(() => {
    if (fired.current) return; // dev StrictMode runs effects twice
    fired.current = true;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (celebrate && !reduced && view.winners.length > 0) fireConfetti();
  }, []);
  return (
    <>
      <section aria-label="Resultado" className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-[28px] leading-8 font-semibold tracking-[-0.03em] break-words">
            {winnersText(view, members)}
          </h2>
          <p className="text-sm text-muted-foreground">{reasonText(view)}</p>
          {owner ? null : (
            <p className="text-sm text-muted-foreground">Aguardando o dono abrir outra rodada.</p>
          )}
        </div>
        {view.ranking.length ? (
          <ol aria-label="Pódio" className="flex max-w-[720px] flex-col gap-2">
            {view.ranking.map(({ playerId, position, totalMs, solved }) => {
              const member = members.find((m) => m.id === playerId);
              return (
                <li
                  key={playerId}
                  className="flex min-w-0 items-center gap-3 rounded-md bg-muted px-3 py-2"
                >
                  <span
                    className={cn(
                      "w-10 shrink-0 font-mono font-semibold tabular-nums",
                      position <= 3 ? "text-2xl leading-8" : "text-base text-muted-foreground",
                    )}
                  >
                    {position}º
                  </span>
                  {member ? (
                    <MemberAvatar
                      name={member.name}
                      avatar={member.avatar}
                      size={position <= 3 ? 40 : 32}
                      expression={view.winners.includes(playerId) ? "love" : "idle"}
                    />
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium break-words">
                      {memberName(members, playerId)}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {solved === 1 ? "1 palavra descoberta" : `${solved} palavras descobertas`}
                    </p>
                  </div>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatClock(totalMs)}
                  </span>
                </li>
              );
            })}
          </ol>
        ) : null}
      </section>
      {view.rounds.length ? (
        <section aria-label="Palavras da partida" className="flex min-w-0 flex-col gap-4">
          <h2 className="text-lg font-semibold">Palavras da partida</h2>
          <div className="grid min-w-0 items-start gap-6 xl:grid-cols-2">
            {view.rounds.map(({ round, results }) => (
              <div key={round} className="flex min-w-0 flex-col gap-2">
                <h3 className="text-sm font-medium text-muted-foreground">Rodada {round}</h3>
                <ul className="flex min-w-0 flex-col gap-2">
                  {results.map((result) => (
                    <li
                      key={result.playerId}
                      className="flex min-w-0 items-baseline justify-between gap-3 text-sm"
                    >
                      <span className="min-w-0 break-words">
                        {memberName(members, result.playerId)}:{" "}
                        <span className="font-semibold">{result.word ?? "sem palavra"}</span>
                        {result.word ? (
                          <span className="text-muted-foreground">
                            {" "}
                            por {memberName(members, result.authorId)}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                        {result.ms === null ? "não descobriu" : formatClock(result.ms)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
