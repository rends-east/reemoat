import { Check, Lock } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Card, Confirm, Icon, Inline, Reserve, List, ListRow, Notice, Page, Section, Segments as UiSegments, Switch, Text } from "@reemoat/ui";
import { ApiError, errorText } from "../../http";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import type { MenuIcon } from "../../ui/kit/menuModel";
import { useShell } from "../shell/PageHeader";

/** One section of the settings: its name, a word on it, its own acts, then what it holds. */
export function SettingsBody({ title, note, scope, actions, wide = false, children }: { title: string; note?: ReactNode; scope?: string; actions?: ReactNode; wide?: boolean; children: ReactNode }): ReactNode {
  const { phone } = useShell();
  return (
    <Page width={wide ? "wide" : "text"} title={title} titleHidden={phone} {...(note !== undefined && { note })} {...(scope !== undefined && { scope })} {...(actions !== undefined && { acts: actions })}>
      {children}
    </Page>
  );
}

export function SettingsGroup({ title, note, action, part = false, children }: { title?: string; note?: ReactNode; action?: ReactNode; part?: boolean; children: ReactNode }): ReactNode {
  return (
    <Section part={part} {...(title !== undefined && { title })} {...(note !== undefined && { note })} {...(action !== undefined && { action })}>
      {children}
    </Section>
  );
}

/** Not clipped, so that a menu opened from a row stands over what follows. */
export function SettingsCard({ children }: { children: ReactNode }): ReactNode {
  return <List>{children}</List>;
}

/** The name and its note on the left, the control on the right; `stacked` puts a field under the words on a narrow screen. */
export function SettingRow({ label, note, htmlFor, stacked = false, children }: { label: ReactNode; note?: ReactNode; htmlFor?: string; stacked?: boolean; children?: ReactNode }): ReactNode {
  return (
    <ListRow title={label} stacked={stacked} {...(note !== undefined && { note })} {...(htmlFor !== undefined && { htmlFor })}>
      {children}
    </ListRow>
  );
}

export function SettingSwitch({ label, note, on, disabled = false, onChange }: { label: string; note?: ReactNode; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }): ReactNode {
  return (
    <ListRow title={label} {...(note !== undefined && { note })}>
      <Switch label={label} on={on} disabled={disabled} onChange={onChange} />
    </ListRow>
  );
}

export function Segments<T extends string>({ label, items, value, onChange }: { label: string; items: readonly { value: T; label: string; count?: number }[]; value: T; onChange: (value: T) => void }): ReactNode {
  return <UiSegments label={label} items={items} value={value} onChange={onChange} />;
}

/** Over what a member reads and only an owner or an admin changes. */
export function ViewOnly(): ReactNode {
  const { state } = useApp();
  const names = state.members.filter((one) => one.role === "owner" || one.role === "admin").slice(0, 3).map((one) => one.name);
  return <Notice>View only · Only owners and admins can change these settings.{names.length > 0 && ` Ask ${names.join(", ")}.`}</Notice>;
}

export function LockMark(): ReactNode {
  return (
    <span title="Only owners and admins can change this" className="shrink-0">
      <Text tone="faint"><Icon as={Lock} size={14} /></Text>
    </span>
  );
}

/** A group whose card holds a whole form rather than rows. */
export function Panel({ title, note, action, children }: { title?: string; note?: ReactNode; action?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <SettingsGroup {...(title !== undefined && { title })} note={note} action={action}>
      <Card>{children}</Card>
    </SettingsGroup>
  );
}

/** A value shown to somebody who may not change it. */
export const Read = ({ children }: { children: string }): ReactNode => <Text tone="muted" wrap><span className="whitespace-pre-wrap">{children === "" ? "—" : children}</span></Text>;

export type SaveState = "idle" | "saving" | "saved" | "failed";

const AUTOSAVE_MS = 650;

export interface Autosave {
  value: string;
  state: SaveState;
  change(next: string): void;
  /** Sends what waits at once, as on leaving the field; after a failure, it sends the same value again. */
  flush(): void;
  retry(): void;
  /** Drops what waits and its timer, for a draft that cannot be saved as it stands. */
  cancel(): void;
}

export type Report = (state: SaveState, retry?: () => void) => void;

export function useSaveMark(): [{ state: SaveState; retry?: () => void }, Report] {
  const [mark, setMark] = useState<{ state: SaveState; retry?: () => void }>({ state: "idle" });
  return [mark, (state, retry) => setMark({ state, ...(retry !== undefined && { retry }) })];
}

