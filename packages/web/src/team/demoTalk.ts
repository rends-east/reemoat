import type { DemoFiles } from "./demoFiles";
import type { TeamClient } from "./api";
import { ApiError } from "../http";
import { COMMENTS, HISTORY, ME } from "./demoData";
import { finished, statusOf, type Status } from "./statuses";
import { decomposed } from "./talk";
import type { Agent, Comment, Outcome, Run, Start, Task, TimelineEntry } from "./types";

type TalkCalls = Pick<TeamClient, "timeline" | "comment" | "previewComment" | "editComment" | "deleteComment" | "resolveComment" | "pinComment" | "retryRun" | "previewStarts">;

interface World {
  leader(squadId: string): string;
  statuses(): readonly Status[];
  agents: Agent[];
  runs: Run[];
  files: DemoFiles;
  find(taskId: string): Task;
  queue(task: Task, agentId: string): void;
  publish(comment: Comment): void;
  runChanged(run: Run): void;
}

/** Comments and what they start, by the simplest of the server's rules: the agents named, or else the task's. */
export function demoTalk({ statuses, leader, agents, runs, files, find, queue, publish, runChanged }: World): TalkCalls {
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
  const start = (taskId: string, text: string, suppressed: string[]): Outcome[] => {
    const outcomes: Outcome[] = [];
    for (const one of chosen(taskId, text)) {
      if (suppressed.includes(one.id) || !agents.some((agent) => agent.id === one.id)) continue;
      const waiting = runs.some((run) => run.taskId === taskId && run.agentId === one.id && run.status === "queued");
      if (!waiting) queue(find(taskId), one.id);
      if (named(text).includes(one.id)) outcomes.push({ type: "agent", id: one.id, status: waiting ? "coalesced" : "queued", reason: null, runId: null });
    }
    return outcomes;
  };
  const sent = new Map<string, Comment>();

  return {
    timeline: async (_w, taskId) => {
      const entries: TimelineEntry[] = [
        ...HISTORY.filter((one) => one.taskId === taskId),
        ...comments.filter((one) => one.taskId === taskId).map((comment): TimelineEntry => ({ type: "comment", comment: shown(comment) })),
      ];
      if (!entries.some((one) => one.type === "event")) entries.push({ type: "event", id: `h_${taskId}`, at: find(taskId).createdAt, kind: "created", actor: { type: "person", id: ME }, data: {} });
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
      return { comment: shown(comment), outcomes: start(taskId, input.text, input.suppressAgentIds ?? []) };
    },
    previewComment: async (_w, taskId, input) => {
      const starting = chosen(taskId, input.text);
      return { agents: starting, outcomes: starting.map((one) => ({ type: "agent", id: one.id, status: "queued", reason: null, runId: null })) };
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
      if (comments.some((one) => one.parentId === id)) Object.assign(comment, { deleted: true, text: "", resolved: null, revision: comment.revision + 1 });
      else comments.splice(comments.indexOf(comment), 1);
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
