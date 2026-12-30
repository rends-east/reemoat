/** Comments, mentions and history in words; no React, so the checks can run it. */
import { droppedWords, notStartedWords } from "./reasons.js";
import { today as todayIn } from "./prefs";
import { dayText } from "../ui/kit/days";
import { failureWords } from "./usage/model";
import { skippedWords } from "./processes/model";
import type { Comment, HistoryEvent, MentionType, Outcome, Run, TimelineEntry } from "./types";

export interface Mention {
  type: MentionType;
  id: string;
  name: string;
  /** Said beside the name where it is offered. */
  note?: string;
}

export interface Draft {
  /** What is in the box: a mention reads as `@Name`. */
  text: string;
  picked: Mention[];
  /** The idempotency key and the text it was made for. */
  key: string | null;
  keyFor: string | null;
  /** Of an edit: the revision it was begun on, so that another's change since is refused and not written over. */
  revision?: number;
}

export const EMPTY_DRAFT: Draft = { text: "", picked: [], key: null, keyFor: null };

export const MENTION_TYPE_NAME: Record<MentionType, string> = { agent: "Agent", member: "Person", squad: "Squad", all: "Everybody", skill: "Skill" };

/** The `@` being typed before the caret. */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const match = /(?:^|[\s(])@([^\s@()[\]]{0,40})$/u.exec(text.slice(0, caret));
  if (match === null) return null;
  const query = match[1] ?? "";
  return { start: caret - query.length - 1, query };
}

export function offered(all: readonly Mention[], query: string): Mention[] {
  const needle = query.toLowerCase();
  const starts = (one: Mention): boolean => one.name.toLowerCase().split(/[\s-]/).some((part) => part.startsWith(needle));
  const found = all.filter((one) => one.name.toLowerCase().includes(needle));
  return [...found.filter(starts), ...found.filter((one) => !starts(one))].slice(0, 8);
}

export const cleanName = (name: string): string => name.replace(/[[\]()\\`*_]/g, "").trim() || "Somebody";

/** The name a mention reads as in the box: its own, or numbered where another target already reads so. */
function labelFor(picked: readonly Mention[], chosen: Mention): { name: string; picked: Mention[] } {
  const known = picked.find((one) => one.type === chosen.type && one.id === chosen.id);
  if (known !== undefined) return { name: known.name, picked: [...picked] };
  const base = cleanName(chosen.name);
  let name = base;
  for (let n = 2; picked.some((one) => one.name === name); n += 1) name = `${base} ${n}`;
  return { name, picked: [...picked, { ...chosen, name }] };
}

/** Puts `@Name` in place of what was typed. */
export function insertMention(draft: Draft, at: { start: number; query: string }, chosen: Mention): { draft: Draft; caret: number } {
  const { name, picked } = labelFor(draft.picked, chosen);
  const head = `${draft.text.slice(0, at.start)}@${name} `;
  const text = head + draft.text.slice(at.start + 1 + at.query.length).replace(/^ /, "");
  return { draft: { ...draft, text, picked }, caret: head.length };
}

// Fenced blocks and inline code, which mention nobody.
const CODE = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`)/;

const outsideCode = (text: string, work: (part: string) => string): string =>
  text
    .split(CODE)
    .map((part, index) => (index % 2 === 1 ? part : work(part)))
    .join("");

const escaped = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The text as sent: each picked `@Name` that is still there becomes its link. */
export function composed(draft: Pick<Draft, "text" | "picked">): string {
  if (draft.picked.length === 0) return draft.text;
  const byName = new Map(draft.picked.map((one) => [one.name, one]));
  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map(escaped);
  // One pass, longest first, so a name inside a longer one or inside a link just written is left.
  const pattern = new RegExp(`(^|[\\s(])@(${names.join("|")})(?![\\p{L}\\p{N}_])`, "gu");
  return outsideCode(draft.text, (part) =>
    part.replace(pattern, (_all, before: string, name: string) => {
      const one = byName.get(name)!;
      return `${before}[@${name}](mention://${one.type}/${one.id})`;
    }),
  );
}

const LINK = /(?<!!)\[@?([^\]\n]+)\]\(mention:\/\/(agent|member|squad|all|skill)\/([\w-]+)\)/g;

