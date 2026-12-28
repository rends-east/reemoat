import { useEffect, useState, type ReactNode } from "react";
import { Button, Confirm, Inline, List, ListRow, QuietPick, Segments, Stack, Text, FormRow } from "@reemoat/ui";
import { toast } from "../../ui/Toast";
import { Pending, useLoad, useRefusal } from "../account/bits";
import { useApp } from "../context";
import { ago, taskKey } from "../parts";
import { href } from "../route";
import { Panel } from "../settings/kit";
import type { CallPage, Connection, LogAsk } from "./api";
import { ACCESS_WORDS, callWords, type LogShown } from "./model";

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
  if (rows.length === 0) return <List><ListRow title={<Text tone="muted">No program is connected.</Text>} /></List>;
  return (
    <>
      <List>
        {rows.map((one) => (
          <ListRow
            key={one.id}
            title={<Text weight={500} wrap>{one.client}</Text>}
            note={[one.person?.name, one.workspace?.name, ACCESS_WORDS[one.access], one.usedAt === null ? "not used yet" : `used ${ago(one.usedAt)}`].filter(Boolean).join(" · ")}
          >
            <Button size="sm" label={`End ${one.client}`} onClick={() => setAsking(one)}>End</Button>
          </ListRow>
        ))}
      </List>
      {asking !== null && (
        <Confirm title={`End ${asking.client}?`} confirm="End connection" danger onClose={() => setAsking(null)} onConfirm={() => end(asking)}>
          <Text as="p">It is refused at its next call, and has to be allowed again to come back.</Text>
        </Confirm>
      )}
    </>
  );
}

/** Thirty days of calls, without their contents. */
export function Calls({ w }: { w: string | null }): ReactNode {
  const [shown, setShown] = useState<LogShown>("all");
  const [client, setClient] = useState("");
  const [programs, setPrograms] = useState<readonly string[]>([]);
  const only = { ...(shown === "writes" && { writes: true }), ...(shown === "failed" && { failed: true }), ...(client !== "" && { client }) };
  const items = [{ value: "", label: "Any program" }, ...programs.map((one) => ({ value: one, label: one }))];
  return (
    <Stack gap="s">
      <Inline gap="xs" wrap justify="between">
        <Segments<LogShown> label="Which calls" items={[{ value: "all", label: "All" }, { value: "writes", label: "Writes" }, { value: "failed", label: "Failed" }]} value={shown} onChange={setShown} />
        {programs.length > 1 && <QuietPick label="Program" value={client} items={items} onChange={setClient} look="words" trigger={<span>{client === "" ? "Any program" : client}</span>} />}
      </Inline>
      <Lines key={`${shown} ${client}`} w={w} only={only} onPrograms={setPrograms} />
    </Stack>
  );
}

function Lines({ w, only, onPrograms }: { w: string | null; only: LogAsk; onPrograms: (clients: readonly string[]) => void }): ReactNode {
  const { store, state } = useApp();
  const refusal = useRefusal();
  const first = useLoad(() => store.client.connections.log(w, null, only));
  const [more, setMore] = useState<CallPage | null>(null);
  const [busy, setBusy] = useState(false);
  const clients = first.data?.clients;
  useEffect(() => {
    if (clients !== undefined) onPrograms(clients);
  }, [clients]);
  if (first.data === null) return <Panel><Pending of={first} /></Panel>;
  const entries = [...first.data.entries, ...(more?.entries ?? [])];
  const next = more === null ? first.data.next : more.next;
  if (entries.length === 0) return <List><ListRow title={<Text tone="muted">Nothing in the last 30 days.</Text>} /></List>;
  const earlier = (): void => {
    setBusy(true);
    void store.client.connections.log(w, next, only).then(
      (page) => {
        setMore({ ...page, entries: [...(more?.entries ?? []), ...page.entries] });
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
    <List>
        {entries.map((one) => {
          const task = state.tasks.find((held) => held.id === one.targetId);
          const failed = one.outcome !== "ok";
          return (
            <ListRow
              key={one.id}
              title={
                <span title={one.tool}>
                  <Text as="span" tone={failed ? "danger" : "fg"} wrap>{callWords(one)}</Text>
                  {task !== undefined && (
                    <>
                      {" · "}
                      <a href={href.task(task.id)} className="underline">{taskKey(task)}</a>
                    </>
                  )}
                </span>
              }
              note={
                <>
                  {[w !== null && one.person.name, one.client, ago(one.at)].filter(Boolean).join(" · ")}
                  {failed && one.reason !== null && <Text as="p" role="small" tone="danger" wrap>{one.reason}</Text>}
                </>
              }
            />
          );
        })}
      {next !== null && <FormRow kind="act" label="Earlier" onPress={() => !busy && earlier()} />}
    </List>
  );
}
