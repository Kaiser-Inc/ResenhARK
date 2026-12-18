"use client";

import { MemberAvatar } from "@/components/avatar/member-avatar";
import { Button } from "@/components/ui/button";
import { TextForm } from "@/components/whoami/text-form";
import { joinNames, memberName, splitQuestions } from "@/lib/whoami";
import {
  type MemberView,
  QUESTION_MAX_LENGTH,
  TIP_MAX_LENGTH,
  type WhoamiAnswer,
  type WhoamiQuestionView,
  type WhoamiQuick,
  type WhoamiView,
} from "@resenhark/shared";
import { useEffect, useRef, useState } from "react";

const QUICK: { value: WhoamiQuick; label: string }[] = [
  { value: "yes", label: "Sim" },
  { value: "no", label: "Não" },
  { value: "kinda", label: "Mais ou menos" },
];

/** Resolves to the reason of a refusal, or null. */
type Answer = (questionId: string, answer: WhoamiAnswer) => Promise<string | null>;

function Voters({ ids, members }: { ids: string[]; members: MemberView[] }) {
  return (
    <span aria-hidden="true" className="inline-flex flex-wrap items-center gap-0.5">
      {ids.map((id) => {
        const member = members.find((m) => m.id === id);
        return member ? (
          <MemberAvatar key={id} name={member.name} avatar={member.avatar} size={20} />
        ) : null;
      })}
    </span>
  );
}

function QuestionItem({
  question,
  view,
  members,
  you,
  connected,
  onAnswer,
}: {
  question: WhoamiQuestionView;
  view: WhoamiView;
  members: MemberView[];
  you: string;
  connected: boolean;
  onAnswer: Answer;
}) {
  const [tipOpen, setTipOpen] = useState(false);
  const asker = view.players.find((p) => p.id === question.askerId);
  const mine = question.askerId === you;
  const canAnswer =
    !mine &&
    asker?.solvedMs === null &&
    (!view.focus || question.askerId === view.focus) &&
    view.players.some((p) => p.id === you);
  const names = (ids: string[]) => joinNames(ids.map((id) => memberName(members, id)));
  const answered = QUICK.filter(({ value }) => question.quick[value].length > 0);
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-md bg-muted p-3">
      {mine ? null : (
        <p className="text-sm break-words text-muted-foreground">
          {memberName(members, question.askerId)}
          {asker?.word ? (
            <>
              {" é "}
              <span className="font-medium text-foreground">{asker.word}</span>
            </>
          ) : null}
        </p>
      )}
      <p className="text-base leading-6 font-medium break-words">{question.text}</p>
      {canAnswer ? (
        <div className="flex flex-wrap gap-2">
          {QUICK.map(({ value, label }) => (
            <Button
              key={value}
              type="button"
              variant={question.quick[value].includes(you) ? "default" : "outline"}
              aria-pressed={question.quick[value].includes(you)}
              disabled={!connected}
              onClick={() => void onAnswer(question.id, { kind: "quick", value })}
            >
              {label}
            </Button>
          ))}
          <Button
            type="button"
            variant="ghost"
            aria-expanded={tipOpen}
            onClick={() => setTipOpen(!tipOpen)}
          >
            Dar uma dica
          </Button>
        </div>
      ) : null}
      {canAnswer && tipOpen ? (
        <TextForm
          label="Sua dica"
          action="Enviar"
          variant="outline"
          placeholder="Sem falar a palavra"
          maxLength={TIP_MAX_LENGTH}
          blocked={!connected}
          onSend={async (text) => {
            const refusal = await onAnswer(question.id, { kind: "tip", text });
            if (!refusal) setTipOpen(false);
            return refusal;
          }}
        />
      ) : null}
      {answered.length || question.tips.length ? (
        <ul aria-label="Respostas" className="flex flex-col gap-1 text-sm">
          {answered.length ? (
            <li className="flex flex-wrap gap-x-4 gap-y-1">
              {answered.map(({ value, label }) => (
                <span key={value} className="inline-flex flex-wrap items-center gap-1">
                  <span aria-hidden="true">
                    {label}{" "}
                    <span className="font-mono font-semibold tabular-nums">
                      {question.quick[value].length}
                    </span>
                  </span>
                  <Voters ids={question.quick[value]} members={members} />
                  <span className="sr-only">{`${label}: ${names(question.quick[value])}. `}</span>
                </span>
              ))}
            </li>
          ) : null}
          {question.tips.map((tip) => (
            <li key={tip.playerId} className="min-w-0 break-words">
              <span className="text-muted-foreground">{memberName(members, tip.playerId)}:</span>{" "}
              {tip.text}
            </li>
          ))}
        </ul>
      ) : mine ? (
        <p className="text-sm text-muted-foreground">Ninguém respondeu ainda.</p>
      ) : null}
    </li>
  );
}

export function Questions({
  view,
  members,
  you,
  connected,
  onAsk,
  onAnswer,
}: {
  view: WhoamiView;
  members: MemberView[];
  you: string;
  connected: boolean;
  onAsk: (text: string) => Promise<string | null>;
  onAnswer: Answer;
}) {
  const me = view.players.find((p) => p.id === you);
  const { pending, others, mine } = splitQuestions(view, you);
  // In spotlight only the focus asks.
  const canAsk =
    me?.hasWord === true && me.solvedMs === null && (!view.focus || view.focus === you);
  const heading = useRef<HTMLHeadingElement>(null);
  const answering = useRef(false);
  const pendingIds = pending.map((q) => q.id).join();

  // An answered question moves to another list and takes the focused button with it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a change of the pending list matters
  useEffect(() => {
    if (answering.current && document.activeElement === document.body)
      heading.current?.focus({ preventScroll: true });
    answering.current = false;
  }, [pendingIds]);

  const list = (label: string, questions: WhoamiQuestionView[]) =>
    questions.length ? (
      <section aria-label={label} className="flex min-w-0 flex-col gap-2">
        <h3 className="text-sm font-medium text-muted-foreground">{label}</h3>
        <ul className="flex min-w-0 flex-col gap-2">
          {questions.map((question) => (
            <QuestionItem
              key={question.id}
              question={question}
              view={view}
              members={members}
              you={you}
              connected={connected}
              onAnswer={(id, answer) => {
                answering.current = true;
                return onAnswer(id, answer);
              }}
            />
          ))}
        </ul>
      </section>
    ) : null;

  return (
    <section aria-label="Perguntas" className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold outline-hidden">
          Perguntas
        </h2>
        <p className="text-sm text-muted-foreground">
          Opcional. Em call, dá para perguntar só de voz.
        </p>
      </div>
      {/* One column: ask, answer the others, then your own. Two columns: the others beside yours. */}
      <div className="grid min-w-0 items-start gap-6 xl:grid-cols-2 xl:grid-rows-[auto_1fr]">
        {canAsk ? (
          <TextForm
            label="Pergunte ao time"
            action="Perguntar"
            variant="outline"
            placeholder="Ex.: Eu sou uma pessoa real?"
            maxLength={QUESTION_MAX_LENGTH}
            blocked={!connected}
            onSend={onAsk}
          />
        ) : null}
        <div className="flex min-w-0 flex-col gap-4 xl:col-start-1 xl:row-span-2 xl:row-start-1">
          {list("Esperando sua resposta", pending)}
          {list(me ? "Já respondidas" : "Perguntas do time", others)}
          {pending.length + others.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhuma pergunta do time por enquanto.</p>
          ) : null}
        </div>
        {list("Suas perguntas", mine)}
      </div>
    </section>
  );
}