/** A stored text back into the box, with whom it names. */
export function decomposed(text: string): Draft {
  let picked: Mention[] = [];
  const shown = outsideCode(text, (part) =>
    part.replace(LINK, (_all, name: string, type: MentionType, id: string) => {
      const labelled = labelFor(picked, { type, id, name });
      picked = labelled.picked;
      return `@${labelled.name}`;
    }),
  );
  return { ...EMPTY_DRAFT, text: shown, picked };
}

/** The skills a text picked, once each. */
export function pickedSkills(text: string): { id: string; name: string }[] {
  const found = new Map<string, string>();
  outsideCode(text, (part) => {
    for (const [, name, type, id] of part.matchAll(LINK)) if (type === "skill") found.set(id!, name!);
    return part;
  });
  return [...found].map(([id, name]) => ({ id, name }));
}

/** For drawing: a mention is its name in bold, since its address opens nothing. */
export const shownText = (text: string): string => outsideCode(text, (part) => part.replace(LINK, (_all, name: string) => `**@${name}**`));

// Code, links and bare addresses, inside which a key is part of something else.
const UNLINKED = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`|!?\[(?:[^\[\]]|\[[^\]]*\])*\]\([^)]*\)|<[^>\s]+>|[a-z][a-z0-9+.-]*:\/\/\S+|\bwww\.\S+)/i;

/** A known task's key standing alone becomes a link to it, which is drawn with its title. */
export function linkTasks(text: string, hrefOf: (key: string) => string | null): string {
  return text
    .split(UNLINKED)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part.replace(/(?<![\p{L}\p{N}_\-/#.@\\])[A-Z][A-Z0-9]{0,9}-\d+(?![\p{L}\p{N}_\-/])/gu, (key) => {
            const to = hrefOf(key);
            return to === null ? key : `[${key}](${to})`;
          }),
    )
    .join("");
}

/** The tasks an `@` offers once two letters are typed: by key, then by a word of the title. */
export function offeredTasks<T extends { key: string; title: string }>(tasks: readonly T[], query: string): T[] {
  const needle = query.toLowerCase();
  if (needle.length < 2) return [];
  const keyed = tasks.filter((one) => one.key.toLowerCase().includes(needle));
  return [...keyed, ...tasks.filter((one) => !keyed.includes(one) && one.title.toLowerCase().includes(needle))].slice(0, 5);
}

/** Puts a task's key in place of what was typed. */
export function insertKey(draft: Draft, at: { start: number; query: string }, key: string): { draft: Draft; caret: number } {
  const head = `${draft.text.slice(0, at.start)}${key} `;
  return { draft: { ...draft, text: head + draft.text.slice(at.start + 1 + at.query.length).replace(/^ /, "") }, caret: head.length };
}

/** The same key while the same thing is sent again, a new one once it says something else. */
export function keyed(draft: Draft, sending: string, fresh: () => string): Draft {
  return draft.key !== null && draft.keyFor === sending ? draft : { ...draft, key: fresh(), keyFor: sending };
}

export function readDraft(stored: string | null): Draft {
  try {
    const read = JSON.parse(stored ?? "null") as Partial<Draft> | null;
    if (read === null || typeof read.text !== "string" || !Array.isArray(read.picked)) return EMPTY_DRAFT;
    return { text: read.text, picked: read.picked, key: read.key ?? null, keyFor: read.keyFor ?? null, ...(typeof read.revision === "number" && { revision: read.revision }) };
  } catch {
    return EMPTY_DRAFT;
  }
}

/** Asks after a pause, and lets only the newest question answer. */
export function debounced<Q, A>(ask: (question: Q) => Promise<A>, answer: (value: A | null) => void, later: (run: () => void) => () => void): {
  set(question: Q | null): void;
} {
  let serial = 0;
  let unschedule = (): void => {};
  return {
    set: (question) => {
      const mine = (serial += 1);
      unschedule();
      if (question === null) return answer(null);
      unschedule = later(() => {
        void ask(question).then(
          (value) => {
            if (mine === serial) answer(value);
          },
          () => {
            if (mine === serial) answer(null);
          },
        );
      });
    },
  };
}

const REASONS: Record<string, string> = {
  invocation_not_allowed: "you may not start it",
  target_unavailable: "it is not available",
  project_access_blocked: "no access to this project",
  self_trigger_suppressed: "an agent cannot call itself",
  chain_limit: "the chain of runs reached the workspace's limit",
  already_active: "it is already working on this",
  waiting_on_tasks: "the task is waiting for others",
  handed_to_leader: "the squad's leader takes over",
  squad_archived: "that squad is archived",
  agent_archived: "it was archived",
  agent_runtime_required: "its machine was removed",
  machine_removed: "its machine was removed",
  mover_cannot_start: "you may not start it",
  owner_left: "its owner left the workspace",
  project_access_revoked: "no access to this project",
  task_closed: "the task is closed",
};

export const reasonWords = (reason: string | null): string => (reason === null ? "" : (REASONS[reason] ?? reason.replaceAll("_", " ")));

/** What became of one mentioned agent, after sending or before. */
export function outcomeWords(outcome: Pick<Outcome, "status" | "reason">, name: string, before = false): string {
  const why = reasonWords(outcome.reason);
  if (outcome.status === "queued") return before ? `${name} will start` : `${name} was started`;
  if (outcome.status === "coalesced") return before ? `Joins ${name}'s waiting run` : `Added to ${name}'s waiting run`;
  if (outcome.status === "deferred") return outcome.reason === "waiting_on_tasks" ? `${name} starts when the task stops waiting` : `${name} gets it after the current run`;
  return `${name} ${before ? "will not start" : "was not started"}${why === "" ? "" : `: ${why}`}`;
}

export interface Names {
  person(id: string): string;
  agent(id: string): string;
  project(id: string): string;
  status(value: string): string;
  task(id: string): string;
  label(id: string): string;
  squad?(id: string): string;
}

const HANDOFF_WHY: Record<string, string> = {
  round_limit: ": the same two passed it back and forth too often",
  daily_limit: ": it changed hands too often in a day",
  run_failed: ": a member's run failed",
};

/** A system line by its code; `who` is the agent of the run it speaks of, where that is known. */
/** The reason and the person of a line the server wrote, wherever it put them. */
function why(system: NonNullable<Comment["system"]>): { reason: string | null; by: string | null } {
  const held = { ...(system as { reason?: unknown; by?: unknown }), ...(system.detail as { reason?: unknown; by?: unknown } | undefined) };
  return { reason: typeof held.reason === "string" ? held.reason : null, by: typeof held.by === "string" ? held.by : null };
}

export function systemWords(system: NonNullable<Comment["system"]>, who: string | null, names?: Pick<Names, "person">): string {
  // A delegated run is another task's, so who ran it may be unknown here.
  const whom = who ?? "an agent";
  const detail = failureWords(system.detail?.code ?? "") ?? system.detail?.message ?? system.detail?.code?.replaceAll("_", " ") ?? "";
  const after = detail === "" ? "" : `: ${detail}`;
  switch (system.code) {
    case "folder_notice":
      return system.detail?.message ?? "Files in this task's folder are to be removed.";
    case "squad_handoff":
      return `The squad's leader takes over${HANDOFF_WHY[system.detail?.reason ?? ""] ?? ""}.`;
    case "mention_refused":
      return `Could not call ${system.targets?.join(", ") || "that agent"}.`;
    case "run_failed":
      return `${who === null ? "A run" : `${who}'s run`} failed${after}`;
    case "connect_expired":
      return "A request to connect an app ran out without an answer.";
    case "connect_cancelled":
      return "A request to connect an app was cancelled.";
    case "chain_limit":
      return "Not started: the chain of runs reached the workspace's limit. A person's comment or change starts it again.";
    case "not_started": {
      const { reason, by } = why(system);
      if (reason === null) return "Not started: whoever moved it may not start the agent.";
      return notStartedWords(reason, who ?? system.targets?.[0] ?? "The agent", by === null ? null : (names?.person(by) ?? null));
    }
    case "run_dropped":
      return droppedWords(why(system).reason, who ?? system.targets?.[0] ?? "An agent") ?? `${who ?? "An agent"}’s run was dropped.`;
    case "delegated_failed":
      return `Work handed to ${whom} failed${after}`;
    case "child_done_paused":
      return "Finished subtasks have started the parent's agent too often; not again for an hour.";
    case "delegated_gave_up":
      return `Work handed to ${whom} keeps failing; its caller is not woken again.`;
    default:
      return system.code.replaceAll("_", " ");
  }
}

