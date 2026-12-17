"use client";

import { useSecondsLeft } from "@/components/hitline/countdown";
import type { ServerClock } from "@/lib/server-clock";
import { cn } from "@/lib/utils";
import { formatClock } from "@/lib/whoami";

const WARNING_SECONDS = 10;

export function WhoamiClock({ deadline, clock }: { deadline: number; clock: ServerClock }) {
  const seconds = useSecondsLeft(deadline, clock);
  const ending = seconds <= WARNING_SECONDS;
  return (
    <>
      <span
        role="timer"
        aria-label="Tempo restante"
        className={cn(
          "font-mono text-2xl leading-8 font-semibold tabular-nums",
          ending && "text-destructive",
        )}
      >
        {formatClock(seconds * 1000)}
      </span>
      <span aria-live="polite" className="sr-only">
        {ending && seconds > 0 ? "Faltam 10 segundos." : ""}
      </span>
    </>
  );
}
