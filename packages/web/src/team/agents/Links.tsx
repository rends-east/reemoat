/** What the tabs of skills and of tools share: a row of one thing given, and the reading before it is accepted. */
import { useEffect, useState, type ReactNode } from "react";
import { Confirm, Button as KitButton, ListRow, RowActions, Stack, Switch, type MenuItem } from "@reemoat/ui";
import { Button, Skeleton } from "../../ui/bits";
import { useApp } from "../context";
import { Modal } from "../parts";
import { conflicted, stateWords, waitsAcceptance } from "../skills/model";
import type { LinkState } from "../skills/types";

export interface LinkAct {
  label: string;
  danger?: boolean;
  onPick: () => void;
  /** Asked first, in a dialog: its title and the words on its button. */
  ask?: { title: string; confirm: string };
}

export function LinkRow({ name, to, state, mine, note, review, toggle, acts = [], extra }: {
  name: string;
  /** Where its name leads, if this person may see it. */
  to?: string | undefined;
  state: LinkState;
  mine: boolean;
  note?: string | undefined;
  review?: (() => void) | undefined;
  toggle?: { on: boolean; disabled: boolean; change: () => void } | undefined;
  acts?: readonly LinkAct[];
  extra?: ReactNode;
}): ReactNode {
  const [asking, setAsking] = useState<LinkAct | null>(null);
  return (
    <>
      <ListRow
        title={name}
        {...(to !== undefined && { href: to })}
        note={
          <Stack gap="xs">
            <span className={waitsAcceptance({ state }) ? "text-danger" : ""}>
              {stateWords({ state }, mine)}
              {note !== undefined && ` · ${note}`}
            </span>
            {review !== undefined && <span><KitButton size="sm" kind="secondary" onClick={review}>Review and accept</KitButton></span>}
            {extra}
          </Stack>
        }
        {...(acts.length > 0 && {
          menu: <RowActions label={`Actions for ${name}`} items={acts.map((one): MenuItem => ({ kind: "act", label: one.label, ...(one.danger === true && { danger: true }), onPick: () => (one.ask === undefined ? one.onPick() : setAsking(one)) }))} />,
        })}
      >
        {toggle !== undefined && <Switch label={`Use ${name}`} on={toggle.on} disabled={toggle.disabled} onChange={toggle.change} />}
      </ListRow>
      {asking?.ask !== undefined && (
        <Confirm title={asking.ask.title} confirm={asking.ask.confirm} danger={asking.danger === true} onClose={() => setAsking(null)} onConfirm={() => (setAsking(null), asking.onPick())} />
      )}
    </>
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
          <Button size="sm" tone="finish" disabled={view === null || !view.ok || busy} onClick={() => void send()}>Accept</Button>
        </>
      }
    >
      {notice !== null && <p role="alert" className="mb-2 text-sm text-danger">{notice}</p>}
      {view === null ? notice === null && <Skeleton rows={4} /> : view.body}
    </Modal>
  );
}
