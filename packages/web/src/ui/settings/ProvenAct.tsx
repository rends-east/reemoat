import { useState, type FormEvent, type ReactNode } from "react";
import { changePasswordError } from "../../account";
import type { Me } from "../../wire";
import { Button, DangerButton, FIELD, Spinner, type DangerIcon } from "../bits";
import { Field } from "../kit/Field";

/** An account its API key signs in has no password to ask for, and the server asks it for none. */
export function hasPassword(me: Me): boolean {
  return me.hasPassword !== false;
}

/** The name goes with it, hidden, so a password manager offers the right entry. */
export function CurrentPassword({
  me,
  label = "Password",
  value,
  onChange,
  autoFocus = false,
}: {
  me: Me;
  label?: string;
  value: string;
  onChange: (next: string) => void;
  autoFocus?: boolean;
}): ReactNode {
  return (
    <>
      <input type="text" name="username" autoComplete="username" value={me.name} readOnly tabIndex={-1} className="sr-only" />
      {hasPassword(me) && (
        <Field label={label}>
          {({ id }) => (
            <input
              id={id}
              type="password"
              autoComplete="current-password"
              value={value}
              onChange={(event) => onChange(event.target.value)}
              autoFocus={autoFocus}
              className={FIELD}
            />
          )}
        </Field>
      )}
    </>
  );
}

/** One act that takes the current password, on a screen of its own: a sign-in alone is not enough for it (Q1.667). */
export function ProvenAct({
  me,
  consequence,
  label,
  danger,
  run,
  failureText = changePasswordError,
  onCancel,
}: {
  me: Me;
  consequence?: string;
  label: string;
  /** Its glyph, which makes it a danger: Enter then does nothing, and only the button acts. */
  danger?: DangerIcon;
  /** Leaves this screen on success. */
  run: (password: string | undefined) => Promise<unknown>;
  failureText?: (cause: unknown) => string;
  onCancel: () => void;
}): ReactNode {
  const [current, setCurrent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = !busy && (!hasPassword(me) || current.length > 0);

  const act = (): void => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    // No `finally`: a success leaves this screen, and the button must not come back for a second press.
    void run(hasPassword(me) ? current : undefined).catch((cause: unknown) => {
      setError(failureText(cause));
      setBusy(false);
    });
  };

  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (danger === undefined) act();
      }}
      className="flex max-w-sm flex-col gap-4"
    >
      {consequence !== undefined && <p className="text-xs text-muted">{consequence}</p>}
      <CurrentPassword me={me} value={current} onChange={setCurrent} autoFocus />
      {error !== null && <p className="text-sm text-danger">{error}</p>}
      <div className="flex items-center gap-2">
        {danger === undefined ? (
          <Button type="submit" tone="primary" disabled={!ready}>
            {busy ? <Spinner /> : label}
          </Button>
        ) : (
          <DangerButton icon={danger} disabled={!ready} onClick={act}>
            {busy ? <Spinner /> : label}
          </DangerButton>
        )}
        <Button disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
