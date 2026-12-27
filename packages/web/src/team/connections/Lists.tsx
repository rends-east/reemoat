import { useState, type ReactNode } from "react";
import { Button, Confirm, Empty, List, ListRow, Stack, Text } from "@reemoat/ui";
import { toast } from "../../ui/Toast";
import { Pending, useLoad, useRefusal } from "../account/bits";
import { useApp } from "../context";
import { ago } from "../parts";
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
  if (rows.length === 0) return <Text tone="muted" as="p">No program is connected.</Text>;
  return (
    <>
      <List look="plain">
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
    <Stack gap="xs">
      <Text role="small" tone="muted" as="p">The last 30 days, without what was said or read.</Text>
      <List look="plain">
        {entries.map((one) => (
          <ListRow
            key={one.id}
            title={<Text role="small" mono wrap>{callWords(one)}</Text>}
            note={[w !== null && one.person.name, one.client, ago(one.at), one.targetId].filter(Boolean).join(" · ")}
          />
        ))}
      </List>
      {next !== null && (
        <div>
          <Button size="sm" disabled={busy} onClick={earlier}>Earlier</Button>
        </div>
      )}
    </Stack>
  );
}
