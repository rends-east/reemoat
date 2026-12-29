import { useCallback, useEffect, useState, type ReactNode } from "react";
import { changePasswordError } from "../../account.js";
import { errorText } from "../../http.js";
import type { Me } from "../../wire.js";
import { type DangerIcon } from "../../ui/bits";
import { Button, CopyButton, Dialog, DialogBody, DialogFoot, DialogHead, Empty, Form, FormGroup, FormRow, Input, Skeleton, Stack, Text } from "@reemoat/ui";
import { useApp } from "../context.js";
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
  if (of.error === null) return <Skeleton rows={1} />;
  return (
    <div role="status">
      <Empty action={<Button size="sm" kind="quiet" onClick={of.reload}>Try again</Button>}>
        <Text tone="danger">{of.error}</Text>
      </Empty>
    </div>
  );
}

interface TextProps {
  label: string;
  value: string;
  onChange: (next: string) => void;
  type?: "text" | "password" | "email" | "url";
  autoComplete?: string;
  placeholder?: string;
  hint?: ReactNode;
  error?: string | null;
  autoFocus?: boolean;
}

/** One row of a card: its label at the left and its words from the label column on, no box. */
export function TextRow({ label, value, onChange, type = "text", autoComplete = "off", placeholder, error = null, autoFocus = false }: TextProps): ReactNode {
  return (
    <FormRow
      label={label}
      {...(error !== null && { error })}
      field={<Input bare verbatim label={label} type={type} value={value} onChange={onChange} autoComplete={autoComplete} {...(placeholder !== undefined && { placeholder })} autoFocus={autoFocus} />}
    />
  );
}

/** A lone field: a card of one row, its hint under the card (a sentence) or under it as it is (a node). */
export function TextField({ hint, ...row }: TextProps): ReactNode {
  return (
    <Stack gap="xs">
      <FormGroup {...(typeof hint === "string" && { note: hint })}>
        <TextRow {...row} />
      </FormGroup>
      {hint !== undefined && typeof hint !== "string" && hint}
    </Stack>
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
  username,
  ready = true,
  danger,
  still = false,
  words = changePasswordError,
  run,
  onClose,
  children,
}: {
  title: string;
  label: string;
  /** Given where identity asks for the current password. */
  me?: Me | null;
  /** The name a password manager files the password under, where the password is asked by a field of the caller's. */
  username?: string;
  ready?: boolean;
  danger?: DangerIcon;
  /** The dialog keeps its top edge while what it holds grows. */
  still?: boolean;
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
  const who = username ?? (proves ? me?.name : undefined);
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
    <Dialog title={title} width="md" still={still} onClose={onClose}>
      <DialogHead />
      <Form onSubmit={() => danger === undefined && act()} busy={busy} {...(who !== undefined && { username: who })}>
        <DialogBody>
          <Stack gap="s">
            {children}
            {proves && <TextField label="Your password" type="password" autoComplete="current-password" value={current} onChange={setCurrent} />}
            {error !== null && <p role="alert"><Text tone="danger">{error}</Text></p>}
          </Stack>
        </DialogBody>
        <DialogFoot>
          <Button size="sm" kind="quiet" disabled={busy} onClick={onClose}>Cancel</Button>
          {danger === undefined ? (
            <Button size="sm" kind="finish" type="submit" busy={busy} disabled={!can}>{label}</Button>
          ) : (
            <Button size="sm" kind="danger" icon={danger} busy={busy} disabled={!can} onClick={act}>{label}</Button>
          )}
        </DialogFoot>
      </Form>
    </Dialog>
  );
}

/** A value shown once: it lives in the caller's state and nowhere else. */
export function Secret({ title, value, note, onClose }: { title: string; value: string; note?: string; onClose: () => void }): ReactNode {
  return (
    <Dialog title={title} width="sm" still onClose={onClose}>
      <DialogHead />
      <DialogBody>
        <FormGroup {...(note !== undefined && { note })}>
          <FormRow label={<span className="select-all"><Text role="small" mono wrap>{value}</Text></span>}>
            <CopyButton value={value} label="it" />
          </FormRow>
        </FormGroup>
      </DialogBody>
      <DialogFoot>
        <Button size="sm" kind="finish" onClick={onClose}>Done</Button>
      </DialogFoot>
    </Dialog>
  );
}
