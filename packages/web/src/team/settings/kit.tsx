import { Check, Eye, Lock, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, DangerButton, Icon, SwitchKnob } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import type { MenuIcon } from "../../ui/kit/menuModel";
import { Modal } from "../parts";
import { useShell } from "../shell/PageHeader";

/** One section of the settings: its name, a word on it, its own acts, then what it holds. */
export function SettingsBody({ title, note, scope, actions, wide = false, children }: { title: string; note?: ReactNode; scope?: string; actions?: ReactNode; wide?: boolean; children: ReactNode }): ReactNode {
  const { phone } = useShell();
  const bare = phone && note === undefined && scope === undefined;
  return (
    <div className={`relative mx-auto w-full px-4 py-6 sm:px-8 ${wide ? "max-w-5xl" : "max-w-3xl"}`}>
      <header className={`flex flex-wrap items-start gap-x-3 gap-y-2 ${bare ? "has-[button,a]:mb-4" : "mb-6"}`}>
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
            <span className={phone ? "sr-only" : ""}>{title}</span>
            {scope !== undefined && <span className="rounded-full bg-raised px-2 py-0.5 text-2xs font-medium text-muted">{scope}</span>}
          </h1>
          {note !== undefined && <p className="mt-1 text-sm text-muted">{note}</p>}
        </div>
        {actions !== undefined && <div className={`flex shrink-0 items-center gap-2 text-xs text-muted ${bare ? "min-h-0 [&:not(:has(button,a))]:absolute [&:not(:has(button,a))]:top-1 [&:not(:has(button,a))]:right-4" : "min-h-9 max-sm:min-h-0"}`}>{actions}</div>}
      </header>
      {children}
    </div>
  );
}

