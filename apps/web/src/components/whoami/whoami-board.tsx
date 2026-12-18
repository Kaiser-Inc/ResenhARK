"use client";

import { useSecondsLeft } from "@/components/hitline/countdown";
import { GameActions, RoomHeader } from "@/components/room/room-header";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { GuessPrompt } from "@/components/whoami/guess-prompt";
import { PeopleGrid } from "@/components/whoami/people-grid";
import { Podium, winnersText } from "@/components/whoami/podium";
import { Questions } from "@/components/whoami/questions";
import { TextForm } from "@/components/whoami/text-form";
import { TypedWord } from "@/components/whoami/typed-word";
import { WhoamiClock } from "@/components/whoami/whoami-clock";
import { type Send, gameErrorMessage } from "@/lib/game-errors";
import type { ServerClock } from "@/lib/server-clock";
import { formatClock, isWriting, joinNames, memberName } from "@/lib/whoami";
import {
  type GameEvent,
  type MemberView,
  type RoomView,
  WHOAMI_MIN_PLAYERS,
  WORD_MAX_LENGTH,
  type WhoamiIntent,
  type WhoamiView,
} from "@resenhark/shared";
import { type ReactNode, useEffect, useState } from "react";
import { toast } from "sonner";

/** The board's live region. Wrong guesses of the others stay silent so they never interrupt. */
function Announcer({
  events,
  view,
  members,
  you,
}: { events: GameEvent[]; view: WhoamiView; members: MemberView[]; you: string }) {
  const [text, setText] = useState("");
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new payload speaks
  useEffect(() => {
    const phrases: string[] = [];
    for (const event of events) {
      if (event.type === "countdown-started")
        phrases.push(
          view.focus === null
            ? "A rodada começa em 3 segundos"
            : `${view.focus === you ? "Sua vez" : `A vez de ${memberName(members, view.focus)}`} começa em 3 segundos`,
        );
      else if (event.type === "turn-opened")
        phrases.push(
          event.playerId === you ? "Sua vez" : `Vez de ${memberName(members, event.playerId)}`,
        );
      else if (event.type === "turn-ended" && event.ms === null)
        phrases.push(
          `${event.playerId === you ? "Você" : memberName(members, event.playerId)} não descobriu`,
        );
      else if (event.type === "guessing-opened")
        phrases.push(
          `Rodada ${event.round} aberta${view.config.mode === "spotlight" ? "" : ". Descubra a sua palavra"}`,
        );
      else if (event.type === "word-solved")
        phrases.push(
          `${event.playerId === you ? "Você" : memberName(members, event.playerId)} descobriu em ${formatClock(event.ms)}`,
        );
      else if (event.type === "question-asked" && event.askerId !== you)
        phrases.push(`Nova pergunta de ${memberName(members, event.askerId)}`);
      else if (event.type === "whoami-revealed") phrases.push(`Rodada ${event.round} revelada`);
      else if (event.type === "writing-opened") phrases.push("Escreva a próxima palavra");
    }
    if (view.phase === "game-over" && events.some((event) => event.type === "game-over"))
      phrases.push(winnersText(view, members));
    if (phrases.length) setText(phrases.join(". "));
  }, [events]);
  return (
    <div aria-live="polite" className="sr-only">
      {text}
    </div>
  );
}

