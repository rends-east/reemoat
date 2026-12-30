import { EventLine, FormGroup, FormRow, GroupLine, Grow, IconButton, Inline, Segments, Stack, Text } from "@reemoat/ui";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Circle, ScrollText } from "lucide-react";
import { Button, Empty, Icon, Skeleton } from "../../ui/bits";
import { useNames } from "../comments/names";
import { PinnedComments, SystemLine, Thread } from "../comments/Thread";
import { useApp } from "../context";
import { ago, AgentAvatar, duration, LabelDot, PersonAvatar, PriorityMark, StatusMark } from "../parts";
import { rightsOf } from "../roles";
import { actorName, answeredByComment, dateWords, eventWords, feedItems, showsActivityFilter } from "../talk";
import { duplicateWords } from "../ties";
import type { HistoryEvent, Priority, Run, Task } from "../types";
import { feedBlocks, feedCounts, layout, newVisit, press, seen, stamp, summary, summaryWords, type Block, type EventRow, type Filter, type Layout, type Row, type Visit } from "./feed";
import { Follow } from "./Followers";
import { LogWindow } from "./LogWindow";
import { hasLog } from "./model";
import { RunBlock } from "./RunBlock";

const Age = ({ at }: { at: number }): ReactNode => <span title={stamp(at)}>{ago(at)}</span>;

function Span({ from, to }: { from: number; to: number }): ReactNode {
  return ago(from) === ago(to) ? (
    <Age at={to} />
  ) : (
    <>
      {/* On a phone the first of the two says "ago" for neither, so that the words keep their room. */}
      <span title={stamp(from)}>
        {ago(from).replace(/ ago$/, "")}
        {ago(from).endsWith(" ago") && <span className="hidden sm:inline"> ago</span>}
      </span>{" "}
      – <Age at={to} />
    </>
  );
}

