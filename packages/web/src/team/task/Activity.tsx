import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button, Empty, Skeleton, tabPill } from "../../ui/bits";
import { useNames } from "../comments/names";
import { PinnedComments, Thread } from "../comments/Thread";
import { useApp } from "../context";
import { ago } from "../parts";
import { actorName, answeredByComment, eventWords, feedItems, isHandoff } from "../talk";
import { duplicateWords } from "../ties";
import { handoffGroups, usePrefs } from "../prefs";
import type { Run, Task } from "../types";
import { RunBlock } from "./RunBlock";

type Filter = "all" | "comments" | "events";

export function Activity({ task, runs }: { task: Task; runs: Run[] }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const [filter, setFilter] = useState<Filter>("all");
  const [folded, setFolded] = useState(false);
  const entries = state.talk.get(task.id);
  const [failed, setFailed] = useState(false);
  const prefs = usePrefs();
  const [opened, setOpened] = useState<readonly string[]>([]);
  const missing = entries === undefined;
  const load = useCallback((): void => {
    setFailed(false);
    void store.loadTalk(task.id).then((done) => setFailed(!done));
  }, [store, task.id]);
  // Again whenever it was dropped, as after a change of role.
  useEffect(() => {
    if (missing) load();
  }, [load, missing]);
  // And on opening the page, for what changed while it was shut.
  useEffect(() => {
    if (!missing) load();
  }, [load]);
  const focus = state.focus?.taskId === task.id ? state.focus : null;
  // Where the inbox pointed; a moment later, so that a shut thread has opened.
  useEffect(() => {
    if (focus === null || entries === undefined) return;
    const id = focus.commentId ?? focus.runId;
    if (id === undefined) return store.box.focused();
    const timer = window.setTimeout(() => {
      const found = document.getElementById(id);
      if (found === null) return;
      found.scrollIntoView({ block: "center" });
      store.box.focused();
    }, 100);
    return () => window.clearTimeout(timer);
  }, [store, focus, entries, runs]);
  const items = feedItems(entries ?? [], runs).filter((item) => filter === "all" || (filter === "comments" ? item.kind === "thread" : item.kind !== "thread"));

  const drawn = (item: (typeof items)[number]): ReactNode =>
    item.kind === "event" ? (
      <p key={item.key} className="flex items-center gap-2 px-1 text-xs text-muted">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-edge-strong" />
        <span className="min-w-0 flex-1">{item.event.kind === "duplicate" ? duplicateWords(actorName(item.event.actor, names), item.event.data, names.task) : eventWords(item.event, names)}{item.event.via !== undefined && ` via ${item.event.via.client}`}</span>
        <span className="shrink-0 text-faint">{ago(item.at)}</span>
      </p>
    ) : item.kind === "run" ? (
      <RunBlock key={item.key} run={item.run} answered={answeredByComment(item.run, entries ?? [])} />
    ) : (
      <Thread key={item.key} task={task} thread={item.thread} folded={folded} />
    );

  return (
    <section aria-label="Activity" className="mt-6 border-t border-edge pt-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-1 text-base font-semibold">Activity</h2>
        {(["all", "comments", "events"] as const).map((one) => (
          <button key={one} type="button" aria-pressed={filter === one} onClick={() => setFilter(one)} className={tabPill(filter === one)}>
            {one === "all" ? "All" : one === "comments" ? "Comments" : "Events"}
          </button>
        ))}
        <span className="flex-1" />
        <Button size="sm" tone="ghost" onClick={() => setFolded(!folded)}>{folded ? "Expand threads" : "Collapse threads"}</Button>
      </div>
      <PinnedComments task={task} comments={(entries ?? []).flatMap((one) => (one.type === "comment" ? [one.comment] : []))} />
      {entries === undefined && failed ? (
        <Empty failed action={<Button onClick={load}>Retry</Button>}>The comments and history did not load.</Empty>
      ) : entries === undefined ? (
        <Skeleton rows={3} />
      ) : (
        <div className="flex flex-col gap-3">
          {handoffGroups(items, (item) => prefs.foldHandoffs && isHandoff(item)).map((group) => {
            if (!group.handoffs) return drawn(group.item);
            const key = group.items[0]!.key;
            // What the inbox points at is never left folded away.
            const shown = opened.includes(key) || group.items.some((item) => item.key === focus?.commentId);
            return shown ? (
              group.items.map(drawn)
            ) : (
              <button key={key} type="button" aria-expanded={false} onClick={() => setOpened([...opened, key])} className="tap flex min-h-8 items-center gap-2 px-1 text-left text-xs text-muted hover:text-fg">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-edge-strong" />
                {group.items.length === 1 ? "A hand-off inside the squad" : `${group.items.length} hand-offs inside the squad`} · Show
              </button>
            );
          })}
          {items.length === 0 && <p className="px-1 text-sm text-muted">Nothing here yet.</p>}
        </div>
      )}
    </section>
  );
}
