/** What the tabs of skills and of tools share: a row of one thing given, and the reading before it is accepted. */
import { useEffect, useState, type ReactNode } from "react";
import { Button, Skeleton, SwitchKnob } from "../../ui/bits";
import { useApp } from "../context";
import { Modal } from "../parts";
import { conflicted, stateWords, waitsAcceptance } from "../skills/model";
import type { LinkState } from "../skills/types";

export function LinkRow({ name, to, state, mine, note, review, toggle, children }: {
  name: string;
  /** Where its name leads, if this person may see it. */
  to?: string | undefined;
  state: LinkState;
  mine: boolean;
  note?: string | undefined;
  review?: (() => void) | undefined;
  toggle?: { on: boolean; disabled: boolean; change: () => void } | undefined;
  children?: ReactNode;
}): ReactNode {
  return (
    <li className="flex flex-wrap items-center gap-2 px-3 py-2">
      <span className="min-w-0 flex-1 basis-48">
        {to === undefined ? <span className="block text-sm font-medium wrap-anywhere">{name}</span> : <a href={to} className="block text-sm font-medium wrap-anywhere hover:underline">{name}</a>}
        <span className={`block text-xs ${waitsAcceptance({ state }) ? "text-danger" : "text-muted"}`}>
          {stateWords({ state }, mine)}
          {note !== undefined && ` · ${note}`}
        </span>
      </span>
      {review !== undefined && <Button size="sm" tone="primary" onClick={review}>Review and accept</Button>}
      {toggle !== undefined && (
        <button type="button" role="switch" aria-checked={toggle.on} aria-label={`Use ${name}`} disabled={toggle.disabled} onClick={toggle.change} className="tap flex h-9 items-center disabled:opacity-40">
          <SwitchKnob on={toggle.on} />
        </button>
      )}
      {children}
    </li>
  );
}

/** Shows what `read` answers and accepts exactly that; if it has moved, it is read and shown anew. */
export function Accept<T>({ name, read, show, accept, refusal, onClose }: {
  name: string;
  read: () => Promise<T>;
  /** What is shown, or null where there is nothing that could be accepted. */
  show: (shown: T) => { body: ReactNode; ok: boolean };
  accept: (shown: T) => Promise<unknown>;
  refusal: (cause: unknown) => string;
  onClose: () => void;
}): ReactNode {
  const { store } = useApp();
  const [shown, setShown] = useState<{ held: T } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async (): Promise<void> => {
    setShown(null);
    try {
      setShown({ held: await read() });
    } catch (cause) {
      setNotice(refusal(cause));
    }
  };
  useEffect(() => void load(), []);

  const view = shown === null ? null : show(shown.held);
  const send = async (): Promise<void> => {
    if (shown === null) return;
    setBusy(true);
    setNotice(null);
    try {
      await accept(shown.held);
      void store.box.load();
      onClose();
    } catch (cause) {
      setBusy(false);
      if (conflicted(cause)) {
        setNotice("It changed while you were reading. This is how it reads now.");
        await load();
      } else setNotice(refusal(cause));
    }
  };

  return (
    <Modal
      title={`Accept ${name}`}
      wide
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Not now</Button>
          <Button size="sm" tone="primary" disabled={view === null || !view.ok || busy} onClick={() => void send()}>Accept</Button>
        </>
      }
    >
      {notice !== null && <p role="alert" className="mb-2 text-sm text-danger">{notice}</p>}
      {view === null ? notice === null && <Skeleton rows={4} /> : view.body}
    </Modal>
  );
}
