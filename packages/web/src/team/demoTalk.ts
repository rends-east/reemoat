import { startBar } from "./agents/model";
import type { DemoFiles } from "./demoFiles";
import { demoAnswer, demoDismiss, reopened } from "./questions/demo";
import type { TeamClient } from "./api";
import { ApiError } from "../http";
import { COMMENTS, HISTORY, ME, awaitedOn } from "./demoData";
import { finished, statusOf, type Status } from "./statuses";
import { decomposed } from "./talk";
import type { Agent, Comment, HistoryEvent, Outcome, Run, Start, Task, TimelineEntry } from "./types";

type TalkCalls = Pick<TeamClient, "timeline" | "changeAwaited" | "comment" | "previewComment" | "editComment" | "deleteComment" | "resolveComment" | "pinComment" | "retryRun" | "previewStarts" | "react" | "answerComment" | "dismissComment" | "subtaskOfComment">;

const FIELDS = [
  ["title", "title"], ["status", "status"], ["priority", "priority"], ["agentId", "agent"], ["squadId", "squad"],
  ["projectId", "project"], ["parentId", "parent"], ["stage", "stage"], ["duplicateOf", "duplicate"],
] as const;

export function demoHistory(
  tasks: readonly Task[],
  added: (taskId: string, entry: HistoryEvent) => void,
  properties: (before: Task["properties"], after: Task["properties"]) => object[] = () => [],
): { changed(task: Task): void; record(taskId: string, kind: string, data?: unknown): void } {
  const held = new Map(tasks.map((one) => [one.id, structuredClone(one)]));
  let serial = 0;
  const record = (taskId: string, kind: string, data: unknown = {}): void => {
    const entry: HistoryEvent = { type: "event", id: `h_made${(serial += 1)}`, at: Date.now(), kind, actor: { type: "person", id: ME }, data };
    HISTORY.push({ ...entry, taskId });
    added(taskId, entry);
  };
  return {
    record,
    changed: (task) => {
      const before = held.get(task.id);
      held.set(task.id, structuredClone(task));
      if (before === undefined) return record(task.id, "created");
      for (const [field, kind] of FIELDS) if ((before[field] ?? null) !== (task[field] ?? null)) record(task.id, kind, { from: before[field] ?? null, to: task[field] ?? null });
      if ((before.personId ?? null) !== (task.personId ?? null)) record(task.id, "person", { from: before.personId ?? null, to: task.personId ?? null });
      if (before.description !== task.description) record(task.id, "description");
      for (const [field, kind] of [["blockedBy", "blockers"], ["labelIds", "labels"]] as const) {
        if ([...before[field]].sort().join() !== [...task[field]].sort().join()) record(task.id, kind, { from: before[field], to: [...task[field]] });
      }
      for (const change of properties(before.properties, task.properties)) record(task.id, "property", change);
      if (before.startOn !== task.startOn || before.dueOn !== task.dueOn) record(task.id, "dates", { from: { startOn: before.startOn, dueOn: before.dueOn }, to: { startOn: task.startOn, dueOn: task.dueOn } });
    },
  };
}

interface World {
  closed(commentId: string, how: "answered" | "dismissed" | "reopened"): void;
  leader(squadId: string): string;
  statuses(): readonly Status[];
  agents: Agent[];
  runs: Run[];
  files: DemoFiles;
  find(taskId: string): Task;
  queue(task: Task, agentId: string): void;
  me: string;
  make(input: { title: string; parentId: string; allowDuplicate?: boolean }): Promise<Task>;
  marked(task: Task): void;
  publish(comment: Comment): void;
  runChanged(run: Run): void;
  record(taskId: string, kind: string, data?: unknown): void;
}

