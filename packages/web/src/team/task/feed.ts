import { fullStamp } from "../prefs";
import { feedItems, type Item } from "../talk";
import type { Comment, HistoryEvent, Run, TimelineEntry } from "../types";
import { strings } from "../../values.js";

export const FOLD_FROM = 3;
export const TAIL = 4;

const ASSIGNEE = new Set(["agent", "person"]);
const ALONE = new Set(["created", "squad_decision", "squad_handoff", "pr_linked", "pr_unlinked", "launch"]);
const SAME_MOMENT = 1000;

export interface EventRow {
  kind: "event";
  key: string;
  ids: string[];
  event: HistoryEvent;
  from: number;
  at: number;
  count: number;
  labels?: { added: boolean; ids: string[] };
  date?: "startOn" | "dueOn";
  merge: string;
}

export type Row =
  | EventRow
  | { kind: "quiet"; key: string; ids: string[]; run: Run; from: number; at: number }
  | { kind: "system"; key: string; ids: string[]; comment: Comment; from: number; at: number };

type Held = Extract<Item, { kind: "thread" }>["thread"];

export type ThreadRun = { after: string; run: Run; stoppedBy: HistoryEvent["actor"] | null };

export type Card =
  | { kind: "thread"; key: string; thread: Held; runs: ThreadRun[] }
  | { kind: "run"; key: string; run: Run; stoppedBy: HistoryEvent["actor"] | null };

export type Block = Card | { kind: "group"; key: string; rows: Row[] };

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});

export const wroteComment = (run: Run, entries: readonly TimelineEntry[]): boolean =>
  entries.some((one) => one.type === "comment" && one.comment.runId === run.id && one.comment.author.type === "agent" && !one.comment.deleted && one.comment.kind !== "system");

export function runShape(run: Run, wrote: boolean): "card" | "quiet" | "none" {
  if (run.status !== "succeeded") return "card";
  return wrote ? "none" : "quiet";
}

export const stamp = (at: number): string => fullStamp(at);

export function placeOf(run: Run, entries: readonly TimelineEntry[]): { runId?: string; commentId?: string } {
  if (runShape(run, wroteComment(run, entries)) !== "none") return { runId: run.id };
  const said = entries.flatMap((one) => (one.type === "comment" && one.comment.runId === run.id && one.comment.author.type === "agent" && !one.comment.deleted ? [one.comment] : []));
  return { commentId: said[said.length - 1]!.id };
}

function eventRow(event: HistoryEvent, merge: string, extra: Partial<EventRow> = {}, key = event.id): EventRow {
  return { kind: "event", key, ids: [event.id], event, from: event.at, at: event.at, count: 1, merge: `${event.actor.type}:${event.actor.id}:${merge}`, ...extra };
}

export function rowsOf(event: HistoryEvent): EventRow[] {
  const data = record(event.data);
  if (ALONE.has(event.kind)) return [eventRow(event, event.id)];
  if (ASSIGNEE.has(event.kind)) return [eventRow(event, "assignee")];
  if (event.kind === "status") return [eventRow(event, `status:${String(data["source"] ?? "")}`)];
  if (event.kind === "property") return [eventRow(event, `property:${String(data["propertyId"])}`)];
  if (event.kind === "labels" || event.kind === "blockers") {
    const from = strings(data["from"]);
    const to = strings(data["to"]);
    const added = to.filter((one) => !from.includes(one));
    const dropped = from.filter((one) => !to.includes(one));
    if ((added.length === 0) === (dropped.length === 0)) return [eventRow(event, event.id)];
    const up = added.length > 0;
    const merge = `${event.kind}:${up ? "added" : "removed"}`;
    return [eventRow(event, merge, event.kind === "labels" ? { labels: { added: up, ids: up ? added : dropped } } : {})];
  }
  if (event.kind === "dates") {
    const from = record(data["from"]);
    const to = record(data["to"]);
    const changed = (["startOn", "dueOn"] as const).filter((side) => (from[side] ?? null) !== (to[side] ?? null));
    if (changed.length === 0) return [eventRow(event, "dates")];
    return changed.map((date) => eventRow(event, `dates:${date}`, { date }, changed.length > 1 ? `${event.id}:${date}` : event.id));
  }
  return [eventRow(event, event.kind)];
}

