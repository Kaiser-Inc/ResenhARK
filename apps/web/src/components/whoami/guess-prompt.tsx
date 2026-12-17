"use client";

import { useSecondsLeft } from "@/components/hitline/countdown";
import { TextForm } from "@/components/whoami/text-form";
import type { ServerClock } from "@/lib/server-clock";
import { WORD_MAX_LENGTH, type WhoamiPlayerView } from "@resenhark/shared";

export function GuessPrompt({
  me,
  cooldownUntil,
  clock,
  connected,
  onGuess,
}: {
  me: WhoamiPlayerView;
  cooldownUntil: number | null;
  clock: ServerClock;
  connected: boolean;
  onGuess: (text: string) => Promise<string | null>;
}) {
  const wait = useSecondsLeft(cooldownUntil ?? 0, clock);
  const last = me.guesses.at(-1);
  return (
    <TextForm
      label="$ whoami:"
      action="Palpitar"
      placeholder="Quem é você?"
      maxLength={WORD_MAX_LENGTH}
      mono
      blocked={!connected || wait > 0}
      onSend={onGuess}
    >
      <p className="flex min-h-5 flex-wrap gap-x-2 text-sm text-muted-foreground">
        <output className="min-w-0 break-words">
          {last ? `Palpite ${me.guessCount}: “${last.text}” não é.` : ""}
        </output>
        {wait > 0 ? (
          <span data-guess-pause="true" className="font-medium text-warning">
            Próximo em {wait} s
          </span>
        ) : null}
      </p>
    </TextForm>
  );
}