export const actorName = (actor: { type: string; id: string }, names: Names): string =>
  actor.type === "person" || actor.type === "member" ? names.person(actor.id) : actor.type === "agent" ? names.agent(actor.id) : "Reemoat";

export function eventWords(event: HistoryEvent, names: Names): string {
  const who = actorName(event.actor, names);
  const data = (event.data ?? {}) as Record<string, unknown>;
  const read = (key: "from" | "to"): string | null => (typeof data[key] === "string" ? (data[key] as string) : null);
  const from = read("from");
  const to = read("to");
  switch (event.kind) {
    case "squad": {
      const squad = (id: string): string => names.squad?.(id) ?? "a squad";
      if (to !== null) return `${who} gave it to the squad ${squad(to)}`;
      return from === null ? `${who} changed the squad` : `${who} took it from the squad ${squad(from)}`;
    }
    case "squad_decision": {
      const note = typeof data["note"] === "string" && data["note"] !== "" ? `: ${data["note"]}` : "";
      const said = data["action"] === "no_action" ? "decided that nothing needs doing" : data["action"] === "failed" ? "could not decide what to do" : "made a decision";
      return `${who}, leading the squad, ${said}${note}`;
    }
    case "squad_handoff": {
      const round = typeof data["round"] === "number" && data["round"] > 1 ? ` (round ${data["round"]})` : "";
      return `${who} passed it to ${to === null ? "another member" : names.agent(to)}${round}`;
    }
    case "launch": {
      const verb = data["action"] === "start" ? "started" : data["action"] === "stop" ? "stopped" : "restarted";
      return `${who} ${verb} ${typeof data["name"] === "string" ? data["name"] : "a launch"}`;
    }
    case "step_handoff": {
      const handler = (data["handler"] ?? {}) as { type?: string; id?: string };
      const id = handler.id ?? "";
      const to_ = handler.type === "agent" ? names.agent(id) : handler.type === "squad" ? `the squad ${names.squad?.(id) ?? ""}`.trimEnd() : names.person(id);
      return `The process handed it to ${to_} on entering ${names.status(String(data["status"]))}`;
    }
    case "step_skipped":
      if (data["reason"] === "mover_cannot_start" || data["reason"] === "project_access_blocked") {
        const to = typeof data["agentId"] === "string" ? names.agent(data["agentId"]) : "the step’s agent";
        const said = data["reason"] === "mover_cannot_start" ? `${who} may not start ${to}` : "who it hands to does not see this project";
        return `Entering ${names.status(String(data["status"]))} started nobody: ${said}`;
      }
      return `Entering ${names.status(String(data["status"]))} assigned nobody: ${skippedWords(data["reason"])}`;
    case "move_skipped":
      return `It was not moved to ${names.status(String(data["status"]))}: the project's process has no such status`;
    case "wakeup_created":
      return `${who} set a wake-up`;
    case "wakeup_enabled":
      return `${who} turned a wake-up on`;
    case "wakeup_disabled":
      return `${who} turned a wake-up off`;
    case "wakeup_deleted":
      return `${who} deleted a wake-up`;
    case "wakeup_triggered":
      return event.actor.type === "system" ? "A wake-up fired" : `${who} woke an agent by hand`;
    case "wakeup_paused":
      return "A wake-up was paused";
    case "wakeup_timed_out":
      return "A wake-up gave up at its deadline";
    case "wakeup_checkin":
      return `${who} checked in${typeof data["note"] === "string" ? `: ${data["note"]}` : ""}`;
    case "created":
      return `${who} created the task`;
    case "pr_linked":
      return `${who} linked ${pullName(data)}`;
    case "pr_unlinked":
      return `${who} unlinked ${pullName(data)}`;
    case "pr_auto_complete_changed":
      return data["disabled"] === true ? `${who} stopped merging from moving it` : `${who} let merging move it`;
    case "status":
      if (data["source"] === "mapping" && from !== null && to !== null) return `${who} moved it from ${names.status(from)} to ${names.status(to)} with a change of process. Nobody was started.`;
      if (data["source"] === "pr_automation" && to !== null) return `${mergedWords(data["pulls"])} moved it to ${names.status(to)}`;
      return from === null || to === null ? `${who} changed the status` : `${who} changed status from ${names.status(from)} to ${names.status(to)}`;
    case "agent":
    case "person": {
      if (to === null) return `${who} removed the assignee`;
      if (to === event.actor.id) return `${who} assigned it to themselves`;
      return `${who} assigned it to ${event.kind === "agent" ? names.agent(to) : names.person(to)}`;
    }
    case "title":
      if (to === null) return `${who} renamed it`;
      return from === null ? `${who} renamed it to “${to}”` : `${who} renamed it from “${from}” to “${to}”`;
    case "description":
      return `${who} edited the description`;
    case "project":
      // A side is absent where there was no project, or one the reader does not see.
      if (to !== null) return `${who} moved it to the project ${names.project(to)}`;
      return from === null ? `${who} changed the project` : `${who} removed it from the project ${names.project(from)}`;
    case "retried":
      return `${who} retried a run`;
    case "run_cancelled":
      return `${who} stopped a run`;
    case "priority": {
      const word = (value: string): string => PRIORITY_WORD[value] ?? value;
      if (to === null) return `${who} changed the priority`;
      return from === null ? `${who} set the priority to ${word(to)}` : `${who} changed priority from ${word(from)} to ${word(to)}`;
    }
    case "parent":
      if (to !== null) return `${who} made it a subtask of ${names.task(to)}`;
      return from === null ? `${who} changed the parent` : `${who} took it out of ${names.task(from)}`;
    case "stage":
      return typeof data["to"] === "number" ? `${who} put it in stage ${data["to"]}` : `${who} removed its stage`;
    case "blockers":
      return changed(who, data, names.task, "made it wait for", "stopped it waiting for", "changed what it waits for");
    case "property": {
      const name = typeof data["name"] === "string" ? data["name"] : "a property";
      const to = typeof data["to"] === "string" ? data["to"] : null;
      return to === null ? `${who} cleared ${name}` : `${who} set ${name} to ${data["type"] === "date" ? dayText(to, todayIn()) : to}`;
    }
    case "labels":
      return changed(who, data, names.label, "added label", "removed label", "changed the labels");
    case "dates": {
      const sides = (["startOn", "dueOn"] as const).filter((side) => (dateOf(data["from"], side) ?? null) !== (dateOf(data["to"], side) ?? null));
      return `${who} ${sides.length === 0 ? "changed the dates" : sides.map((side) => dateWords(data, side)).join(" and ")}`;
    }
    default:
      return `${who} changed ${event.kind.replaceAll("_", " ")}`;
  }
}