function StartsIn({ deadline, clock }: { deadline: number; clock: ServerClock }) {
  return (
    <p className="text-base font-semibold">
      Começa em <span className="font-mono tabular-nums">{useSecondsLeft(deadline, clock)}</span>
    </p>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

export function WhoamiBoard({
  room,
  events,
  send,
  clock,
  connected,
}: { room: RoomView; events: GameEvent[]; send: Send; clock: ServerClock; connected: boolean }) {
  const [starting, setStarting] = useState(false);
  if (room.game?.type !== "whoami") return null;
  const { view } = room.game;
  const { you, members } = room;
  const owner = room.ownerId === you;
  const me = view.players.find((player) => player.id === you);
  const writing = isWriting(view);
  const focus = view.focus;
  const focusName = focus ? memberName(members, focus) : "";
  const focusPlayer = view.players.find((player) => player.id === focus);
  const missing = view.players.filter((player) => !player.wrote);
  const written = view.players.length - missing.length;

  /** Sends an intent and resolves to the reason of a refusal, or null. */
  async function intend(intent: WhoamiIntent): Promise<string | null> {
    const ack = await send("game:action", intent);
    return ack.ok ? null : gameErrorMessage(ack.error, "whoami");
  }
  async function intendOrToast(intent: WhoamiIntent): Promise<string | null> {
    const refusal = await intend(intent);
    if (refusal) toast.error(refusal);
    return refusal;
  }

  return (
    <section aria-label="$sudo whoami" className="flex min-w-0 flex-col gap-6">
      <Announcer events={events} view={view} members={members} you={you} />
      <RoomHeader
        actions={
          <GameActions
            setup={{ type: "whoami", config: view.config }}
            owner={owner}
            over={view.phase === "game-over"}
            connected={connected}
            send={send}
          />
        }
      >
        <h1 className="font-mono text-xl leading-7 font-semibold">$sudo whoami</h1>
      </RoomHeader>

      {view.phase === "game-over" ? (
        <Podium
          view={view}
          members={members}
          owner={owner}
          celebrate={events.some((event) => event.type === "game-over")}
        />
      ) : (
        <>
          <div
            data-slot="whoami-bar"
            className="sticky top-8 z-10 -mx-4 flex min-w-0 flex-col gap-3 border-b border-border bg-background px-4 py-3 lg:top-0 lg:mx-0 lg:px-0"
          >
            <div className="flex items-center justify-between gap-4">
              <p className="text-sm font-medium">
                Rodada {view.round} / {view.config.rounds}
                {view.phase === "reveal" ? " revelada" : ""}
              </p>
              {view.phase === "guessing" && view.deadline !== null ? (
                <WhoamiClock key={view.deadline} deadline={view.deadline} clock={clock} />
              ) : view.phase === "countdown" && view.deadline !== null ? (
                <StartsIn deadline={view.deadline} clock={clock} />
              ) : view.phase === "turn-reveal" && view.deadline !== null ? (
                <NextIn deadline={view.deadline} clock={clock} label="Próxima vez em" />
              ) : view.phase === "reveal" && view.deadline !== null ? (
                <NextIn
                  deadline={view.deadline}
                  clock={clock}
                  label={view.round >= view.config.rounds ? "Resultado em" : "Próxima rodada em"}
                />
              ) : (
                <Note>
                  {written} de {view.players.length} escreveram
                </Note>
              )}
            </div>
            {focus !== null && view.phase === "countdown" ? (
              <p className="text-base font-semibold">
                {focus === you ? "Sua vez" : `Vez de ${focusName}`}
              </p>
            ) : focus !== null && view.phase === "turn-reveal" ? (
              <p className="text-base break-words">
                {focus === you ? "Você era" : `${focusName} era`}{" "}
                <span className="font-semibold">
                  <TypedWord key={focus} word={focusPlayer?.word ?? ""} />
                </span>
                .{" "}
                {focusPlayer?.solvedMs != null ? (
                  <>
                    Descobriu em{" "}
                    <span className="font-mono tabular-nums">
                      {formatClock(focusPlayer.solvedMs)}
                    </span>
                    .
                  </>
                ) : (
                  "Não descobriu."
                )}
              </p>
            ) : focus !== null && view.phase === "guessing" ? (
              !me ? (
                <Note>Você está assistindo. Entra na próxima partida.</Note>
              ) : focus === you ? (
                <div className="flex min-w-0 flex-col gap-2">
                  <p className="text-base font-semibold">Sua vez. Pergunte e dê palpites.</p>
                  <GuessPrompt
                    key={`${view.round}-${focus}`}
                    me={me}
                    cooldownUntil={view.cooldownUntil}
                    clock={clock}
                    connected={connected}
                    onGuess={(text) => intend({ type: "guess", text })}
                  />
                  <ConfirmDialog
                    trigger={
                      <Button
                        type="button"
                        variant="outline"
                        className="self-start"
                        disabled={!connected}
                      >
                        Desistir
                      </Button>
                    }
                    title="Desistir da sua vez?"
                    description="A vez conta o tempo cheio, como se ele tivesse acabado."
                    confirmLabel="Desistir"
                    variant="destructive"
                    confirmDisabled={!connected}
                    onConfirm={async () => {
                      await intendOrToast({ type: "give-up" });
                    }}
                  />
                </div>
              ) : (
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <p className="text-base">
                    Vez de <span className="font-semibold">{focusName}</span>. Responda às
                    perguntas.
                  </p>
                  {owner ? (
                    <ConfirmDialog
                      trigger={
                        <Button type="button" variant="outline" disabled={!connected}>
                          Pular vez
                        </Button>
                      }
                      title={`Pular a vez de ${focusName}?`}
                      description="A vez conta o tempo cheio, como se ele tivesse acabado."
                      confirmLabel="Pular vez"
                      variant="destructive"
                      confirmDisabled={!connected}
                      onConfirm={async () => {
                        const ack = await send("game:skip-turn");
                        if (!ack.ok) toast.error(gameErrorMessage(ack.error, "whoami"));
                      }}
                    />
                  ) : null}
                </div>
              )
            ) : view.phase === "guessing" ? (
              !me ? (
                <Note>Você está assistindo. Entra na próxima partida.</Note>
              ) : me.solvedMs !== null ? (
                <p className="text-base break-words">
                  Você é{" "}
                  <span className="font-semibold">
                    <TypedWord word={me.word ?? ""} />
                  </span>
                  . Descobriu em{" "}
                  <span className="font-mono tabular-nums">{formatClock(me.solvedMs)}</span>.
                </p>
              ) : !me.hasWord ? (
                <Note>
                  Você ficou sem palavra nesta rodada, porque não escreveu a tempo. Ela conta como
                  tempo cheio. Ajude respondendo às perguntas.
                </Note>
              ) : (
                <GuessPrompt
                  key={view.round}
                  me={me}
                  cooldownUntil={view.cooldownUntil}
                  clock={clock}
                  connected={connected}
                  onGuess={(text) => intend({ type: "guess", text })}
                />
              )
            ) : null}
          </div>

          {writing ? (
            <section aria-label="Escrita" className="flex max-w-[720px] min-w-0 flex-col gap-4">
              {me ? (
                <>
                  {view.myWritten !== null ? (
                    <p className="text-base break-words">
                      Você escreveu <span className="font-semibold">{view.myWritten}</span>.
                    </p>
                  ) : null}
                  <TextForm
                    key={view.round}
                    label={
                      view.myWritten === null
                        ? "Escreva uma pessoa, personagem ou conceito"
                        : "Mudou de ideia? Escreva outra"
                    }
                    action={view.myWritten === null ? "Enviar palavra" : "Trocar palavra"}
                    variant={view.myWritten === null ? "default" : "outline"}
                    placeholder="Ex.: Pelé, Darth Vader, saudade"
                    maxLength={WORD_MAX_LENGTH}
                    blocked={!connected}
                    onSend={(word) => intend({ type: "write-word", word })}
                  >
                    <Note>Outra pessoa vai ter que descobrir. Não conte para ninguém.</Note>
                  </TextForm>
                </>
              ) : (
                <Note>Você está assistindo. Entra na próxima partida.</Note>
              )}
              {view.phase === "writing" && owner && written >= WHOAMI_MIN_PLAYERS ? (
                <div className="flex flex-col items-start gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    loading={starting}
                    disabled={!connected}
                    onClick={async () => {
                      setStarting(true);
                      const ack = await send("game:start-round");
                      setStarting(false);
                      if (!ack.ok) toast.error(gameErrorMessage(ack.error, "whoami"));
                    }}
                  >
                    Começar sem quem falta
                  </Button>
                  <Note>
                    {missing.length > 1 ? "Faltam" : "Falta"}{" "}
                    {joinNames(missing.map((player) => memberName(members, player.id)))}. Quem não
                    escreve fica sem palavra na rodada.
                  </Note>
                </div>
              ) : null}
            </section>
          ) : null}

          {view.phase === "reveal" && me?.word ? (
            <section aria-label="Sua palavra" className="flex min-w-0 flex-col gap-1">
              <Note>Você era</Note>
              <p className="text-[28px] leading-8 font-semibold tracking-[-0.03em] break-words sm:text-[40px] sm:leading-[44px]">
                <TypedWord key={view.round} word={me.word} />
              </p>
              <Note>
                {me.authorId ? `Escrita por ${memberName(members, me.authorId)}. ` : ""}
                {me.solvedMs === null
                  ? "Você não descobriu."
                  : `Você descobriu em ${formatClock(me.solvedMs)}.`}
              </Note>
            </section>
          ) : null}

          <PeopleGrid
            view={view}
            members={members}
            you={you}
            onAccept={(guessId) => intendOrToast({ type: "accept-guess", guessId })}
          />

          {view.phase === "guessing" ? (
            <Questions
              key={view.round}
              view={view}
              members={members}
              you={you}
              connected={connected}
              onAsk={(text) => intend({ type: "ask", text })}
              onAnswer={(questionId, answer) =>
                answer.kind === "tip"
                  ? intend({ type: "answer", questionId, answer })
                  : intendOrToast({ type: "answer", questionId, answer })
              }
            />
          ) : null}
        </>
      )}
    </section>
  );
}

function NextIn({
  deadline,
  clock,
  label,
}: { deadline: number; clock: ServerClock; label: string }) {
  const seconds = useSecondsLeft(deadline, clock);
  return (
    <Note>
      {label} <span className="font-mono tabular-nums">{seconds}</span> s
    </Note>
  );
}
