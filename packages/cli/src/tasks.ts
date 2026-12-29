import { randomUUID } from "node:crypto";

import { ReemoatError } from "./errors.js";
import type { Transport } from "./transport.js";
import { isFinished, type Comment, type PropertyValue, type Task } from "./types.js";

export interface NewTask {
  title: string;
  description?: string;
  status?: string;
  priority?: string;
  projectId?: string | null;
  agentId?: string | null;
  personId?: string | null;
  squadId?: string | null;
  labelIds?: string[];
  /** By a property's id or name; null clears, and one not named stays. */
  properties?: Record<string, PropertyValue | null>;
  parentId?: string | null;
  dueOn?: string | null;
  /** False makes it without starting its agent. */
  start?: boolean;
}

export type TaskChange = Omit<Partial<NewTask>, "start">;

export interface Filter {
  status?: readonly string[];
  priority?: string;
  projectId?: string;
  agentId?: string;
  personId?: string;
  squadId?: string;
  labelIds?: readonly string[];
  /** By a property's id; null asks for tasks without a value. */
  properties?: Record<string, PropertyValue | null>;
}

export interface WaitOptions {
  /** Statuses by key, and `finished` for the newest run having ended. */
  until: readonly string[];
  timeoutMs?: number;
  intervalMs?: number;
}

export const newTaskKey = (): string => randomUUID();

const FINISHED = new Set(["finished", "run finished", "run-finished", "run_finished"]);

export const matches = (task: Task, filter: Filter): boolean =>
  (filter.status === undefined || filter.status.includes(task.status)) &&
  (filter.priority === undefined || task.priority === filter.priority) &&
  (filter.projectId === undefined || task.projectId === filter.projectId) &&
  (filter.agentId === undefined || task.agentId === filter.agentId) &&
  (filter.personId === undefined || task.personId === filter.personId) &&
  (filter.squadId === undefined || task.squadId === filter.squadId) &&
  (filter.labelIds === undefined || filter.labelIds.every((id) => task.labelIds.includes(id))) &&
  (filter.properties === undefined || Object.entries(filter.properties).every(([id, value]) => (task.properties?.[id] ?? null) === value));

export class Tasks {
  private constructor(
    private readonly http: Transport,
    private readonly root: string,
    private readonly prefix: string,
  ) {}

  static of(http: Transport, root: string, prefix: string): Tasks {
    return new Tasks(http, root, prefix);
  }

  /** A task's id, from its id, its key (`ID-12`) or its number. */
  async id(ref: string): Promise<string> {
    const numbered = /^(?:([A-Za-z0-9]{1,10})-)?(\d{1,9})$/.exec(ref);
    if (numbered === null) {
      if (!/^\w{1,100}$/.test(ref)) throw ReemoatError.client("not_found", `no task ${JSON.stringify(ref)}`);
      return ref;
    }
    const [, prefix, number] = numbered;
    const wanted = prefix === undefined || prefix.toUpperCase() === this.prefix ? Number(number) : null;
    const found = (await this.all()).find((task) => task.number === wanted);
    if (found === undefined) throw ReemoatError.client("not_found", `no task ${ref} in this workspace`);
    return found.id;
  }

  private async all(): Promise<Task[]> {
    return (await this.http.json<{ tasks: Task[] }>({ method: "GET", path: `${this.root}/tasks` })).tasks;
  }

  /** The server lists all a reader sees; the filter is applied here. */
  async list(filter: Filter = {}): Promise<Task[]> {
    return (await this.all()).filter((task) => matches(task, filter));
  }

  /** The server's own search, over titles, descriptions and comments. */
  async search(q: string, options: { projectId?: string; closed?: boolean } = {}): Promise<Task[]> {
    const query = new URLSearchParams({ q, limit: "50", ...(options.closed ? { closed: "1" } : {}), ...(options.projectId ? { projectId: options.projectId } : {}) });
    return (await this.http.json<{ tasks: { task: Task }[] }>({ method: "GET", path: `${this.root}/search?${query.toString()}` })).tasks.map((hit) => hit.task);
  }

  /** The same `key` again answers the task it made, with `replayed`, and makes nothing. */
  async create(task: NewTask, options: { key?: string } = {}): Promise<Task & { replayed?: boolean }> {
    const headers = options.key === undefined ? undefined : { "idempotency-key": options.key };
    return this.http.json({ method: "POST", path: `${this.root}/tasks`, body: task, ...(headers === undefined ? {} : { headers }) });
  }

  async get(ref: string): Promise<Task & { runs: NonNullable<Task["run"]>[] }> {
    return this.http.json({ method: "GET", path: `${this.root}/tasks/${await this.id(ref)}` });
  }

  async update(ref: string, change: TaskChange & { start?: boolean }): Promise<Task> {
    return this.http.json({ method: "PATCH", path: `${this.root}/tasks/${await this.id(ref)}`, body: change });
  }

  move(ref: string, status: string): Promise<Task> {
    return this.update(ref, { status });
  }

  async delete(ref: string): Promise<string> {
    const id = await this.id(ref);
    await this.http.json({ method: "DELETE", path: `${this.root}/tasks/${id}` });
    return id;
  }

  async history(ref: string): Promise<{ entries: Record<string, unknown>[] }> {
    return this.http.json({ method: "GET", path: `${this.root}/tasks/${await this.id(ref)}/timeline` });
  }

  async comment(ref: string, text: string, options: { replyTo?: string; key?: string } = {}): Promise<{ comment: Comment }> {
    return this.http.json({
      method: "POST",
      path: `${this.root}/tasks/${await this.id(ref)}/comments`,
      body: { text, ...(options.replyTo === undefined ? {} : { parentId: options.replyTo }) },
      ...(options.key === undefined ? {} : { headers: { "idempotency-key": options.key } }),
    });
  }

  /** Asks until the task's status is one of `until`, or its newest run has ended where `finished` is among them. */
  async wait(ref: string, options: WaitOptions): Promise<Task> {
    const deadline = Date.now() + (options.timeoutMs ?? 60 * 60_000);
    const interval = Math.max(500, options.intervalMs ?? 3_000);
    const id = await this.id(ref);
    const run = options.until.some((one) => FINISHED.has(one));
    for (;;) {
      const task = await this.get(id);
      if (options.until.includes(task.status) || (run && task.run !== null && isFinished(task.run))) return task;
      const left = deadline - Date.now();
      if (left <= 0) {
        const newest = task.run === null ? "no run" : `its run ${task.run.status}`;
        throw ReemoatError.client("wait_timeout", `the task is still ${task.status}, with ${newest}`, { task });
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(interval, left)));
    }
  }
}
