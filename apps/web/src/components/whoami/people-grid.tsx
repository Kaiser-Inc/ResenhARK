"use client";

import { MemberAvatar } from "@/components/avatar/member-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatClock, isWriting, memberName, turnOf } from "@/lib/whoami";
import type { MemberView, WhoamiPlayerView, WhoamiView } from "@resenhark/shared";
import { ChevronDownIcon } from "lucide-react";
import { useId, useRef, useState } from "react";

function Status({ player, view }: { player: WhoamiPlayerView; view: WhoamiView }) {
  if (isWriting(view))
    return player.wrote ? <Badge variant="success">Escreveu</Badge> : <Badge>Falta escrever</Badge>;
  if (player.solvedMs !== null)
    return <Badge variant="success">Descobriu em {formatClock(player.solvedMs)}</Badge>;
  if (!player.hasWord) return <Badge>Sem palavra</Badge>;
  const turn = turnOf(view, player.id);
  if (turn === "now") return <Badge>Na vez</Badge>;
  return view.phase === "reveal" || turn === "done" ? <Badge>Não descobriu</Badge> : null;
}

function Guesses({
  player,
  name,
  onAccept,
}: {
  player: WhoamiPlayerView;
  name: string;
  /** Present only for the author of the word while it is unsolved. */
  onAccept?: (guessId: string) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const last = player.guesses.at(-1);
  if (!last) return null;
  const accept = (guess: WhoamiPlayerView["guesses"][number]) =>
    onAccept ? (
      <Button
        type="button"
        variant="outline"
        aria-label={`Aceitar o palpite “${guess.text}” de ${name}`}
        onClick={async () => {
          // The button leaves the page with the solve; the focus waits on the person's card.
          root.current?.closest<HTMLElement>("[data-player]")?.focus({ preventScroll: true });
          await onAccept(guess.id);
        }}
      >
        Aceitar
      </Button>
    ) : null;
  const older = player.guesses.slice(0, -1).reverse();
  return (
    <div ref={root} className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-sm break-words text-muted-foreground">Palpitou “{last.text}”</p>
        {accept(last)}
      </div>
      {older.length ? (
        <>
          <Button
            type="button"
            variant="ghost"
            className="-ml-3 self-start text-muted-foreground"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen(!open)}
          >
            {player.guessCount} palpites
            <span className="sr-only"> de {name}</span>
            <ChevronDownIcon
              aria-hidden="true"
              strokeWidth={1.75}
              className={open ? "rotate-180" : undefined}
            />
          </Button>
          <div id={id} hidden={!open}>
            <ul aria-label={`Palpites anteriores de ${name}`} className="flex flex-col gap-2">
              {older.map((guess) => (
                <li
                  key={guess.id}
                  className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-sm"
                >
                  <span className="min-w-0 break-words">
                    <span className="font-mono text-muted-foreground">
                      {formatClock(guess.atMs)}
                    </span>{" "}
                    {guess.text}
                  </span>
                  {accept(guess)}
                </li>
              ))}
            </ul>
            {player.guessCount > player.guesses.length ? (
              <p className="pt-2 text-sm text-muted-foreground">
                Só os {player.guesses.length} últimos aparecem aqui.
              </p>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

export function PeopleGrid({
  view,
  members,
  you,
  onAccept,
}: {
  view: WhoamiView;
  members: MemberView[];
  you: string;
  onAccept: (guessId: string) => Promise<unknown>;
}) {
  const writing = isWriting(view);
  const reveal = view.phase === "reveal";
  // Spotlight lists the turn order, so the grid is also the queue.
  const order = (id: string) => {
    const i = view.turns.indexOf(id);
    return i < 0 ? view.turns.length : i;
  };
  const players = [...view.players].sort((a, b) =>
    reveal
      ? (a.solvedMs ?? Number.POSITIVE_INFINITY) - (b.solvedMs ?? Number.POSITIVE_INFINITY) || 0
      : view.turns.length && !writing
        ? order(a.id) - order(b.id)
        : Number(b.id === you) - Number(a.id === you),
  );
  return (
    <section aria-label="Pessoas na partida" className="flex min-w-0 flex-col gap-3">
      <h2 className="text-lg font-semibold">{writing ? "Quem já escreveu" : "Pessoas"}</h2>
      <ul className="grid items-start gap-2 sm:grid-cols-2 2xl:grid-cols-3">
        {players.map((player) => {
          const member = members.find((m) => m.id === player.id);
          const name = memberName(members, player.id);
          return (
            <li
              key={player.id}
              data-player={name}
              tabIndex={-1}
              className="flex min-w-0 gap-3 rounded-md bg-muted p-3 outline-hidden"
            >
              {member ? (
                <MemberAvatar
                  name={member.name}
                  avatar={member.avatar}
                  online={player.online}
                  size={32}
                  expression={!writing && player.solvedMs !== null ? "happy" : "idle"}
                />
              ) : null}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <p className="min-w-0 text-sm font-medium break-words">
                    {name}
                    {player.id === you ? " (você)" : ""}
                    {player.online ? "" : " · offline"}
                  </p>
                  <Status player={player} view={view} />
                </div>
                {!writing && player.hasWord ? (
                  <p
                    data-word="true"
                    className={cn(
                      "text-lg leading-6 font-semibold break-words",
                      player.word === null && "font-mono",
                    )}
                  >
                    {player.word ?? "???"}
                    {player.authorId && player.word ? (
                      <span className="text-sm font-normal text-muted-foreground">
                        {" "}
                        por {memberName(members, player.authorId)}
                      </span>
                    ) : null}
                  </p>
                ) : null}
                {reveal ? (
                  <p className="text-sm text-muted-foreground">
                    Tempo total{" "}
                    <span className="font-mono tabular-nums">{formatClock(player.totalMs)}</span>
                  </p>
                ) : null}
                {writing ? null : (
                  <Guesses
                    player={player}
                    name={name}
                    onAccept={
                      player.authorId === you && player.solvedMs === null ? onAccept : undefined
                    }
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
