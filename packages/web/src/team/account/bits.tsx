import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { changePasswordError } from "../../account.js";
import { errorText } from "../../http.js";
import { type DangerIcon } from "../../ui/bits";
import { Button, CopyButton, Dialog, DialogBody, DialogFoot, DialogHead, Empty, Form, FormGroup, FormRow, Input, Skeleton, Stack, Text, useSettled } from "@reemoat/ui";
import { keeper, keptRead } from "../kept.js";
import { useApp } from "../context.js";
import { accountApi, type AccountApi } from "./api.js";
import { endsSession } from "./words.js";

export const useAccountApi = (): AccountApi => accountApi(useApp().extras !== null);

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

export function useLoad<T>(read: () => Promise<T>, key?: string, again = ""): Loaded<T> {
  const refusal = useRefusal();
  const keep = keeper();
  const held = key === undefined ? undefined : keptRead<T>(`load ${key}`);
  const [got, setGot] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wanted = useRef(key);
  wanted.current = key;
  const data = held ?? got;
  if (key !== undefined && data !== got) setGot(data);
  const set = (next: T): void => {
    if (key !== undefined) keep(`load ${key}`, next);
    setGot(() => next);
  };
  const reload = (): void => {
    setError(null);
    void read().then(
      (next) => {
        if (key !== undefined) keep(`load ${key}`, next);
        if (wanted.current === key) setGot(() => next);
      },
      (cause: unknown) => wanted.current === key && setError(refusal(cause)),
    );
  };
  useEffect(reload, [key, again]);
  const settled = useSettled(data !== null || error !== null);
  return { data: settled ? data : null, error, reload, set };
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

export function TextRow({ label, value, onChange, type = "text", autoComplete = "off", placeholder, error = null, autoFocus = false }: TextProps): ReactNode {
  return (
    <FormRow
      label={label}
      {...(error !== null && { error })}
      field={<Input bare verbatim label={label} type={type} value={value} onChange={onChange} autoComplete={autoComplete} {...(placeholder !== undefined && { placeholder })} autoFocus={autoFocus} />}
    />
  );
}

export function TextField({ hint, ...row }: TextProps): ReactNode {
  const field = (
    <FormGroup {...(typeof hint === "string" && { note: hint })}>
      <TextRow {...row} />
    </FormGroup>
  );
  if (hint === undefined || typeof hint === "string") return field;
  return (
    <Stack gap="xs">
      {field}
      {hint}
    </Stack>
  );
}

export function Ask({
  title,
  label,
  username,
  ready = true,
  danger,
  words = changePasswordError,
  run,
  onClose,
  children,
}: {
  title: string;
  label: string;
  username?: string;
  ready?: boolean;
  danger?: DangerIcon;
  words?: (cause: unknown) => string;
  run: () => Promise<unknown>;
  onClose: () => void;
  children?: ReactNode;
}): ReactNode {
  const refusal = useRefusal();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const can = !busy && ready;

  const act = (): void => {
    if (!can) return;
    setBusy(true);
    setError(null);
    void run()
      .catch((cause: unknown) => setError(refusal(cause, words)))
      .finally(() => setBusy(false));
  };

  return (
    <Dialog title={title} width="md" onClose={onClose}>
      <DialogHead locked={busy} />
      <Form onSubmit={() => danger === undefined && act()} busy={busy} {...(username !== undefined && { username })}>
        <DialogBody>
          <Stack gap="s">
            {children}
            {error !== null && <p role="alert"><Text tone="danger">{error}</Text></p>}
          </Stack>
        </DialogBody>
        <DialogFoot>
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

export function Secret({ title, value, note, onClose }: { title: string; value: string; note?: string; onClose: () => void }): ReactNode {
  return (
    <Dialog title={title} width="sm" onClose={onClose}>
      <DialogHead />
      <DialogBody>
        <FormGroup {...(note !== undefined && { note })}>
          <FormRow label={<span className="select-all"><Text role="small" mono wrap>{value}</Text></span>}>
            <CopyButton value={value} label="it" />
          </FormRow>
        </FormGroup>
      </DialogBody>
    </Dialog>
  );
}