export function merged(rows: readonly Row[]): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (row.kind !== "event" || last?.kind !== "event" || last.merge !== row.merge) {
      out.push(row);
      continue;
    }
    const people = last.event.kind === "person" && row.event.kind === "person" ? record(last.event.data) : null;
    const event = people === null ? row.event : { ...row.event, data: { ...record(row.event.data), from: people["from"], fromIds: people["fromIds"] ?? (typeof people["from"] === "string" ? [people["from"]] : []) } };
    const labels = row.labels === undefined ? undefined : { added: row.labels.added, ids: [...new Set([...(last.labels?.ids ?? []), ...row.labels.ids])] };
    out[out.length - 1] = {
      ...row,
      event,
      key: last.key,
      ids: [...last.ids, ...row.ids],
      from: last.from,
      count: labels === undefined ? last.count + row.count : 1,
      ...(labels !== undefined && { labels }),
    };
  }
  return out;
}

function replaced(event: HistoryEvent, events: readonly HistoryEvent[]): boolean {
  if (!ASSIGNEE.has(event.kind) || record(event.data)["to"] != null) return false;
  return events.some(
    (one) => one !== event && ASSIGNEE.has(one.kind) && record(one.data)["to"] != null && one.actor.id === event.actor.id && Math.abs(one.at - event.at) < SAME_MOMENT,
  );
}

const runOf = (event: HistoryEvent): string | null => {
  if (event.kind !== "run_cancelled" && event.kind !== "retried") return null;
  const id = record(event.data)["runId"];
  return typeof id === "string" ? id : null;
};

const loneLine = ({ root, replies }: Held): boolean => root.kind === "system" && replies.length === 0;

function runsOfThreads(items: readonly Item[], carded: ReadonlySet<string>): Map<string, Run[]> {
  const home = new Map<string, string>();
  for (const item of items) {
    if (item.kind !== "thread" || loneLine(item.thread)) continue;
    for (const one of [item.thread.root, ...item.thread.replies]) home.set(one.id, item.thread.root.id);
  }
  const out = new Map<string, Run[]>();
  for (const item of items) {
    if (item.kind !== "run" || !carded.has(item.run.id)) continue;
    const root = home.get(item.run.triggerCommentId ?? item.run.commentIds?.[0] ?? "");
    if (root !== undefined) out.set(root, [...(out.get(root) ?? []), item.run]);
  }
  return out;
}

export type Filter = "all" | "comments" | "events";

export function feedBlocks(entries: readonly TimelineEntry[], runs: readonly Run[], filter: Filter): Block[] {
  const events = entries.flatMap((one) => (one.type === "event" ? [one] : []));
  const carded = new Set(filter === "events" ? [] : runs.filter((run) => runShape(run, wroteComment(run, entries)) === "card").map((run) => run.id));
  const out: Block[] = [];
  let rows: Row[] = [];
  const flush = (): void => {
    if (rows.length === 0) return;
    const held = merged(rows);
    out.push({ kind: "group", key: held[0]!.key, rows: held });
    rows = [];
  };
  const card = (one: Card): void => {
    flush();
    out.push(one);
  };
  const items = feedItems(entries, runs);
  const threaded = runsOfThreads(items, carded);
  const inside = new Set([...threaded.values()].flat().map((run) => run.id));
  const stoppedBy = (run: Run): HistoryEvent["actor"] | null => events.find((one) => one.kind === "run_cancelled" && record(one.data)["runId"] === run.id)?.actor ?? null;
  for (const item of items) {
    if (item.kind === "event") {
      const about = runOf(item.event);
      if (filter !== "comments" && !replaced(item.event, events) && !(about !== null && carded.has(about))) rows.push(...rowsOf(item.event));
    } else if (item.kind === "run") {
      if (inside.has(item.run.id)) continue;
      const shape = runShape(item.run, wroteComment(item.run, entries));
      if (shape === "quiet" && filter !== "comments") rows.push({ kind: "quiet", key: item.run.id, ids: [item.run.id], run: item.run, from: item.at, at: item.at });
      if (shape !== "card" || filter === "events") continue;
      card({ kind: "run", key: item.run.id, run: item.run, stoppedBy: stoppedBy(item.run) });
    } else {
      const { root, replies } = item.thread;
      const told = (one: Comment): boolean => one.system?.code === "run_failed" && carded.has(one.system.runId ?? "");
      if (loneLine(item.thread)) {
        if (filter !== "events" && !told(root)) rows.push({ kind: "system", key: root.id, ids: [root.id], comment: root, from: item.at, at: item.at });
      } else if (filter !== "events") {
        const all = [root, ...replies];
        const drawn = [root, ...replies.filter((one) => !told(one))];
        const under = (run: Run): ThreadRun => {
          const given = [run.triggerCommentId, ...(run.commentIds ?? [])];
          const latest = all.reduce((at, one, index) => (given.includes(one.id) ? index : at), 0);
          const after = all.slice(0, latest + 1).reverse().find((one) => drawn.includes(one)) ?? root;
          return { after: after.id, run, stoppedBy: stoppedBy(run) };
        };
        const place = (one: ThreadRun): number => drawn.findIndex((comment) => comment.id === one.after);
        const held = (threaded.get(root.id) ?? []).map(under).sort((a, b) => place(a) - place(b));
        card({ kind: "thread", key: item.key, thread: { root, replies: drawn.slice(1) }, runs: held });
      }
    }
  }
  flush();
  return out;
}

