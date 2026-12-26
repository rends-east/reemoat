import { useState, type ReactNode } from "react";
import { Button, Empty } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { Pending, ROW, useLoad, useRefusal } from "../account/bits";
import { useApp } from "../context";
import { ago, Modal } from "../parts";
import type { CallPage, Connection } from "./api";
import { ACCESS_WORDS, callWords } from "./model";

/** One's own connections, or with `w` everybody's in that workspace. */
export function ConnectionList({ w, rows, onEnded }: { w: string | null; rows: readonly Connection[]; onEnded: () => void }): ReactNode {
  const { store } = useApp();
  const refusal = useRefusal();
  const [asking, setAsking] = useState<Connection | null>(null);
  const end = (one: Connection): void => {
    setAsking(null);
    void store.client.connections.end(w, one.id).then(
      () => {
        toast("ok", "Connection ended.");
        onEnded();
      },
      (cause: unknown) => {
        const words = refusal(cause);
        if (words !== null) toast("error", words);
        onEnded();
      },
    );
  };
  if (rows.length === 0) return <p className="text-sm text-muted">No program is connected.</p>;
  return (
    <>
      <ul>
        {rows.map((one) => (
          <li key={one.id} className={ROW}>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium wrap-anywhere">{one.client}</span>
              <span className="block text-2xs wrap-anywhere text-faint">
                {[one.person?.name, one.workspace?.name, ACCESS_WORDS[one.access], one.usedAt === null ? "not used yet" : `used ${ago(one.usedAt)}`].filter(Boolean).join(" · ")}
              </span>
            </span>
            <Button size="sm" ariaLabel={`End ${one.client}`} onClick={() => setAsking(one)}>End</Button>
          </li>
        ))}
      </ul>
      {asking !== null && (
        <Modal
          title={`End ${asking.client}?`}
          onClose={() => setAsking(null)}
          footer={
            <>
              <Button onClick={() => setAsking(null)}>Cancel</Button>
              <Button tone="primary" onClick={() => end(asking)}>End connection</Button>
            </>
          }
        >
          <p className="text-sm">It is refused at its next call, and has to be allowed again to come back.</p>
        </Modal>
      )}
    </>
  );
}

/** Thirty days of calls, without their contents; asked for when opened. */
export function CallLog({ w }: { w: string | null }): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="tap min-h-9 text-sm text-muted underline underline-offset-2 hover:text-fg">
        {open ? "Hide the log" : "Show the log"}
      </button>
      {open && <Calls w={w} />}
    </div>
  );
}

function Calls({ w }: { w: string | null }): ReactNode {
  const { store } = useApp();
  const refusal = useRefusal();
  const first = useLoad(() => store.client.connections.log(w, null));
  const [more, setMore] = useState<CallPage | null>(null);
  const [busy, setBusy] = useState(false);
  if (first.data === null) return <Pending of={first} />;
  const entries = [...first.data.entries, ...(more?.entries ?? [])];
  const next = more === null ? first.data.next : more.next;
  if (entries.length === 0) return <Empty>Nothing in the last 30 days.</Empty>;
  const earlier = (): void => {
    setBusy(true);
    void store.client.connections.log(w, next).then(
      (page) => {
        setMore({ entries: [...(more?.entries ?? []), ...page.entries], next: page.next });
        setBusy(false);
      },
      (cause: unknown) => {
        const words = refusal(cause);
        if (words !== null) toast("error", words);
        setBusy(false);
      },
    );
  };
  return (
    <>
      <p className="mt-1 text-xs text-muted">The last 30 days, without what was said or read.</p>
      <ul className="mt-1">
        {entries.map((one) => (
          <li key={one.id} className="border-b border-edge py-1.5 last:border-b-0">
            <span className="block font-mono text-xs wrap-anywhere">{callWords(one)}</span>
            <span className="block text-2xs wrap-anywhere text-faint">{[w !== null && one.person.name, one.client, ago(one.at), one.targetId].filter(Boolean).join(" · ")}</span>
          </li>
        ))}
      </ul>
      {next !== null && <Button size="sm" className="mt-2" disabled={busy} onClick={earlier}>Earlier</Button>}
    </>
  );
}
