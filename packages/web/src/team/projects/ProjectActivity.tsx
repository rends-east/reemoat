import { useCallback, useEffect, useState, type ReactNode } from "react";
import { FormRow, List, ListRow, Text } from "@reemoat/ui";
import { Skeleton } from "../../ui/bits";
import type { ActivityEntry } from "../api";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { ago } from "../parts";
import { Section } from "../people/TeamPage";
import { href } from "../route";
import { actorName, eventWords } from "../talk";
import { duplicateWords } from "../ties";
import type { HistoryEvent } from "../types";

/** What happened to a project's tasks, newest first, a page at a time. */
export function ProjectActivity({ projectId }: { projectId: string }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const [page, setPage] = useState<{ entries: ActivityEntry[]; next: string | null } | null>(null);
  const moved = state.tasks.reduce((latest, task) => (task.projectId === projectId && task.updatedAt > latest ? task.updatedAt : latest), 0);

  const load = useCallback(
    async (cursor: string | null): Promise<void> => {
      await store.act(async (w) => {
        const got = await store.client.projectActivity(w, projectId, cursor);
        setPage((held) => (cursor === null || held === null ? got : { entries: [...held.entries, ...got.entries], next: got.next }));
      });
    },
    [store, projectId],
  );
  useEffect(() => void load(null), [load, moved]);

  return (
    <Section title="Activity">
      {page === null ? (
        <Skeleton rows={3} />
      ) : (
        <List>
          {page.entries.length === 0 && <ListRow title={<Text tone="muted">Nothing has happened here yet.</Text>} />}
          {page.entries.map((entry) => (
            <ListRow
              key={entry.id}
              href={href.task(entry.taskId)}
              lead={<span className="inline-block w-16 text-xs whitespace-nowrap text-faint tabular-nums">{entry.key}</span>}
              title={<span className="block truncate text-xs">{entry.kind === "duplicate" ? duplicateWords(actorName(entry.actor as HistoryEvent["actor"] & Parameters<typeof actorName>[0], names), entry.data, names.task) : eventWords({ ...entry, type: "event" } as HistoryEvent, names)}</span>}
              note={entry.title}
              aside={ago(entry.at)}
            />
          ))}
          {page.next !== null && <FormRow kind="act" label="Show older" onPress={() => void load(page.next)} />}
        </List>
      )}
    </Section>
  );
}
