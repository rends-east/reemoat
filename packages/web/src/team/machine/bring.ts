/** Tasks of a machine's own board made into the workspace's; no React, so the checks can run it. */
import { columnById, parseBoard, type Board } from "@reemoat/board";
import type { TaskCommentView, TaskSnapshot } from "../../wire.js";
import type { TeamClient } from "../api.js";

/** The server's bounds of a task's title, of a long text and of a file. */
const TITLE_MAX = 500;
const TEXT_MAX = 65_536;
const FILE_MAX = 100 * 1024 * 1024;
const LABEL_MAX = 60;
export const HEADING = "From the machine's board";

export type Target = "backlog" | "todo" | "in_progress" | "in_review" | "done";

/** A status by what the column means; a daemon with no configurable board is read by the task's own status. */
export function targetOf(task: Pick<TaskSnapshot, "status" | "column">, board: Board | null): Target {
  const column = board === null || task.column === undefined ? null : columnById(board, task.column);
  if (column !== null && column.kind !== "view") {
    if (column.kind === "wait" && column.final) return "done";
    if (column.id === board!.intake) return "backlog";
    if (column.kind === "work") return "in_progress";
    return column.holder === "you" ? "in_review" : "todo";
  }
  const byStatus: Record<string, Target> = { ready: "backlog", running: "in_progress", needs_you: "in_review", review: "in_review", done: "done" };
  return byStatus[task.status] ?? "in_review";
}

export const boardOf = (text: string): Board | null => {
  const read = parseBoard(text);
  return read.ok ? read.board : null;
};

export interface Mapped {
  column: string;
  status: Target;
  count: number;
}

export function mapping(tasks: readonly TaskSnapshot[], board: Board | null): Mapped[] {
  const out = new Map<string, Mapped>();
  for (const task of tasks) {
    const status = targetOf(task, board);
    const found = board === null || task.column === undefined ? null : columnById(board, task.column);
    const column = found?.title ?? task.column ?? task.status.replace("_", " ");
    const key = `${column}\n${status}`;
    const held = out.get(key);
    if (held === undefined) out.set(key, { column, status, count: 1 });
    else held.count += 1;
  }
  return [...out.values()];
}

export const importKey = (machineId: string, taskId: string): string => `board:${machineId}:${taskId}`;

/** The last line of a brought task's description, by which a second press knows it. */
export const markerLine = (machineId: string, taskId: string): string => `Brought from a machine's board: ${importKey(machineId, taskId)}`;

export const broughtAs = <T extends { description: string }>(tasks: readonly T[], machineId: string, taskId: string): T | undefined =>
  tasks.find((one) => one.description.split("\n").includes(markerLine(machineId, taskId)));

export function descriptionOf(brief: string, machineId: string, taskId: string): string {
  const tail = `\n\n${markerLine(machineId, taskId)}`;
  return `${brief.slice(0, TEXT_MAX - tail.length)}${tail}`;
}

const when = (ms: number): string => new Date(ms).toLocaleString("en", { month: "long", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

/** The last summary and what was said, as one comment; null where there is neither. */
export function commentOf(task: Pick<TaskSnapshot, "summary" | "summaryAt">, comments: readonly Pick<TaskCommentView, "at" | "author" | "text">[]): string | null {
  const parts: string[] = [];
  if (task.summary !== null && task.summary.trim() !== "") parts.push(`Last summary${task.summaryAt === null ? "" : `, ${when(task.summaryAt)}`}:\n${task.summary}`);
  for (const one of comments) if (one.text.trim() !== "") parts.push(`${one.author === "you" ? "You" : "An agent"}, ${when(one.at)}:\n${one.text}`);
  if (parts.length === 0) return null;
  const whole = [HEADING, ...parts].join("\n\n");
  return whole.length <= TEXT_MAX ? whole : `${whole.slice(0, TEXT_MAX - 8)}\n\n(cut)`;
}

export interface MachineSide {
  comments(taskId: string): Promise<readonly TaskCommentView[]>;
  file(taskId: string, fileId: string): Promise<Blob>;
}

export interface Tally {
  came: number;
  there: number;
  failed: { title: string; why: string }[];
}

type Server = Pick<TeamClient, "tasks" | "createTask" | "patchTask" | "labels" | "createLabel" | "uploadFile" | "timeline" | "comment">;

/** Nothing on the machine is changed, nobody is assigned and no run starts. */
export async function bring(options: {
  server: Server;
  machine: MachineSide;
  machineId: string;
  workspace: string;
  projectId: string | null;
  tasks: readonly TaskSnapshot[];
  board: Board | null;
  words: (cause: unknown) => string;
  progress: (done: number) => void;
}): Promise<Tally> {
  const { server, machine, machineId, workspace: w, projectId, tasks, board, words } = options;
  const tally: Tally = { came: 0, there: 0, failed: [] };
  const held = (await server.tasks(w)).tasks;
  const labels = new Map((await server.labels(w)).map((one) => [one.name.toLowerCase(), one.id]));

  const labelIds = async (names: readonly string[], title: string): Promise<string[]> => {
    const out: string[] = [];
    for (const raw of names) {
      const name = raw.trim().slice(0, LABEL_MAX);
      if (name === "") continue;
      try {
        let id = labels.get(name.toLowerCase());
        if (id === undefined) labels.set(name.toLowerCase(), (id = (await server.createLabel(w, name, "gray")).id));
        out.push(id);
      } catch (cause) {
        tally.failed.push({ title, why: `The label ${name} did not come: ${words(cause)}` });
      }
    }
    return out;
  };

  const say = async (task: TaskSnapshot, madeId: string, had: boolean): Promise<void> => {
    const text = commentOf(task, await machine.comments(task.id));
    if (text === null) return;
    if (had) {
      const { entries } = await server.timeline(w, madeId);
      if (entries.some((one) => one.type === "comment" && one.comment.text.startsWith(HEADING))) return;
    }
    await server.comment(w, madeId, { text }, `${importKey(machineId, task.id)}:comment`);
  };

  for (const [at, task] of tasks.entries()) {
    const title = (task.title.trim() || "Untitled").slice(0, TITLE_MAX);
    try {
      const there = broughtAs(held, machineId, task.id);
      if (there !== undefined) {
        tally.there += 1;
        await say(task, there.id, true);
      } else {
        const fileIds: string[] = [];
        for (const file of task.files ?? []) {
          try {
            if (file.bytes > FILE_MAX) throw new Error("it is over 100 MB");
            const blob = await machine.file(task.id, file.id);
            fileIds.push((await server.uploadFile(w, blob, file.name, () => {}, new AbortController().signal)).id);
          } catch (cause) {
            tally.failed.push({ title, why: `The file ${file.name} did not come: ${words(cause)}` });
          }
        }
        const made = await server.createTask(
          w,
          {
            title,
            description: descriptionOf(task.brief, machineId, task.id),
            status: targetOf(task, board),
            labelIds: await labelIds(task.labels ?? [], title),
            fileIds,
            start: false,
            ...(projectId !== null && { projectId }),
          },
          importKey(machineId, task.id),
        );
        tally.came += 1;
        // A project's process may hand it to somebody, which is not what was asked for.
        if (made.agentId !== null) await server.patchTask(w, made.id, { agentId: null, start: false });
        await say(task, made.id, false);
      }
    } catch (cause) {
      tally.failed.push({ title, why: words(cause) });
    }
    options.progress(at + 1);
  }
  return tally;
}
