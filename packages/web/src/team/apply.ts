import { toldAgent } from "./agents/model";
import { upsertComment } from "./talk";
import { filledTask, sortedLabels } from "./ties";
import type { Agent, FeedEvent, Label, Member, Project, ProjectFolder, Run, Task, TeamProperty, TimelineEntry, Workspace } from "./types";

export interface Held {
  workspace: Workspace | null;
  workspaces: Workspace[];
  tasks: Task[];
  agents: Agent[];
  members: Member[];
  projects: Project[];
  folders?: ProjectFolder[];
  labels: Label[];
  properties?: TeamProperty[];
  /** Deleted while the page was open, so that the page of one can say so. */
  deleted: ReadonlySet<string>;
  runs: Map<string, Run[]>;
  /** The history and comments of the tasks somebody has opened, by task. */
  talk: Map<string, TimelineEntry[]>;
  /** Bumped when who is where changed, for the pages that read their own lists. */
  peopleTick: number;
}

export interface Applied {
  patch: Partial<Held>;
  /** The tasks are to be read again. */
  reread?: true;
}

export function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  return list.some((one) => one.id === item.id) ? list.map((one) => (one.id === item.id ? item : one)) : [...list, item];
}

/** Changes one opened task's page; a task nobody opened reads everything when somebody does. */
function said(held: Held, taskId: string, change: (entries: TimelineEntry[]) => TimelineEntry[]): Applied {
  const entries = held.talk.get(taskId);
  return entries === undefined ? { patch: {} } : { patch: { talk: new Map(held.talk).set(taskId, change(entries)) } };
}

function without(held: Held, gone: (task: Task) => boolean): Partial<Held> {
  const runs = new Map(held.runs);
  for (const task of held.tasks) if (gone(task)) runs.delete(task.id);
  return { tasks: held.tasks.filter((task) => !gone(task)), runs };
}

/** Many deleted at once, taken off in one draw. */
export function deletedTasks(held: Held, ids: readonly string[]): Partial<Held> {
  const gone = new Set(ids);
  return { ...without(held, (task) => gone.has(task.id)), deleted: new Set([...held.deleted, ...ids]) };
}