export function feedCounts(entries: readonly TimelineEntry[], runs: readonly Run[]): { comments: number; events: number } {
  return {
    comments: entries.filter((one) => one.type === "comment" && one.comment.kind !== "system" && !one.comment.deleted).length,
    events: feedBlocks(entries, runs, "events").reduce((all, one) => all + (one.kind === "group" ? one.rows.length : 0), 0),
  };
}

export interface Visit {
  open: Set<string>;
  shown: Set<string>;
  shut: Set<string>;
}

export const newVisit = (): Visit => ({ open: new Set(), shown: new Set(), shut: new Set() });

export type Layout =
  | { kind: "plain"; rows: Row[] }
  | { kind: "folded"; rows: Row[] }
  | { kind: "open"; rows: Row[] }
  | { kind: "tail"; rows: Row[]; hidden: number };

export function layout(rows: Row[], last: boolean, visit: Visit, wanted: string | null = null): Layout {
  const has = (set: Set<string>): boolean => rows.some((row) => set.has(row.key));
  const whole: Layout = rows.length < FOLD_FROM ? { kind: "plain", rows } : { kind: "open", rows };
  if (wanted !== null && rows.some((row) => row.ids.includes(wanted))) return rows.length < FOLD_FROM || (last && rows.length <= TAIL) ? { kind: "plain", rows } : whole;
  if (last && rows.length <= TAIL && !has(visit.shut)) return { kind: "plain", rows };
  if (has(visit.open)) return whole;
  if (has(visit.shut)) return { kind: "folded", rows };
  if (has(visit.shown) || last) {
    const fresh = last ? rows.slice(-TAIL) : [];
    const drawn = rows.filter((row) => visit.shown.has(row.key) || fresh.includes(row));
    const hidden = rows.length - drawn.length;
    return hidden === 0 ? whole : { kind: "tail", rows: drawn, hidden };
  }
  return rows.length < FOLD_FROM ? { kind: "plain", rows } : { kind: "folded", rows };
}

export function seen(visit: Visit, drawn: Layout): void {
  if (drawn.kind === "folded") return;
  for (const row of drawn.rows) (drawn.kind === "tail" ? visit.shown : visit.open).add(row.key);
}

export function press(visit: Visit, rows: readonly Row[], open: boolean): void {
  for (const { key } of rows) {
    visit.shown.delete(key);
    if (open) {
      visit.shut.delete(key);
      visit.open.add(key);
    } else {
      visit.open.delete(key);
      visit.shut.add(key);
    }
  }
}

export function summary(rows: readonly Row[]): { status: string | null; quiet: number; events: number; from: number; to: number } {
  let status: string | null = null;
  for (const row of rows) {
    const to = row.kind === "event" && row.event.kind === "status" ? record(row.event.data)["to"] : null;
    if (typeof to === "string") status = to;
  }
  return { status, quiet: rows.filter((row) => row.kind === "quiet").length, events: rows.length, from: rows[0]!.from, to: rows[rows.length - 1]!.at };
}

export function summaryWords(rows: readonly Row[], statusName: (key: string) => string): string {
  const { status, quiet, events } = summary(rows);
  return [status === null ? "" : `Status: ${statusName(status)}`, quiet === 0 ? "" : `${quiet} quiet ${quiet === 1 ? "run" : "runs"}`, `${events} ${events === 1 ? "event" : "events"}`]
    .filter((one) => one !== "")
    .join(" · ");
}