export function Activity({ task, runs }: { task: Task; runs: Run[] }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const [filter, setFilter] = useState<Filter>("all");
  const entries = state.talk.get(task.id);
  const [failed, setFailed] = useState(false);
  const [, setPressed] = useState(0);
  const [log, setLog] = useState<Run | null>(null);
  const visit = useRef<{ task: string; held: Visit }>({ task: task.id, held: newVisit() });
  if (visit.current.task !== task.id) visit.current = { task: task.id, held: newVisit() };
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
  const wanted = focus?.commentId ?? focus?.runId ?? null;
  const all = feedItems(entries ?? [], runs);
  const counts = feedCounts(entries ?? [], runs);
  const choose = showsActivityFilter(all);
  const shown = choose ? filter : "all";
  // Where the inbox or a link points; a moment later, so that what was folded has opened.
  useEffect(() => {
    if (focus === null || entries === undefined) return;
    if (wanted === null) return store.box.focused();
    const timer = window.setTimeout(() => {
      // A failed run's system line is not drawn beside its run, so the run is where it points.
      const behind = entries.flatMap((one) => (one.type === "comment" && one.comment.id === wanted ? [one.comment.system?.runId ?? ""] : []))[0];
      const found = document.getElementById(wanted) ?? (behind === undefined ? null : document.getElementById(behind));
      if (found === null) return setFilter("all");
      found.scrollIntoView({ block: "center" });
      store.box.focused();
    }, 100);
    return () => window.clearTimeout(timer);
  }, [store, focus, entries, runs, shown]);

  const blocks = entries === undefined ? [] : feedBlocks(entries, runs, shown);
  const groups = new Map<string, Layout>();
  blocks.forEach((block, index) => {
    if (block.kind === "group" && shown === "all") groups.set(block.key, layout(block.rows, index === blocks.length - 1, visit.current.held, wanted));
  });
  // Runs come apart from the history; until both are here nothing is known to be at the end.
  const ready = entries !== undefined && state.runs.has(task.id);
  useLayoutEffect(() => {
    if (ready) for (const drawn of groups.values()) seen(visit.current.held, drawn);
  });
  const toggle = (rows: Row[], open: boolean): void => {
    press(visit.current.held, rows, open);
    setPressed((count) => count + 1);
  };

  const actorFace = (actor: HistoryEvent["actor"]): ReactNode => {
    if (actor.type === "agent") return <AgentAvatar agent={state.agents.find((one) => one.id === actor.id)} size={16} />;
    if (actor.type === "person") return <PersonAvatar id={actor.id} name={names.person(actor.id)} size={16} />;
    return <Icon as={Circle} size={12} />;
  };

  const markOf = (event: HistoryEvent): ReactNode => {
    const to = (event.data as Record<string, unknown> | null)?.["to"];
    if (event.kind === "status" && typeof to === "string") return <StatusMark status={to} />;
    if (event.kind === "priority" && typeof to === "string") return <PriorityMark priority={to as Priority} choice />;
    return actorFace(event.actor);
  };

  /** A sentence with its subject apart, so that the name stands out; one not said of anybody is left whole. */
  const said = (row: EventRow): { name: string; words: string; labels: { name: string; dot: ReactNode }[] } => {
    const { event } = row;
    const who = actorName(event.actor, names);
    const sentence =
      row.date !== undefined
        ? `${who} ${dateWords(event.data, row.date)}`
        : row.labels !== undefined
          ? `${who} ${row.labels.added ? "added" : "removed"} label`
          : event.kind === "duplicate"
            ? duplicateWords(who, event.data, names.task)
            : eventWords(event, names);
    const via = event.via === undefined ? "" : ` via ${event.via.client}`;
    const own = sentence.startsWith(`${who} `) || sentence.startsWith(`${who},`);
    const labels = (row.labels?.ids ?? []).map((id) => {
      const label = state.labels.find((one) => one.id === id);
      return { name: names.label(id), dot: label === undefined ? null : <LabelDot color={label.color} /> };
    });
    return { name: own ? who : "", words: `${own ? sentence.slice(who.length) : sentence}${via}`, labels };
  };

  const line = (row: Row): ReactNode => {
    if (row.kind === "system") return <SystemLine key={row.key} comment={row.comment} />;
    if (row.kind === "quiet") {
      const { run } = row;
      const agent = state.agents.find((one) => one.id === run.agentId);
      const name = agent?.name ?? "An agent";
      const took = run.startedAt === null || run.finishedAt === null ? "" : ` · ${duration(run.finishedAt - run.startedAt)}`;
      return (
        <EventLine
          key={row.key}
          id={row.key}
          mark={<AgentAvatar agent={agent} size={16} />}
          at={<Age at={row.at} />}
          title={`${name} ran without commenting${took}`}
          {...(rightsOf(state.workspace?.role).runDetails && hasLog(run) && { act: <IconButton icon={ScrollText} label="Full log" size="xs" onClick={() => setLog(run)} /> })}
        >
          <Text role="small" weight={500}>{name}</Text> ran without commenting{took}
        </EventLine>
      );
    }
    const { name, words, labels } = said(row);
    const times = row.count > 1 ? ` ×${row.count}` : "";
    const whole = `${name}${words}${labels.map((one) => ` ${one.name}`).join(",")}${times}`;
    return (
      <EventLine key={row.key} id={row.key} mark={markOf(row.event)} at={<Age at={row.at} />} title={whole}>
        {name !== "" && <Text role="small" weight={500}>{name}</Text>}
        {words}
        {labels.map((one, index) => (
          <span key={index}>
            {" "}
            <span className="inline-flex align-middle">{one.dot}</span> {one.name}
          </span>
        ))}
        {times !== "" && <Text role="small" tone="faint">{times}</Text>}
      </EventLine>
    );
  };

  const facesOf = (rows: Row[]): ReactNode[] => {
    const held = new Map<string, ReactNode>();
    for (const row of rows) {
      const actor = row.kind === "event" ? row.event.actor : row.kind === "quiet" ? { type: "agent", id: row.run.agentId } : row.comment.author;
      if (held.size < 3 && !held.has(actor.id)) held.set(actor.id, <span key={actor.id} className="flex">{actorFace(actor)}</span>);
    }
    return [...held.values()];
  };

  const group = (rows: Row[], drawn: Layout | undefined): ReactNode => {
    if (drawn === undefined || drawn.kind === "plain") return <Stack gap="xs">{rows.map(line)}</Stack>;
    if (drawn.kind === "tail") {
      return (
        <Stack gap="xs">
          <GroupLine open={false} words={`Show ${drawn.hidden} more ${drawn.hidden === 1 ? "event" : "events"}`} onPress={() => toggle(rows, true)} />
          {drawn.rows.map(line)}
        </Stack>
      );
    }
    const open = drawn.kind === "open";
    const { from, to } = summary(rows);
    return (
      <Stack gap="xs">
        <GroupLine open={open} faces={facesOf(rows)} words={summaryWords(rows, names.status)} at={<Span from={from} to={to} />} onPress={() => toggle(rows, !open)} />
        {open && rows.map(line)}
      </Stack>
    );
  };

  const drawn = (block: Block): ReactNode => {
    if (block.kind === "group") return <div key={block.key}>{group(block.rows, groups.get(block.key))}</div>;
    if (block.kind === "thread") return <Thread key={block.key} task={task} thread={block.thread} runs={block.runs} />;
    const by = block.stoppedBy;
    return <RunBlock key={block.key} run={block.run} answered={answeredByComment(block.run, entries ?? [])} stoppedBy={by === null ? null : actorName(by, names)} />;
  };

  return (
    <section aria-label="Activity" className="mt-6 border-t border-edge pt-4">
      <div className="mb-4">
        <Inline gap="xs" wrap controls="sm">
          <Text role="heading" as="h2">Activity</Text>
          {choose && (
            <div className="order-last basis-full sm:order-none sm:basis-auto">
              <Segments label="Activity" items={[{ value: "all", label: "All" }, { value: "comments", label: "Comments", count: counts.comments }, { value: "events", label: "Events", count: counts.events }]} value={filter} onChange={setFilter} />
            </div>
          )}
          <Grow />
          <Follow key={task.id} task={task} />
        </Inline>
      </div>
      <Stack gap="s">
        <PinnedComments task={task} comments={(entries ?? []).flatMap((one) => (one.type === "comment" ? [one.comment] : []))} />
        {entries === undefined && failed ? (
          <Empty failed action={<Button size="sm" onClick={load}>Retry</Button>}>The comments and history did not load.</Empty>
        ) : entries === undefined ? (
          <Skeleton rows={3} />
        ) : (
          <>
            {blocks.map(drawn)}
            {blocks.length === 0 && <FormGroup><FormRow label={<Text tone="muted">Nothing here yet.</Text>} /></FormGroup>}
          </>
        )}
      </Stack>
      {log !== null && <LogWindow run={log} onClose={() => setLog(null)} />}
    </section>
  );
}