/** What one feed event does to what the page holds. */
export function applyEvent(held: Held, event: FeedEvent): Applied {
  switch (event.kind) {
    case "hidden":
    case "git.changed":
    case "limits.changed":
    case "plan.changed":
    case "skill.changed":
    case "skill.deleted":
    case "extensions.changed":
    case "server.changed":
    case "server.deleted":
    case "pulls.changed":
    case "process.changed":
    case "process.deleted":
      return { patch: {} };
    case "comment.created":
    case "comment.changed":
      return said(held, event.data.taskId, (entries) => upsertComment(entries, event.data));
    case "comment.deleted":
      return said(held, event.data.taskId, (entries) => entries.filter((one) => one.type !== "comment" || one.comment.id !== event.data.id));
    case "history.added": {
      const added = event.data.entry;
      if (added.type === "comment") return said(held, event.data.taskId, (entries) => upsertComment(entries, added.comment));
      return said(held, event.data.taskId, (entries) => (entries.some((one) => one.type === "event" && one.id === added.id) ? entries : [...entries, added]));
    }
    case "workspace.changed": {
      const before = held.workspace;
      if (before === null || before.id !== event.data.id) return { patch: {} };
      // Cleared quiet hours are told by their absence from a whole row.
      const cleared = event.data.chainLimit !== undefined && event.data.quiet === undefined;
      const workspace = { ...before, ...event.data, ...(cleared && { quiet: null }), ...(event.data.chainLimit !== undefined && event.data.avatar === undefined && { avatar: null }), role: before.role, pinned: before.pinned };
      const patch = { workspace, workspaces: upsert(held.workspaces, workspace) };
      // Every task's key carries the prefix.
      return workspace.prefix === before.prefix ? { patch } : { patch, reread: true };
    }
    case "member.added":
    case "member.changed": {
      const known = held.members.some((one) => one.userId === event.data.userId);
      const members = known ? held.members.map((one) => (one.userId === event.data.userId ? event.data : one)) : [...held.members, event.data];
      return { patch: { members, peopleTick: held.peopleTick + 1 } };
    }
    case "member.removed":
      return { patch: { members: held.members.filter((one) => one.userId !== event.data.userId), peopleTick: held.peopleTick + 1 } };
    case "project.created":
    case "project.changed":
    case "project.people": {
      const { people: _people, ...told } = event.data;
      const before = held.projects.find((one) => one.id === told.id);
      // An event says nothing of who follows it.
      const project = { ...(before?.following !== undefined && { following: before.following }), ...told };
      // A project says its numbers changed often; the lists of who is where are read again only for what can move them.
      const moved = event.kind !== "project.changed" || before === undefined || (["name", "access", "mine", "manager", "leadId"] as const).some((key) => before[key] !== project[key]);
      const patch = { projects: upsert(held.projects, project), ...(moved && { peopleTick: held.peopleTick + 1 }) };
      const appeared = event.kind !== "project.created" && (before === undefined || (project.mine && !before.mine));
      return appeared ? { patch, reread: true } : { patch };
    }
    case "folder.changed":
      return { patch: { folders: upsert(held.folders ?? [], event.data) } };
    case "folder.deleted":
      return { patch: { folders: (held.folders ?? []).filter((one) => one.id !== event.data.id) } };
    case "project.gone":
      return {
        patch: {
          ...without(held, (task) => task.projectId === event.data.id),
          projects: held.projects.filter((one) => one.id !== event.data.id),
          peopleTick: held.peopleTick + 1,
        },
      };
    case "task.gone":
      return { patch: without(held, (task) => task.id === event.data.id) };
    case "task.deleted":
      return { patch: { ...without(held, (task) => task.id === event.data.id), deleted: new Set(held.deleted).add(event.data.id) } };
    case "property.created":
    case "property.changed": {
      const known = held.properties?.find((one) => one.id === event.data.id);
      // The feed leaves the counts out, so those last read stay.
      const next = { ...known, ...event.data, options: event.data.options.map((option) => ({ ...known?.options.find((one) => one.id === option.id), ...option })) };
      // A restored one's values are not on the tasks held here.
      const restored = known?.archived === true && !event.data.archived;
      return { patch: { properties: upsert(held.properties ?? [], next) }, ...(restored && { reread: true as const }) };
    }
    case "property.deleted":
      return { patch: { properties: (held.properties ?? []).filter((one) => one.id !== event.data.id) } };
    case "label.created":
    case "label.changed":
      return { patch: { labels: sortedLabels(upsert(held.labels, event.data)) } };
    case "label.deleted": {
      const gone = event.data.id;
      return {
        patch: {
          labels: held.labels.filter((one) => one.id !== gone),
          tasks: held.tasks.map((task) => (task.labelIds.includes(gone) ? { ...task, labelIds: task.labelIds.filter((one) => one !== gone) } : task)),
        },
      };
    }
    case "agent.created":
      return { patch: { agents: upsert(held.agents, toldAgent(held.agents.find((one) => one.id === event.data.id), event.data)) } };
    case "task.created":
    case "task.changed":
      return { patch: { tasks: upsert(held.tasks, filledTask(event.data)) } };
    case "run.changed": {
      const run = event.data;
      // A turn of a chat has no task; the chat box reads it.
      if (!run.taskId) return { patch: {} };
      const known = held.runs.get(run.taskId) ?? [];
      const next = known.some((one) => one.id === run.id) ? upsert(known, run) : [run, ...known];
      const tasks = held.tasks.map((task) => (task.id === run.taskId && (task.run === null || task.run.queuedAt <= run.queuedAt) ? { ...task, run } : task));
      return { patch: { runs: new Map(held.runs).set(run.taskId, next), tasks } };
    }
    default:
      return { patch: {} };
  }
}