export function SettingsGroup({ title, note, action, children }: { title?: string; note?: ReactNode; action?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <section aria-label={title} data-setting={title} className={`mb-8 ${LIT}`}>
      {(title !== undefined || action !== undefined) && (
        <div className="mb-2 flex items-end gap-3">
          <div className="min-w-0 flex-1">
            {title !== undefined && <h2 className="text-sm font-semibold">{title}</h2>}
            {note !== undefined && <p className="mt-0.5 text-xs text-muted">{note}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** What a setting found by the search wears for a moment. */
const LIT = "rounded-lg transition-shadow data-lit:ring-2 data-lit:ring-brand data-lit:ring-offset-4 data-lit:ring-offset-ink";
const LIT_ROW = "transition-colors data-lit:bg-raised data-lit:ring-2 data-lit:ring-brand data-lit:ring-inset";

/** Not clipped, so that a menu opened from a row stands over what follows. */
export function SettingsCard({ children }: { children: ReactNode }): ReactNode {
  return <div className="divide-y divide-edge rounded-lg border border-edge bg-surface">{children}</div>;
}

/** The name and its note on the left, the control on the right; `stacked` puts a field under the words on a narrow screen. */
export function SettingRow({ label, note, htmlFor, stacked = false, children }: { label: ReactNode; note?: ReactNode; htmlFor?: string; stacked?: boolean; children?: ReactNode }): ReactNode {
  const Name = htmlFor === undefined ? "span" : "label";
  return (
    <div data-setting={typeof label === "string" ? label : undefined} className={`flex min-h-14 gap-x-4 gap-y-2 px-4 py-2.5 ${LIT_ROW} ${stacked ? "flex-col sm:flex-row sm:items-center" : "items-center"}`}>
      <div className="min-w-0 flex-1">
        <Name {...(htmlFor !== undefined && { htmlFor })} className="block text-sm font-medium">{label}</Name>
        {note !== undefined && <span className="mt-0.5 block text-xs text-muted">{note}</span>}
      </div>
      {children !== undefined && <div className={stacked ? "w-full sm:w-72 sm:shrink-0" : "flex shrink-0 items-center gap-2"}>{children}</div>}
    </div>
  );
}

export function SettingSwitch({ label, note, on, disabled = false, onChange }: { label: string; note?: ReactNode; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }): ReactNode {
  return (
    <button type="button" role="switch" data-setting={label} aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} className={`tap flex min-h-14 w-full items-center gap-4 px-4 py-2.5 text-left ${LIT_ROW} first:rounded-t-lg last:rounded-b-lg disabled:opacity-60`}>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{label}</span>
        {note !== undefined && <span className="mt-0.5 block text-xs text-muted">{note}</span>}
      </span>
      <SwitchKnob on={on} />
    </button>
  );
}

export function Segments<T extends string>({ label, items, value, onChange }: { label: string; items: readonly { value: T; label: string; count?: number }[]; value: T; onChange: (value: T) => void }): ReactNode {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full flex-wrap gap-0.5 rounded-lg bg-raised p-0.5">
      {items.map((one) => (
        <button
          key={one.value}
          type="button"
          aria-pressed={one.value === value}
          onClick={() => onChange(one.value)}
          className={`tap min-h-8 rounded-md px-3 text-xs font-medium ${one.value === value ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg"}`}
        >
          {one.label}
          {one.count !== undefined && <span className="ml-1.5 text-faint tabular-nums">{one.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Over what a member reads and only an owner or an admin changes. */
export function ViewOnly(): ReactNode {
  const { state } = useApp();
  const names = state.members.filter((one) => one.role === "owner" || one.role === "admin").slice(0, 3).map((one) => one.name);
  return (
    <p className="mb-6 flex items-center gap-2 rounded-lg bg-raised px-4 py-2.5 text-xs text-muted">
      <Icon as={Eye} size={14} className="shrink-0" />
      <span>View only · Only owners and admins can change these settings.{names.length > 0 && ` Ask ${names.join(", ")}.`}</span>
    </p>
  );
}

export function LockMark(): ReactNode {
  return (
    <span title="Only owners and admins can change this" className="shrink-0 text-faint">
      <Icon as={Lock} size={12} />
    </span>
  );
}

/** A group whose card holds a whole form rather than rows. */
export function Panel({ title, note, action, children }: { title?: string; note?: ReactNode; action?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <SettingsGroup {...(title !== undefined && { title })} note={note} action={action}>
      <div className="rounded-lg border border-edge bg-surface px-4 py-3">{children}</div>
    </SettingsGroup>
  );
}

/** A value shown to somebody who may not change it. */
export const Read = ({ children }: { children: string }): ReactNode => <span className="text-sm text-muted wrap-anywhere whitespace-pre-wrap">{children === "" ? "—" : children}</span>;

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

export function SaveMark({ state, retry }: { state: SaveState; retry?: () => void }): ReactNode {
  return (
    <span role="status" className={state === "failed" ? "inline-flex items-center gap-2 text-danger" : "text-muted"}>
      {state === "saving" && "Saving…"}
      {state === "saved" && (
        <span className="inline-flex items-center gap-1">
          <Icon as={Check} size={13} />
          Saved
        </span>
      )}
      {state === "failed" && "Couldn't save"}
      {state === "failed" && retry !== undefined && <Button size="sm" tone="ghost" onClick={retry}>Retry</Button>}
    </span>
  );
}

/** A question before something is taken away: the words, Cancel and one red button. */
export function ConfirmAct({ title, words, act, danger = true, icon = Trash2, onAct, onClose }: { title: string; words: ReactNode; act: string; danger?: boolean; icon?: MenuIcon; onAct: () => void; onClose: () => void }): ReactNode {
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          {danger ? (
            <DangerButton size="sm" icon={icon} onClick={() => (onClose(), onAct())}>{act}</DangerButton>
          ) : (
            <Button size="sm" tone="primary" onClick={() => (onClose(), onAct())}>{act}</Button>
          )}
        </>
      }
    >
      <p className="text-sm wrap-anywhere">{words}</p>
    </Modal>
  );
}
