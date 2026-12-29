/** Connections, pull requests and project repositories as the open pages hold them. No React. */
import { ApiError } from "../../http";
import type { FeedEvent } from "../types";
import type { GitApi } from "./api";
import type { Connections, Installations, ListedRepo, PullPair, Resource, TaskPulls } from "./types";

export interface GitState {
  /** Moved by a reset, so that a page on screen reads again. */
  epoch: number;
  /** Null until a page asks. */
  connections: Connections | "failed" | null;
  installations: Installations | "failed" | null;
  listed: ListedRepo[] | "failed" | null;
  /** By task; only the ones a page has asked for. */
  pulls: ReadonlyMap<string, TaskPulls | "failed">;
  summary: PullPair[] | null;
  resources: ReadonlyMap<string, Resource[] | "failed">;
}

export interface GitDeps {
  api: GitApi;
  workspace(): string | null;
  signedOut(): void;
}

const EMPTY: GitState = { epoch: 0, connections: null, installations: null, listed: null, pulls: new Map(), summary: null, resources: new Map() };

export class GitBox {
  private state: GitState = EMPTY;
  private generation = 0;
  private readonly listeners = new Set<() => void>();
  private readonly reading = new Map<string, Promise<void>>();
  private readonly again = new Set<string>();

  private constructor(private readonly deps: GitDeps) {}

  static create(deps: GitDeps): GitBox {
    return new GitBox(deps);
  }

  get = (): GitState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<GitState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** A read asked for while one is under way is made after it, and whoever asked waits for that one too. */
  private once(key: string, work: (w: string) => Promise<() => void>, failed: () => void): Promise<void> {
    const under = this.reading.get(key);
    if (under !== undefined) {
      this.again.add(key);
      return under;
    }
    const run = this.run(key, work, failed);
    this.reading.set(key, run);
    return run;
  }

  private async run(key: string, work: (w: string) => Promise<() => void>, failed: () => void): Promise<void> {
    const generation = this.generation;
    // So that `reading` holds this run before it can end.
    await Promise.resolve();
    try {
      do {
        this.again.delete(key);
        const w = this.deps.workspace();
        if (w === null) return;
        try {
          const apply = await work(w);
          if (generation !== this.generation) return;
          apply();
        } catch (cause) {
          if (generation !== this.generation) return;
          if (ApiError.isApiError(cause) && cause.status === 401) return this.deps.signedOut();
          failed();
        }
      } while (this.again.has(key));
    } finally {
      if (generation === this.generation) this.reading.delete(key);
    }
  }

  loadConnections(): Promise<void> {
    return this.once(
      "connections",
      async (w) => {
        const connections = await this.deps.api.connections(w);
        return () => this.set({ connections });
      },
      () => {
        if (this.state.connections === null) this.set({ connections: "failed" });
      },
    );
  }

  loadInstallations(): Promise<void> {
    return this.once(
      "installations",
      async (w) => {
        const installations = await this.deps.api.installations(w);
        return () => this.set({ installations });
      },
      () => {
        if (this.state.installations === null) this.set({ installations: "failed" });
      },
    );
  }

  loadListed(): Promise<void> {
    return this.once(
      "listed",
      async (w) => {
        const listed = await this.deps.api.listed(w);
        return () => this.set({ listed });
      },
      () => {
        if (!Array.isArray(this.state.listed)) this.set({ listed: "failed" });
      },
    );
  }

  loadPulls(taskId: string): Promise<void> {
    return this.once(
      `t:${taskId}`,
      async (w) => {
        const answer = await this.deps.api.taskPulls(w, taskId);
        return () => this.said(taskId, answer);
      },
      () => {
        const held = this.state.pulls.get(taskId);
        if (held === undefined) this.set({ pulls: new Map(this.state.pulls).set(taskId, "failed") });
      },
    );
  }

  /** What a change answered, without waiting for the feed. */
  said(taskId: string, answer: TaskPulls): void {
    this.set({ pulls: new Map(this.state.pulls).set(taskId, answer) });
  }

  loadSummary(): Promise<void> {
    return this.once(
      "summary",
      async (w) => {
        const summary = await this.deps.api.summary(w);
        return () => this.set({ summary });
      },
      // The cards go without; the next hint asks again.
      () => {},
    );
  }

  loadResources(projectId: string): Promise<void> {
    return this.once(
      `p:${projectId}`,
      async (w) => {
        const list = await this.deps.api.resources(w, projectId);
        return () => this.set({ resources: new Map(this.state.resources).set(projectId, list) });
      },
      () => {
        if (!Array.isArray(this.state.resources.get(projectId))) this.set({ resources: new Map(this.state.resources).set(projectId, "failed") });
      },
    );
  }

  private allPulls(): void {
    for (const taskId of this.state.pulls.keys()) void this.loadPulls(taskId);
    if (this.state.summary !== null) void this.loadSummary();
  }

  heard(event: FeedEvent): void {
    if (event.kind === "git.changed") {
      if (this.state.connections !== null) void this.loadConnections();
      if (this.state.installations !== null) void this.loadInstallations();
      if (this.state.listed !== null) void this.loadListed();
      for (const projectId of this.state.resources.keys()) void this.loadResources(projectId);
      this.allPulls();
    } else if (event.kind === "pulls.changed") {
      if (this.state.pulls.has(event.data.taskId)) void this.loadPulls(event.data.taskId);
      if (this.state.summary !== null) void this.loadSummary();
    } else if (event.kind === "task.changed") {
      // Its status is part of what the automation says.
      if (this.state.pulls.has(event.data.id)) void this.loadPulls(event.data.id);
    } else if (event.kind === "workspace.changed") {
      if (this.state.listed !== null) void this.loadListed();
      // What an installation lacks is said by the workspace's choice of who agents work as.
      if (this.state.installations !== null) void this.loadInstallations();
      for (const taskId of this.state.pulls.keys()) void this.loadPulls(taskId);
    } else if (event.kind === "task.deleted" || event.kind === "task.gone" || event.kind === "project.gone" || event.kind === "project.people") {
      if (this.state.summary !== null) void this.loadSummary();
    }
  }

  reset(): void {
    this.generation += 1;
    this.reading.clear();
    this.again.clear();
    this.set({ ...EMPTY, epoch: this.generation });
  }
}