export function demoTalk({ statuses, leader, agents, runs, files, find, queue, publish, runChanged, me, make, marked, record, closed }: World): TalkCalls {
  const comments: Comment[] = COMMENTS.map((one) => ({ ...one }));
  files.seed(comments);
  const shown = (comment: Comment): Comment => ({ ...comment, files: files.of(comment.id) });
  let serial = 0;
  const missing = (): ApiError => new ApiError(404, "not_found", "not found");
  const held = (id: string): Comment => {
    const found = comments.find((one) => one.id === id && !one.deleted);
    if (found === undefined) throw missing();
    return found;
  };
  const named = (text: string): string[] => decomposed(text).picked.flatMap((one) => (one.type === "agent" ? [one.id] : one.type === "squad" ? [leader(one.id)] : []));
  const chosen = (taskId: string, text: string): { id: string; reason: string }[] => {
    if (text.trimStart().toLowerCase().startsWith("/note")) return [];
    const mentioned = named(text);
    if (mentioned.length > 0) return mentioned.map((id) => ({ id, reason: "mention_agent" }));
    const assignee = find(taskId).agentId;
    return decomposed(text).picked.length === 0 && assignee !== null ? [{ id: assignee, reason: "issue_assignee" }] : [];
  };
  const refusalOf = (agent: (typeof agents)[number]): string | null =>
    startBar(agent) === null ? null : agent.whyNot === "machine_removed" ? "machine_removed" : agent.whyNot === "machine_closed" ? "machine_access_denied" : agent.whyNot === "archived" ? "agent_archived" : "invocation_not_allowed";
  const start = (taskId: string, text: string, suppressed: string[]): Outcome[] => {
    const outcomes: Outcome[] = [];
    for (const one of chosen(taskId, text)) {
      const agent = agents.find((each) => each.id === one.id);
      if (suppressed.includes(one.id) || agent === undefined) continue;
      const why = refusalOf(agent);
      if (why !== null) {
        outcomes.push({ type: "agent", id: one.id, status: "blocked", reason: why, runId: null });
        continue;
      }
      const waiting = runs.some((run) => run.taskId === taskId && run.agentId === one.id && run.status === "queued");
      if (!waiting) queue(find(taskId), one.id);
      if (named(text).includes(one.id)) outcomes.push({ type: "agent", id: one.id, status: waiting ? "coalesced" : "queued", reason: null, runId: null });
    }
    return outcomes;
  };
  const sent = new Map<string, Comment>();
  const inThread = (taskId: string, root: string): Comment[] => comments.filter((one) => one.taskId === taskId && (one.id === root || one.parentId === root));
  const rootOf = (id: string): string => comments.find((one) => one.id === id)?.parentId ?? id;
  const heldIn = (taskId: string, at: string | null): string[] => (at === null ? [] : inThread(taskId, rootOf(at)).flatMap((one) => one.waiting?.agentIds ?? []));
  const awaitedChanged = (taskId: string): void => {
    const task = find(taskId);
    Object.assign(task, awaitedOn(comments.filter((one) => one.taskId === taskId && !one.deleted)));
    marked(task);
  };
  const settle = (comment: Comment): void => {
    const waiting = comment.waiting;
    if (waiting == null) return;
    if (waiting.for.every((one) => one.answeredAt !== null)) {
      for (const agentId of waiting.agentIds) if (!runs.some((run) => run.taskId === comment.taskId && run.agentId === agentId && run.status === "queued")) queue(find(comment.taskId), agentId);
      comment.waiting = null;
      closed(comment.id, "answered");
    }
    publish(shown(comment));
    awaitedChanged(comment.taskId);
  };

  return {
    react: async (_w, target, emoji, given) => {
      const about = "taskId" in target ? find(target.taskId) : held(target.commentId);
      const all = (about.reactions ?? []).map((one) => ({ ...one, by: one.by.filter((by) => !(one.emoji === emoji && by.type === "person" && by.id === me)) }));
      if (given) {
        const one = all.find((each) => each.emoji === emoji);
        if (one === undefined) all.push({ emoji, by: [{ type: "person", id: me }] });
        else one.by.push({ type: "person", id: me });
      }
      about.reactions = all.filter((one) => one.by.length > 0);
      if ("taskId" in target) marked(about as Task);
      else publish(shown(about as Comment));
      return about.reactions;
    },
    answerComment: async (_w, id, body) => {
      const comment = held(id);
      const { question, reply } = demoAnswer(comment.question, body, me);
      const name = agents.find((one) => one.id === question.agentId)?.name ?? "agent";
      const text = `[@${name}](mention://agent/${question.agentId}) ${reply}`;
      const posted: Comment = {
        id: `c_new${(serial += 1)}`, taskId: comment.taskId, parentId: id, author: { type: "person", id: ME }, kind: "comment", text,
        mentions: [{ type: "agent", id: question.agentId }], runId: null, revision: 1, createdAt: Date.now(), editedAt: null, resolved: null, deleted: false, system: null,
      };
      comments.push(posted);
      comment.question = { ...question, answer: { ...question.answer!, commentId: posted.id } };
      publish(shown(posted));
      publish(shown(comment));
      start(comment.taskId, text, []);
      closed(id, "answered");
    },
    dismissComment: async (_w, id) => {
      const comment = held(id);
      comment.question = demoDismiss(comment.question, me);
      publish(shown(comment));
      closed(id, "dismissed");
    },
    subtaskOfComment: async (_w, id, input) => {
      const comment = held(id);
      const words = decomposed(comment.text).text.split("\n")[0]!.slice(0, 120);
      const made = await make({ title: input.title ?? words, parentId: comment.taskId, ...(input.allowDuplicate === true && { allowDuplicate: true }) });
      find(made.id).fromCommentId = id;
      comment.subtaskIds = [...(comment.subtaskIds ?? []), made.id];
      publish(shown(comment));
      marked(find(made.id));
      return { ...find(made.id) };
    },
    timeline: async (_w, taskId) => {
      const entries: TimelineEntry[] = [
        ...HISTORY.filter((one) => one.taskId === taskId),
        ...comments.filter((one) => one.taskId === taskId).map((comment): TimelineEntry => ({ type: "comment", comment: shown(comment) })),
      ];
      if (!entries.some((one) => one.type === "event" && one.kind === "created")) entries.push({ type: "event", id: `h_${taskId}`, at: find(taskId).createdAt, kind: "created", actor: { type: "person", id: ME }, data: {} });
      return { entries, truncated: { comments: false, events: false } };
    },
    comment: async (_w, taskId, input, key) => {
      const before = sent.get(key);
      if (before !== undefined) return { comment: shown(before), outcomes: [] };
      const comment: Comment = {
        id: `c_new${(serial += 1)}`, taskId, parentId: input.parentId ?? null, author: { type: "person", id: ME }, kind: "comment", text: input.text,
        mentions: decomposed(input.text).picked.map(({ type, id }) => ({ type, id })), runId: null, revision: 1, createdAt: Date.now(), editedAt: null, resolved: null, deleted: false, system: null,
      };
      files.setComment(taskId, comment.id, input.fileIds ?? []);
      comments.push(comment);
      sent.set(key, comment);
      publish(shown(comment));
      const root = rootOf(comment.parentId ?? comment.id);
      const holding = comment.parentId === null ? [] : heldIn(taskId, root);
      const struck = [...(input.suppressAgentIds ?? []), ...holding];
      const agentIds = (input.waitFor?.length ?? 0) === 0 ? [] : chosen(taskId, input.text).map((one) => one.id).filter((id) => !struck.includes(id) && agents.some((agent) => agent.id === id && refusalOf(agent) === null));
      if (agentIds.length > 0) comment.waiting = { for: input.waitFor!.map((personId) => ({ personId, answeredAt: null })), agentIds };
      const outcomes = start(taskId, input.text, [...struck, ...agentIds]);
      for (const one of inThread(taskId, root)) {
        if (one === comment || one.waiting?.for.some((each) => each.personId === ME && each.answeredAt === null) !== true) continue;
        one.waiting = { ...one.waiting, for: one.waiting.for.map((each) => (each.personId === ME ? { ...each, answeredAt: Date.now() } : each)) };
        closed(one.id, "answered");
        settle(one);
      }
      if (agentIds.length > 0) {
        publish(shown(comment));
        awaitedChanged(taskId);
      }
      for (const agentId of input.now ?? []) {
        const mine = runs.filter((run) => run.taskId === taskId && run.agentId === agentId);
        const waiting = mine.find((run) => run.status === "queued");
        if (waiting === undefined || !mine.some((run) => run.status === "running")) continue;
        waiting.status = "cancelled";
        waiting.finishedAt = Date.now();
        runChanged(waiting);
      }
      return { comment: shown(comment), outcomes };
    },
    previewComment: async (_w, taskId, input) => {
      const holding = heldIn(taskId, input.parentId ?? null);
      const found = chosen(taskId, input.text).filter((one) => !holding.includes(one.id)).flatMap((one) => {
        const agent = agents.find((each) => each.id === one.id);
        return agent === undefined ? [] : [{ one, why: refusalOf(agent) }];
      });
      return {
        agents: found.filter((each) => each.why === null).map((each) => each.one),
        outcomes: found.map((each) => ({ type: "agent", id: each.one.id, status: each.why === null ? "queued" : "blocked", reason: each.why, runId: null })),
      };
    },
    editComment: async (_w, id, input) => {
      const comment = held(id);
      if (comment.revision !== input.expectedRevision) throw new ApiError(409, "revision_conflict", "changed meanwhile");
      if (input.fileIds !== undefined) files.setComment(comment.taskId, comment.id, input.fileIds);
      Object.assign(comment, { text: input.text, revision: comment.revision + 1, editedAt: Date.now() });
      publish(shown(comment));
      return { comment: shown(comment), outcomes: start(comment.taskId, input.text, input.suppressAgentIds ?? []) };
    },
    deleteComment: async (_w, id) => {
      const comment = held(id);
      files.setComment(comment.taskId, comment.id, []);
      for (const one of comments) {
        if (one.question?.answer?.commentId !== id) continue;
        one.question = reopened(one.question);
        publish(shown(one));
        closed(one.id, "reopened");
      }
      if (comments.some((one) => one.parentId === id)) Object.assign(comment, { deleted: true, text: "", resolved: null, waiting: null, revision: comment.revision + 1 });
      else comments.splice(comments.indexOf(comment), 1);
      if (comment.waiting !== undefined) closed(id, "answered");
      awaitedChanged(comment.taskId);
    },
    changeAwaited: async (_w, id, people) => {
      const comment = held(id);
      if (comment.waiting == null) throw new ApiError(409, "not_waiting", "nothing waits here");
      const answered = comment.waiting.for.filter((one) => one.answeredAt !== null);
      const pending = people.filter((each) => !answered.some((one) => one.personId === each)).map((personId) => ({ personId, answeredAt: null }));
      comment.waiting = { ...comment.waiting, for: [...answered, ...pending] };
      if (!pending.some((one) => one.personId === ME)) closed(id, "answered");
      settle(comment);
      return shown(comment);
    },
    resolveComment: async (_w, id, resolved) => {
      const comment = held(id);
      Object.assign(comment, { resolved: resolved ? { at: Date.now(), by: { type: "person", id: ME } } : null, revision: comment.revision + 1 });
      return shown(comment);
    },
    pinComment: async (_w, id, pinned) => {
      const comment = held(id);
      if (pinned !== (comment.pinned != null)) comment.pinned = pinned ? { at: Date.now(), by: { type: "person", id: ME } } : null;
      publish(shown(comment));
      return shown(comment);
    },
    retryRun: async (_w, runId) => {
      const source = runs.find((one) => one.id === runId);
      if (source === undefined) throw missing();
      queue(find(source.taskId), source.agentId);
      const made = runs[runs.length - 1]!;
      made.retryOf = runId;
      record(source.taskId, "retried", { runId });
      runChanged(made);
      return { ...made };
    },
    previewStarts: async (_w, tasks) =>
      tasks.flatMap((change, index): Start[] => {
        const task = change.taskId === undefined ? null : find(change.taskId);
        const agentId = change.squadId !== undefined ? leader(change.squadId) : change.agentId === undefined ? (task?.agentId ?? null) : change.agentId;
        const status = change.status ?? task?.status ?? "todo";
        const held = statusOf(statuses(), status);
        if (agentId === null || held.parking || finished(held.category)) return [];
        if (agentId !== task?.agentId || (change.squadId !== undefined && change.squadId !== task.squadId)) return [{ index, agentId, reason: "assign" }];
        return task.status === "backlog" ? [{ index, agentId, reason: "status" }] : [];
      }),
  };
}
