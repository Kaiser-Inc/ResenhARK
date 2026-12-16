"use client";

import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { type ReactNode, useId, useRef, useState } from "react";

/**
 * One text line and its send button. The field is never disabled, so the focus and the draft
 * survive a refusal, a pause and a lost connection; only a sent text leaves the field.
 */
export function TextForm({
  label,
  hideLabel = false,
  action,
  placeholder,
  maxLength,
  blocked = false,
  mono = false,
  variant = "default",
  onSend,
  children,
}: {
  label: string;
  hideLabel?: boolean;
  action: string;
  placeholder?: string;
  maxLength: number;
  blocked?: boolean;
  mono?: boolean;
  variant?: "default" | "outline";
  /** Resolves to the reason of a refusal, or null when the server took the text. */
  onSend: (text: string) => Promise<string | null>;
  children?: ReactNode;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const ready = text.trim().length > 0 && !blocked && !pending;
  return (
    <form
      className="flex min-w-0 flex-col gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        input.current?.focus({ preventScroll: true });
        if (!ready) return;
        setPending(true);
        const refusal = await onSend(text.trim());
        setPending(false);
        setError(refusal);
        // Whatever was typed while the send was on its way stays.
        if (!refusal) setText((current) => (current === text ? "" : current));
      }}
    >
      <Field>
        <FieldLabel htmlFor={id} className={cn(mono && "font-mono", hideLabel && "sr-only")}>
          {label}
        </FieldLabel>
        <div className="flex min-w-0 gap-2">
          <Input
            ref={input}
            id={id}
            value={text}
            maxLength={maxLength}
            placeholder={placeholder}
            autoComplete="off"
            aria-invalid={error !== null}
            aria-describedby={error ? `${id}-error` : undefined}
            className={cn("flex-1", mono && "font-mono")}
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
          />
          <Button type="submit" variant={variant} loading={pending} disabled={!ready && !pending}>
            {action}
          </Button>
        </div>
      </Field>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
      {children}
    </form>
  );
}
