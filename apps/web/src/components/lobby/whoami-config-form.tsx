"use client";

import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { WHOAMI_OPTIONS } from "@/lib/config-options";
import type { WhoamiConfig } from "@resenhark/shared";
import { useId } from "react";

const FIELDS: { key: keyof WhoamiConfig; label: string; unit: string }[] = [
  { key: "minutes", label: "Minutos por rodada", unit: " min" },
  { key: "rounds", label: "Rodadas", unit: "" },
];

export function WhoamiConfigForm({
  config,
  onChange,
  disabled = false,
}: { config: WhoamiConfig; onChange?: (config: WhoamiConfig) => void; disabled?: boolean }) {
  const id = useId();
  if (!onChange)
    return (
      <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
        {FIELDS.map(({ key, label, unit }) => (
          <div key={key}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium">
              {config[key]}
              {unit}
            </dd>
          </div>
        ))}
      </dl>
    );
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {FIELDS.map(({ key, label, unit }) => {
        const options = WHOAMI_OPTIONS[key].map((value) => ({
          value: String(value),
          label: `${value}${unit}`,
        }));
        return (
          <Field key={key}>
            <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
            <Select
              items={options}
              value={String(config[key])}
              disabled={disabled}
              onValueChange={(value) => {
                if (value) onChange({ ...config, [key]: Number(value) } as WhoamiConfig);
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
        );
      })}
    </div>
  );
}