/** A text field that saves itself; what was typed stays until the server has taken it. With `after` null, only on leaving it. */
export function useAutosave(held: string, save: (value: string) => Promise<string | null>, report: Report = () => {}, after: number | null = AUTOSAVE_MS): Autosave {
  const [draft, setDraft] = useState<string | null>(null);
  const [state, setState] = useState<SaveState>("idle");
  const waiting = useRef<string | null>(null);
  const sent = useRef<string | null>(null);
  const timer = useRef(0);
  const queue = useRef(Promise.resolve());
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => {
    sent.current = null;
  }, [held]);
  const flush = (): void => {
    window.clearTimeout(timer.current);
    const next = waiting.current;
    if (next === null) return;
    waiting.current = null;
    sent.current = next;
    setState("saving");
    report("saving");
    queue.current = queue.current.then(async () => {
      const refused = await latest.current(next);
      if (refused === null) {
        setDraft((now) => (now === next ? null : now));
        setState("saved");
        report("saved");
      } else {
        if (sent.current === next) sent.current = null;
        waiting.current ??= next;
        toast("error", refused);
        setState("failed");
        report("failed", () => flushed.current());
      }
    });
  };
  const flushed = useRef(flush);
  flushed.current = flush;
  // Leaving the section is leaving the field; a value that failed is sent once more rather than dropped.
  useEffect(() => () => flushed.current(), []);
  return {
    value: draft ?? held,
    state,
    flush,
    retry: flush,
    cancel: () => {
      window.clearTimeout(timer.current);
      waiting.current = null;
    },
    change: (next) => {
      setDraft(next);
      waiting.current = next === (sent.current ?? held) ? null : next;
      window.clearTimeout(timer.current);
      if (after !== null && waiting.current !== null) timer.current = window.setTimeout(() => flushed.current(), after);
    },
  };
}

const SAVING = <Text role="small" tone="muted">Saving…</Text>;
const SAVED = (
  <Inline gap="2xs">
    <Icon as={Check} size={14} />
    <Text role="small" tone="muted">Saved</Text>
  </Inline>
);

export function SaveMark({ state, retry }: { state: SaveState; retry?: () => void }): ReactNode {
  return (
    <Reserve widest={[SAVING, SAVED]} flat={state !== "failed"}>
      <span role="status">
        <Inline gap="xs">
          {state === "saving" && SAVING}
          {state === "saved" && SAVED}
          {state === "failed" && <Text role="small" tone="danger">Couldn't save</Text>}
          {state === "failed" && retry !== undefined && <Button size="sm" kind="quiet" onClick={retry}>Retry</Button>}
        </Inline>
      </span>
    </Reserve>
  );
}

/** A question before something is taken away: the words, Cancel and one red button. */
export function ConfirmAct({ title, words, act, danger = true, onAct, onClose }: { title: string; words: ReactNode; act: string; danger?: boolean; icon?: MenuIcon; onAct: () => void; onClose: () => void }): ReactNode {
  return (
    <Confirm title={title} confirm={act} danger={danger} onClose={onClose} onConfirm={() => (onClose(), onAct())}>
      <Text as="p" wrap>{words}</Text>
    </Confirm>
  );
}

/** A choice or a switch: taken at once, its refusal kept to stand under its own row. */
export function useAct(report: Report): [string | null, (work: () => Promise<string | null>) => Promise<boolean>] {
  const [fault, setFault] = useState<string | null>(null);
  return [
    fault,
    async (work) => {
      report("saving");
      const refused = await work();
      setFault(refused);
      report(refused === null ? "saved" : "idle");
      return refused === null;
    },
  ];
}

export interface Field {
  value: string;
  error: string | null;
  change(next: string): void;
  /** On leaving the field: what waits is sent, and a refused value gives the old one back. */
  leave(): void;
}

/** A field that saves itself after a pause or on leaving; with `onLeave` true of the value, on leaving only. */
export function useField(held: string, save: (value: string) => Promise<string | null>, report: Report, onLeave: (value: string) => boolean = () => false): Field {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const waiting = useRef<string | null>(null);
  const timer = useRef(0);
  const gone = useRef(false);
  const queue = useRef(Promise.resolve());
  const latest = useRef(save);
  latest.current = save;
  const send = (): void => {
    window.clearTimeout(timer.current);
    const next = waiting.current;
    if (next === null) return;
    waiting.current = null;
    report("saving");
    queue.current = queue.current.then(async () => {
      const refused = await latest.current(next);
      setError(refused);
      report(refused === null ? "saved" : "idle");
      if (refused === null || gone.current) setDraft((now) => (now === next ? null : now));
    });
  };
  const sent = useRef(send);
  sent.current = send;
  useEffect(() => () => sent.current(), []);
  return {
    value: draft ?? held,
    error,
    change: (next) => {
      gone.current = false;
      setDraft(next);
      setError(null);
      window.clearTimeout(timer.current);
      waiting.current = next === held ? null : next;
      if (waiting.current !== null && !onLeave(next)) timer.current = window.setTimeout(() => sent.current(), AUTOSAVE_MS);
    },
    leave: () => {
      gone.current = true;
      if (waiting.current !== null) return send();
      if (error === null) return;
      setDraft(null);
      setError(null);
    },
  };
}

/** Null once the server has taken it, else its refusal in words. */
export function useServer(): (work: () => Promise<unknown>) => Promise<string | null> {
  const { store } = useApp();
  return async (work) => {
    try {
      await work();
      return null;
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      return errorText(cause);
    }
  };
}
