import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button, Skeleton } from "../../ui/bits";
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
      ) : page.entries.length === 0 ? (
        <p className="text-sm text-muted">Nothing has happened here yet.</p>
      ) : (
        <>
          <ul className="flex flex-col">
            {page.entries.map((entry) => (
              <li key={entry.id}>
                <a href={href.task(entry.taskId)} className="tap flex min-h-9 items-center gap-2 rounded-md px-1 text-xs hover:bg-raised">
                  <span className="w-14 shrink-0 text-faint tabular-nums">{entry.key}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">
                      {entry.kind === "duplicate" ? duplicateWords(actorName(entry.actor as HistoryEvent["actor"] & Parameters<typeof actorName>[0], names), entry.data, names.task) : eventWords({ ...entry, type: "event" } as HistoryEvent, names)}
                    </span>
                    <span className="block truncate text-2xs text-muted">{entry.title}</span>
                  </span>
                  <span className="shrink-0 text-faint">{ago(entry.at)}</span>
                </a>
              </li>
            ))}
          </ul>
          {page.next !== null && (
            <Button size="sm" tone="ghost" onClick={() => void load(page.next)}>
              Show older
            </Button>
          )}
        </>
      )}
    </Section>
  );
}