const PRIORITY_WORD: Record<string, string> = { urgent: "Urgent", high: "High", medium: "Medium", low: "Low", none: "No priority" };

const dateOf = (side: unknown, key: "startOn" | "dueOn"): string | null => {
  const value = typeof side === "object" && side !== null ? (side as Record<string, unknown>)[key] : null;
  return typeof value === "string" ? value : null;
};

/** What became of one of the two dates, without who did it. */
export function dateWords(data: unknown, side: "startOn" | "dueOn"): string {
  const to = dateOf((data as Record<string, unknown> | null)?.["to"], side);
  const name = side === "startOn" ? "start date" : "due date";
  return to === null ? `removed the ${name}` : `set the ${name} to ${dayText(to, todayIn())}`;
}

const pullName = (data: Record<string, unknown>): string =>
  typeof data["repo"] === "string" && typeof data["number"] === "number" ? `${data["repo"]}#${data["number"]}` : "a pull request";

function mergedWords(pulls: unknown): string {
  const numbers = Array.isArray(pulls) ? pulls.filter((one) => typeof one === "number").map((one) => `#${one}`) : [];
  return numbers.length === 0 ? "Merging" : `Merging ${numbers.join(", ")}`;
}

/** What a list gained and lost, by name. */
function changed(who: string, data: Record<string, unknown>, name: (id: string) => string, add: string, drop: string, otherwise: string): string {
  const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one) => typeof one === "string") : []);
  const from = list(data["from"]);
  const to = list(data["to"]);
  const added = to.filter((one) => !from.includes(one)).map(name);
  const dropped = from.filter((one) => !to.includes(one)).map(name);
  const words = [added.length > 0 ? `${add} ${added.join(", ")}` : "", dropped.length > 0 ? `${drop} ${dropped.join(", ")}` : ""].filter((one) => one !== "");
  return `${who} ${words.length === 0 ? otherwise : words.join(" and ")}`;
}

