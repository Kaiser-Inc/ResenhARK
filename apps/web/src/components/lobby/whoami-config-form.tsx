"use client";

import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { MODE_LABEL, maxMinutes, modeOf, withMode } from "@/lib/whoami";
import { WHOAMI_MINUTES, type WhoamiConfig, type WhoamiMode } from "@resenhark/shared";
import { useId } from "react";

const ROUNDS = [1, 2, 3];
const MODES: WhoamiMode[] = ["rotation", "spotlight"];

type Option = { value: string; label: string };

/** The mode, the minutes and the rounds, plus how long the game can take with `players` online. */
export function WhoamiConfigForm({
  config,
  players,
  onChange,
  disabled = false,
}: {
  config: WhoamiConfig;
  players: number;
  onChange?: (config: WhoamiConfig) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const mode = modeOf(config);
  const fields: { key: keyof WhoamiConfig; label: string; value: string; options: Option[] }[] = [
    {
      key: "mode",
      label: "Modo",
      value: mode,
      options: MODES.map((value) => ({ value, label: MODE_LABEL[value] })),
    },
    {
      key: "minutes",
      label: mode === "spotlight" ? "Minutos por vez" : "Minutos por rodada",
      value: String(config.minutes),
      options: WHOAMI_MINUTES[mode].map((value) => ({
        value: String(value),
        label: `${value} min`,
      })),
    },
    {
      key: "rounds",
      label: "Rodadas",
      value: String(config.rounds),
      options: ROUNDS.map((value) => ({ value: String(value), label: String(value) })),
    },
  ];
  const estimate = (
    <p className="text-sm text-muted-foreground">
      Até {maxMinutes(config, players)} min de partida
      {mode === "spotlight" ? ", com uma vez por jogador em cada rodada." : "."}
    </p>
  );

  function change(key: keyof WhoamiConfig, value: string) {
    if (!onChange) return;
    if (key === "mode") onChange(withMode(config, value as WhoamiMode));
    else onChange({ ...config, [key]: Number(value) } as WhoamiConfig);
  }

  if (!onChange)
    return (
      <div className="flex flex-col gap-3">
        <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
          {fields.map(({ key, label, value, options }) => (
            <div key={key}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium">
                {options.find((option) => option.value === value)?.label ?? value}
              </dd>
            </div>
          ))}
        </dl>
        {estimate}
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map(({ key, label, value, options }) => (
          <Field key={key}>
            <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
            <Select
              items={options}
              value={value}
              disabled={disabled}
              onValueChange={(next) => {
                if (next) change(key, next);
              }}
            >
              <SelectTrigger id={`${id}-${key}`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ))}
      </div>
      {estimate}
    </div>
  );
}
