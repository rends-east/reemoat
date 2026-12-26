import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { changePasswordError } from "../../account.js";
import { errorText } from "../../http.js";
import type { Me } from "../../wire.js";
import { Button, DangerButton, Empty, FIELD, SkeletonRow, Spinner, type DangerIcon } from "../../ui/bits";
import { Field } from "../../ui/kit/Field";
import { OneTimeSecret } from "../../ui/settings/OneTimeSecret";
import { useApp } from "../context.js";
import { Modal } from "../parts.js";
import { accountApi, type AccountApi } from "./api.js";
import { endsSession } from "./words.js";

export const useAccountApi = (): AccountApi => accountApi(useApp().extras !== null);

/** The words for a refusal, or null where it ended the sign-in: the page then goes to the form once and says nothing. */
export function useRefusal(): (cause: unknown, words?: (cause: unknown) => string) => string | null {
  const { store } = useApp();
  return useCallback(
    (cause, words = errorText) => {
      if (!endsSession(cause)) return words(cause);
      store.signedOut();
      return null;
    },
    [store],
  );
}

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  reload(): void;
  set(data: T): void;
}

export function useLoad<T>(read: () => Promise<T>): Loaded<T> {
  const refusal = useRefusal();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = (): void => {
    setError(null);
    void read().then(setData, (cause: unknown) => setError(refusal(cause)));
  };
  useEffect(reload, []);
  return { data, error, reload, set: setData };
}

export function Pending({ of }: { of: Loaded<unknown> }): ReactNode {
  return of.error === null ? <SkeletonRow /> : <Empty failed action={<Button size="sm" onClick={of.reload}>Try again</Button>}>{of.error}</Empty>;
}

export function TextField({
  label,
  value,
  onChange,
  type = "text",
  autoComplete = "off",
  placeholder,
  hint,
  error = null,
  autoFocus = false,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  type?: "text" | "password" | "email" | "url" | "search";
  autoComplete?: string;
  placeholder?: string;
  hint?: ReactNode;
  error?: string | null;
  autoFocus?: boolean;
}): ReactNode {
  return (
    <Field label={label} hint={hint} error={error}>
      {({ id, describedBy }) => (
        <input
          id={id}
          aria-describedby={describedBy}
          type={type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          placeholder={placeholder}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={autoFocus}
          className={`w-full ${FIELD}`}
        />
      )}
    </Field>
  );
}

/**
 * A question in a sheet: fields, the account's password where the act takes it, and one button.
 * With `danger` Enter does nothing and only the button acts.
 */
export function Ask({
  title,
  label,
  me,
  ready = true,
  danger,
  words = changePasswordError,
  run,
  onClose,
  children,
}: {
  title: string;
  label: string;
  /** Given where identity asks for the current password. */
  me?: Me | null;
  ready?: boolean;
  danger?: DangerIcon;
  words?: (cause: unknown) => string;
  run: (password: string | undefined) => Promise<unknown>;
  onClose: () => void;
  children?: ReactNode;
}): ReactNode {
  const refusal = useRefusal();
  const [current, setCurrent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const proves = me !== undefined && me !== null && me.hasPassword !== false;
  const can = !busy && ready && (!proves || current !== "");

  const act = (): void => {
    if (!can) return;
    setBusy(true);
    setError(null);
    void run(proves ? current : undefined).catch((cause: unknown) => {
      setError(refusal(cause, words));
      setBusy(false);
    });
  };

  return (
    <Modal title={title} onClose={onClose}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (danger === undefined) act();
        }}
        className="flex flex-col gap-4"
      >
        {children}
        {proves && (
          <>
            <input type="text" name="username" autoComplete="username" value={me.name} readOnly tabIndex={-1} className="sr-only" />
            <TextField label="Your password" type="password" autoComplete="current-password" value={current} onChange={setCurrent} />
          </>
        )}
        {error !== null && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button size="sm" disabled={busy} onClick={onClose}>Cancel</Button>
          {danger === undefined ? (
            <Button size="sm" type="submit" tone="primary" disabled={!can}>{busy ? <Spinner /> : label}</Button>
          ) : (
            <DangerButton size="sm" icon={danger} disabled={!can} onClick={act}>{busy ? <Spinner /> : label}</DangerButton>
          )}
        </div>
      </form>
    </Modal>
  );
}

/** A value shown once: it lives in the caller's state and nowhere else. */
export function Secret({ title, value, note, onClose }: { title: string; value: string; note: string; onClose: () => void }): ReactNode {
  return (
    <Modal title={title} onClose={onClose}>
      <OneTimeSecret label={title} value={value} note={note} onDone={onClose} />
    </Modal>
  );
}

export const ROW = "flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b border-edge py-2 last:border-b-0";