export interface Thread {
  root: Comment;
  replies: Comment[];
}

/** Every comment under its top-level one, oldest first; one whose parent is not held stands alone. */
export function threads(comments: readonly Comment[]): Thread[] {
  const byId = new Map(comments.map((one) => [one.id, one]));
  const top = (comment: Comment): Comment => {
    let at = comment;
    for (let depth = 0; depth < comments.length && at.parentId !== null; depth += 1) {
      const up = byId.get(at.parentId);
      if (up === undefined) break;
      at = up;
    }
    return at;
  };
  const found = new Map<string, Thread>();
  for (const comment of [...comments].sort((a, b) => a.createdAt - b.createdAt)) {
    const root = top(comment);
    const thread = found.get(root.id) ?? { root, replies: [] };
    if (comment.id !== root.id) thread.replies.push(comment);
    found.set(root.id, thread);
  }
  return [...found.values()];
}

export type Item =
  | { at: number; kind: "event"; key: string; event: HistoryEvent }
  | { at: number; kind: "thread"; key: string; thread: Thread }
  | { at: number; kind: "run"; key: string; run: Run };

/** The task's page in time order: history, threads where they began, runs where they were queued. */
export function feedItems(entries: readonly TimelineEntry[], runs: readonly Run[]): Item[] {
  const comments = entries.flatMap((one) => (one.type === "comment" ? [one.comment] : []));
  return [
    ...entries.flatMap((one): Item[] => (one.type === "event" ? [{ at: one.at, kind: "event", key: one.id, event: one }] : [])),
    ...threads(comments).map((thread): Item => ({ at: thread.root.createdAt, kind: "thread", key: thread.root.id, thread })),
    ...runs.map((run): Item => ({ at: run.queuedAt, kind: "run", key: run.id, run })),
  ].sort((a, b) => a.at - b.at);
}

/** The filter is drawn only when both of what it tells apart are there: comments, and events or runs. */
export const showsActivityFilter = (items: readonly Pick<Item, "kind">[]): boolean => items.some((one) => one.kind === "thread") && items.some((one) => one.kind !== "thread");

export function upsertComment(entries: readonly TimelineEntry[], comment: Comment): TimelineEntry[] {
  const known = entries.some((one) => one.type === "comment" && one.comment.id === comment.id);
  if (!known) return [...entries, { type: "comment", comment }];
  // An older revision arriving late changes nothing.
  return entries.map((one) => (one.type === "comment" && one.comment.id === comment.id && one.comment.revision <= comment.revision ? { type: "comment", comment } : one));
}

/** A finished run's words posted as its agent's comment, which the run then does not repeat. */
export function answeredByComment(run: Run, entries: readonly TimelineEntry[]): boolean {
  const finished = run.finishedAt;
  return (
    finished !== null &&
    entries.some(
      (one) => one.type === "comment" && one.comment.runId === run.id && one.comment.author.type === "agent" && !one.comment.deleted && one.comment.createdAt >= finished,
    )
  );
}
