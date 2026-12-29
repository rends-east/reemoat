import type { BuilderTold } from "./agents/builder";
import { clearAskedDrafts } from "./questions/drafts";
import type { AnswerBody } from "./questions/words";
import { launchChanged } from "./launches/changes";
import { useSyncExternalStore } from "react";
import type { Following } from "./feed";
import { ApiError, errorText } from "../http";
import { toast } from "../ui/Toast";
import { ChatBox } from "./chat/box";
import { CHAT_WORDS } from "./chat/words";
import { ViewsBox } from "./views/box";
import { DocsBox } from "./docs/box";
import { AutoBox } from "./automation/box";
import type { Squad } from "./squads/types";
import type { Skill } from "./skills/types";
import { GitBox } from "./git/box";
import { openTabs, tabName } from "./docs/tab";
import type { NewAgentInput, NewTaskInput, NewWorkspaceInput, Person, ProjectPatch, ProjectTasks, TaskMove, TaskPatch, TeamClient, BatchAnswer, BatchInput, WrittenTask } from "./api";
import { AGENT_REFUSALS, filledAgent } from "./agents/model";
import { applyEvent, deletedTasks, upsert } from "./apply";
import { wholeRefusal } from "./board/select";
import { Tickets, Uploads } from "./files";
import { InboxBox, NO_INBOX, type InboxState } from "./inboxBox";
import { FeedQueue } from "./queue";
import { rightsOf } from "./roles";
import { go, href, nameAddresses, parseRoute } from "./route";
import { withProgramNames } from "./machine/model";
import { unsaid } from "./people/machineWords";
import { projectRefusal } from "./projects/words";
import { outcomeWords } from "./talk";
import { categorised, statusOf, SYSTEM, type Status } from "./statuses";
import type { TeamProcess } from "@reemoat/protocol";
import { TextWrites, twinOf, type TextSaved, type Twin } from "./texts";
import { upsertComment } from "./talk";
import { processRefusal } from "./processes/model";
import { marking, positionFor, REFUSALS, sortedLabels } from "./ties";
import type { Agent, Comment, FeedEvent, Label, LabelColor, Machine, Member, Outcome, OwnMachine, OwnInvitation, Project, ProjectFolder, Run, RunEvent, Task, TeamFile, TimelineEntry, Workspace, PropertyValue, TeamProperty } from "./types";

export interface TeamState extends InboxState {
  phase: "loading" | "signedout" | "noworkspace" | "error" | "ready";
  error: string | null;
  /** The password must be changed before anything else is shown. */
  passwordOwed: boolean;
  me: Person | null;
  workspaces: Workspace[];
  mayCreate: boolean;
  workspace: Workspace | null;
  tasks: Task[];
  agents: Agent[];
  /** The live ones; none for a guest. */
  squads: Squad[];
  /** Moved by every word of a squad, so that its page reads again. */
  squadTick: number;
  /** Those this person sees; null until read, and for a guest. */
  skills: Skill[] | null;
  skillsFailed: boolean;
  /** Moved by every word of a skill, and of what an agent is given. */
  skillTick: number;
  extensionTick: number;
  serverTick: number;
  /** Moved by every word of an app's account. */
  appTick: number;
  /** Moved by every word of an agent or one of its runs, so that its page reads again. */
  agentTicks: ReadonlyMap<string, number>;
  /** Moved by every word of a run, and of the workspace's limits. */
  runTick: number;
  limitsTick: number;
  /** Moved by every word of what is left of a plan. */
  planTick: number;
  /** Moved by a bot or a link of one's own changing. */
  messengerTick: number;
  checkinTick: number;
  machines: Machine[];
  members: Member[];
  projects: Project[];
  folders: ProjectFolder[];
  labels: Label[];
  /** Living and archived; the counts are as last read. */
  properties: TeamProperty[];
  /** All of them, archived too, in column order; the seven until read. */
  statuses: readonly Status[];
  /** Those this person may read; null until read. */
  processes: TeamProcess[] | null;
  processesFailed: boolean;
  deleted: ReadonlySet<string>;
  /** Waiting for this person, in any workspace. */
  invitations: OwnInvitation[];
  peopleTick: number;
  runs: Map<string, Run[]>;
  events: Map<string, RunEvent[]>;
  talk: Map<string, TimelineEntry[]>;
  /** Of the tasks somebody has opened: their own files and their comments', by task. */
  files: Map<string, TeamFile[]>;
  /** Told to the sender alone, so kept by comment for as long as the page is. */
  outcomes: Map<string, Outcome[]>;
  live: boolean;
}

const WORKSPACE_KEY = "reemoat.team.workspace";

const EMPTY: TeamState = {
  phase: "loading", error: null, passwordOwed: false, me: null, workspaces: [], mayCreate: true, workspace: null, tasks: [], agents: [], squads: [], squadTick: 0, skills: null, skillsFailed: false, skillTick: 0, extensionTick: 0, serverTick: 0, appTick: 0, agentTicks: new Map(), runTick: 0, limitsTick: 0, planTick: 0, messengerTick: 0, checkinTick: 0, machines: [], members: [], projects: [], folders: [], labels: [], properties: [], statuses: SYSTEM, processes: null, processesFailed: false, deleted: new Set(), ...NO_INBOX, invitations: [], peopleTick: 0,
  runs: new Map(), events: new Map(), talk: new Map(), files: new Map(), outcomes: new Map(), live: false,
};

export class TeamStore {
  private value: TeamState = EMPTY;
  private readonly queue = FeedQueue.create((events) => this.grouped(() => events.forEach((event) => this.apply(event))));
  private grouping = false;
  private stale = false;
  private readonly listeners = new Set<() => void>();
  private unsubscribe: (() => void) | null = null;
  private generation = 0;
  readonly uploads: Uploads;
  readonly tickets: Tickets;
  readonly box: InboxBox;
  readonly chat: ChatBox;
  readonly views: ViewsBox;
  readonly docs: DocsBox;
  readonly automation: AutoBox;
  readonly git: GitBox;

  private constructor(
    readonly client: TeamClient,
    private readonly onFailure: (text: string) => void,
  ) {
    this.uploads = Uploads.create({
      send: (w, file, name, onProgress, signal) => client.uploadFile(w, file, name, onProgress, signal),
      discard: (w, id) => client.deleteFile(w, id),
      stillThere: async (w, id) => {
        try {
          return await client.file(w, id);
        } catch (cause) {
          if (ApiError.isApiError(cause) && cause.status === 404) return null;
          throw cause;
        }
      },
      refused: onFailure,
      storage: typeof window === "undefined" ? null : window.localStorage,
      now: Date.now,
    });
    this.tickets = Tickets.create((w, id) => client.fileTicket(w, id));
    this.box = InboxBox.create({ client, get: () => this.state, set: (patch) => this.set(patch), refused: (cause) => this.refusal(cause), signedOut: () => this.signedOut() });
    client.watchPassword?.(() => this.owePassword());
    this.chat = ChatBox.create({ api: client.chat, workspace: () => (rightsOf(this.value.workspace?.role).chat ? (this.value.workspace?.id ?? null) : null), refused: onFailure, signedOut: () => this.signedOut() });
    this.views = ViewsBox.create({
      api: client.views,
      workspace: () => this.value.workspace?.id ?? null,
      statuses: () => this.value.statuses.map((one) => one.key),
      refused: onFailure,
      signedOut: () => this.signedOut(),
      storage: typeof window === "undefined" ? null : window.localStorage,
    });
    this.git = GitBox.create({ api: client.git, workspace: () => this.value.workspace?.id ?? null, signedOut: () => this.signedOut() });
    this.automation = AutoBox.create({
      api: client.automation,
      workspace: () => (rightsOf(this.value.workspace?.role).write ? (this.value.workspace?.id ?? null) : null),
      signedOut: () => this.signedOut(),
    });
    this.docs = DocsBox.create({
      api: client.docs,
      user: () => this.value.me?.id ?? null,
      workspace: () => (rightsOf(this.value.workspace?.role).write ? (this.value.workspace?.id ?? null) : null),
      refused: onFailure,
      signedOut: () => this.signedOut(),
      storage: typeof window === "undefined" ? null : window.localStorage,
      tab: tabName,
      alive: openTabs,
      later: (run, ms) => {
        const timer = setTimeout(run, ms);
        return () => clearTimeout(timer);
      },
    });
  }

  static create(client: TeamClient, onFailure: (text: string) => void): TeamStore {
    return new TeamStore(client, onFailure);
  }

  /** Events still queued are applied first, so that nothing here writes over a list that lacks them. */
  private get state(): TeamState {
    if (!this.grouping) this.queue.flush();
    return this.value;
  }

  // Not the getter: React reads this while drawing, where nothing may be told.
  get = (): TeamState => this.value;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<TeamState>): void {
    this.value = { ...this.state, ...patch };
    if (!this.grouping) this.tell();
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }

  /** Many changes, told to the page once. */
  private grouped(work: () => void): void {
    if (this.grouping) return work();
    const before = this.value;
    this.grouping = true;
    try {
      work();
    } finally {
      this.grouping = false;
      if (this.value !== before) this.tell();
      if (this.stale) {
        this.stale = false;
        void this.refreshTasks();
      }
    }
  }

  async start(): Promise<void> {
    this.set({ phase: "loading", error: null, passwordOwed: false });
    if (!this.client.signedIn()) return this.signedOut();
    try {
      const [workspaces, me] = await Promise.all([this.client.workspaces(), this.client.me()]);
      this.set({ me });
      if (me.mustChangePassword === true) return this.set({ passwordOwed: true });
      void this.loadInvitations();
      const addressed = parseRoute(typeof window === "undefined" ? "" : window.location.hash).slug;
      let saved: string | null = null;
      try {
        saved = window.localStorage.getItem(WORKSPACE_KEY);
      } catch {
        // Storage refused: the first workspace is opened.
      }
      const workspace = workspaces.find((one) => one.slug === addressed) ?? workspaces.find((one) => one.id === saved) ?? workspaces[0] ?? null;
      this.set({ workspaces, mayCreate: this.client.mayCreateWorkspace?.() ?? true });
      if (workspace === null) this.set({ phase: "noworkspace" });
      else await this.open(workspace);
    } catch (cause) {
      this.fail(cause);
    }
  }

  private fail(cause: unknown): void {
    if (ApiError.isApiError(cause) && cause.status === 401) this.signedOut();
    else this.set({ phase: "error", error: errorText(cause) });
  }

  private owePassword(): void {
    if (this.state.passwordOwed || this.state.phase === "signedout") return;
    this.generation += 1;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.set({ passwordOwed: true, phase: "loading" });
  }

  /** The sign-in form, with nothing of the last account left behind it. */
  signedOut(): void {
    this.generation += 1;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.queue.drop();
    this.uploads.reset();
    this.box.reset();
    this.chat.reset();
    this.views.reset();
    this.docs.drop();
    this.automation.reset();
    this.git.reset();
    clearAskedDrafts();
    this.client.forget();
    this.set({ ...EMPTY, phase: "signedout" });
  }

  async signIn(name: string, password: string): Promise<void> {
    await this.client.login(name, password);
    await this.start();
  }

  async signOut(): Promise<void> {
    // Unsaved words get a few seconds to reach the server before the drafts are wiped.
    await Promise.race([this.docs.flush(), new Promise((resolve) => setTimeout(resolve, 3000))]);
    await this.client.logout();
    this.docs.wipe();
    this.views.wipe();
    this.signedOut();
  }

  async open(workspace: Workspace): Promise<void> {
    const generation = (this.generation += 1);
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.queue.drop();
    this.box.reset();
    this.chat.reset();
    this.views.reset();
    this.docs.reset();
    this.automation.reset();
    this.git.reset();
    nameAddresses(workspace.slug);
    this.set({ ...EMPTY, me: this.state.me, mayCreate: this.state.mayCreate, workspaces: this.state.workspaces, invitations: this.state.invitations, elsewhere: this.state.elsewhere, workspace });
    try {
      window.localStorage.setItem(WORKSPACE_KEY, workspace.id);
    } catch {
      // Not remembered, which costs one press next time.
    }
    try {
      const w = workspace.id;
      const [list, agents, machines, members, projects, labels, statuses, properties] = await Promise.all([
        this.client.tasks(w), this.client.agents(w), this.client.machines(w), this.client.members(w), this.client.projects(w), this.client.labels(w), this.client.statuses(w), this.client.properties(w),
      ]);
      if (generation !== this.generation) return;
      this.set({ phase: "ready", tasks: list.tasks, agents, machines: withProgramNames(machines), members, projects, labels, statuses, properties });
      this.views.statusesRead();
      void this.loadFolders();
      void this.loadSquads();
      void this.loadProcesses();
      void this.loadSkills();
      void this.box.load();
      void this.box.loadMarks();
      void this.chat.load();
      void this.views.load();
      void this.docs.load();
      this.unsubscribe = this.client.subscribe(w, list.seq, {
        event: (event) => void (generation === this.generation && this.queue.push(event)),
        state: (live) => this.set({ live }),
        refused: () => this.signedOut(),
        ended: (why) => void this.left(w, why),
        restart: () => void this.reload(w),
      });
    } catch (cause) {
      if (generation === this.generation) this.fail(cause);
    }
  }

  /** The role changed or the feed was left behind: everything is read again. */
  private async reload(w: string): Promise<void> {
    try {
      const workspaces = await this.client.workspaces();
      this.set({ workspaces });
      const workspace = workspaces.find((one) => one.id === w);
      if (workspace === undefined) await this.left(w, "left");
      else await this.open(workspace);
    } catch (cause) {
      this.fail(cause);
    }
  }

  /** Gone from the open workspace, by one's own hand or somebody else's: the next one is opened. */
  async left(w: string, why: "left" | "deleted" | "self"): Promise<void> {
    const gone = this.state.workspaces.find((one) => one.id === w);
    if (gone === undefined) return;
    this.generation += 1;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.queue.drop();
    const workspaces = this.state.workspaces.filter((one) => one.id !== w);
    if (why !== "self") this.onFailure(why === "deleted" ? `${gone.name} was deleted.` : `You are no longer a member of ${gone.name}.`);
    this.box.reset();
    this.chat.reset();
    this.views.reset();
    this.docs.reset();
    this.automation.reset();
    this.git.reset();
    nameAddresses(null);
    this.set({ ...EMPTY, me: this.state.me, mayCreate: this.state.mayCreate, invitations: this.state.invitations, elsewhere: this.state.elsewhere, workspaces, phase: workspaces.length === 0 ? "noworkspace" : "loading" });
    const next = workspaces[0];
    if (next === undefined) return go("#/work");
    go(href.workspace(next.slug));
    await this.open(next);
  }

  /** The network or the tab came back: the feed is dialled again without reading everything. */
  wake(): void {
    (this.unsubscribe as Following | null)?.wake?.();
  }

  reconnect(): void {
    if (this.state.workspace !== null) void this.open(this.state.workspace);
  }

  /** Refusals are thrown, so the form can say them beside their field. */
  async createWorkspace(input: NewWorkspaceInput): Promise<void> {
    const workspace = await this.client.createWorkspace(input);
    await this.enter(workspace.slug);
  }

  /** Reads the list again and opens the one named, as after making or joining it. */
  async enter(slug: string): Promise<void> {
    const workspaces = await this.client.workspaces();
    this.set({ workspaces });
    void this.loadInvitations();
    const workspace = workspaces.find((one) => one.slug === slug);
    if (workspace === undefined) return;
    nameAddresses(slug);
    go(href.workspace(slug));
    await this.open(workspace);
  }

  async loadInvitations(): Promise<void> {
    try {
      this.set({ invitations: await this.client.myInvitations() });
    } catch {
      // Offered again the next time the list is opened.
    }
  }

  /** Your own new name, wherever this page holds the old one. */
  renamed(name: string): void {
    const me = this.state.me;
    if (me === null) return;
    this.set({ me: { ...me, name }, members: this.state.members.map((one) => (one.userId === me.id ? { ...one, name } : one)) });
  }

  /** The open workspace's own settings again, with nothing else read anew. */
  async rereadWorkspaces(): Promise<void> {
    const workspaces = await this.client.workspaces();
    const workspace = workspaces.find((one) => one.id === this.state.workspace?.id);
    this.set({ workspaces, ...(workspace !== undefined && { workspace: { ...workspace } }) });
  }

  async pin(w: string, pinned: boolean): Promise<void> {
    await this.guard(async () => {
      await this.client.pinWorkspace(w, pinned);
      const workspaces = await this.client.workspaces();
      this.set({ workspaces, workspace: workspaces.find((one) => one.id === this.state.workspace?.id) ?? this.state.workspace });
    });
  }

  /** One action on the open workspace; a refusal is said in words and answers false. */
  async act(work: (w: string) => Promise<unknown>): Promise<boolean> {
    const w = this.state.workspace?.id;
    if (w === undefined) return false;
    let done = false;
    await this.guard(async () => {
      await work(w);
      done = true;
    });
    return done;
  }

  /** What an action changed, without waiting for the feed to say it. */
  async refreshPeople(): Promise<void> {
    await this.act(async (w) => {
      const [members, projects, folders] = await Promise.all([this.client.members(w), this.client.projects(w), this.client.projectFolders(w)]);
      this.set({ members, projects, folders, peopleTick: this.state.peopleTick + 1 });
    });
  }

  async patchProject(id: string, patch: ProjectPatch): Promise<boolean> {
    return this.act(async (w) => this.apply({ seq: 0, kind: "project.changed", data: await this.client.patchProject(w, id, patch) }));
  }

  async archiveProject(id: string, archived: boolean): Promise<void> {
    await this.act(async (w) => {
      try {
        this.apply({ seq: 0, kind: "project.changed", data: await this.client.archiveProject(w, id, archived) });
      } catch (cause) {
        if (!ApiError.isApiError(cause) || (cause.code !== "project_archived" && cause.code !== "project_not_archived")) throw cause;
        this.onFailure(archived ? "That project was already archived." : "That project is not archived, so there is nothing to restore.");
        await this.refreshPeople();
      }
    });
  }

  /** "ask": the server wants to be told what becomes of the tasks of a private project. */
  async deleteProject(id: string, tasks: ProjectTasks | null): Promise<"done" | "refused" | { ask: number }> {
    let answer: "done" | "refused" | { ask: number } = "refused";
    await this.act(async (w) => {
      try {
        await this.client.deleteProject(w, id, tasks);
      } catch (cause) {
        if (!ApiError.isApiError(cause) || cause.code !== "private_tasks") throw cause;
        answer = { ask: (cause.detail as { count?: number } | null)?.count ?? 0 };
        return;
      }
      this.grouped(() => {
        for (const task of this.state.tasks.filter((one) => one.projectId === id)) {
          if (tasks === "delete") this.apply({ seq: 0, kind: "task.deleted", data: { id: task.id } });
          else this.set({ tasks: upsert(this.state.tasks, { ...task, projectId: null }) });
        }
        this.apply({ seq: 0, kind: "project.gone", data: { id } });
      });
      answer = "done";
    });
    return answer;
  }

  private readonly builderListeners = new Set<(told: BuilderTold) => void>();

  /** What the agent builder changed in a draft of this person's. */
  onBuilder(listener: (told: BuilderTold) => void): () => void {
    this.builderListeners.add(listener);
    return () => this.builderListeners.delete(listener);
  }

  async refreshAgents(): Promise<void> {
    await this.act(async (w) => this.set({ agents: await this.client.agents(w) }));
  }

  /** Quiet on failure: it is asked again every few seconds, and no event says a machine has linked. */
  async refreshMachines(): Promise<void> {
    const w = this.state.workspace?.id;
    const generation = this.generation;
    if (w === undefined) return;
    try {
      const machines = await this.client.machines(w);
      if (generation === this.generation) this.set({ machines: withProgramNames(machines) });
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) this.signedOut();
    }
  }

  /** `team` was read before `own`; answers false where the team server could not be told, to be asked again. */
  async tellMachines(team: readonly Machine[], own: readonly OwnMachine[]): Promise<boolean> {
    const { forget, rename } = unsaid(team, own);
    if (forget.length + rename.length === 0) return true;
    const gone = (cause: unknown): void => {
      if (!ApiError.isApiError(cause) || cause.status !== 404) throw cause;
    };
    try {
      await Promise.all([
        ...forget.map((id) => this.client.forgetMachine(id).catch(gone)),
        ...rename.map((one) => this.client.renameHere(one.id, one.name).catch(gone)),
      ]);
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) this.signedOut();
      return false;
    }
    await this.refreshMachines();
    return true;
  }

  async refreshTasks(): Promise<void> {
    const generation = this.generation;
    await this.act(async (w) => {
      const [list, agents] = await Promise.all([this.client.tasks(w), this.client.agents(w)]);
      if (generation === this.generation) this.set({ tasks: list.tasks, agents });
    });
  }

  private apply(event: FeedEvent): void {
    // Only a run somebody has opened is read further.
    if (event.kind === "run.events") {
      if (this.state.events.has(event.data.run)) void this.loadEvents(event.data.run);
      return;
    }
    if (event.kind === "agent_builder.draft") {
      for (const listener of this.builderListeners) listener(event.data);
      return;
    }
    this.box.heard(event);
    this.chat.heard(event);
    this.views.heard(event);
    this.docs.heard(event);
    this.automation.heard(event);
    this.git.heard(event);
    if (event.kind === "status.changed") void this.loadStatuses();
    if (event.kind === "status.changed" || event.kind === "process.changed" || event.kind === "process.deleted" || event.kind === "project.changed" || event.kind === "project.created") void this.loadProcesses();
    if (event.kind === "squad.changed" || event.kind === "squad.deleted") void this.loadSquads();
    if (event.kind === "skill.changed" || event.kind === "skill.deleted") void this.loadSkills();
    if (event.kind === "extensions.changed") this.set({ extensionTick: this.state.extensionTick + 1 });
    if (event.kind === "server.changed" || event.kind === "server.deleted") this.set({ serverTick: this.state.serverTick + 1 });
    if (event.kind === "account.changed") this.set({ appTick: this.state.appTick + 1 });
    if (event.kind === "run.changed") this.set({ runTick: this.state.runTick + 1 });
    if (event.kind === "limits.changed") this.limitsMoved();
    if (event.kind === "plan.changed") this.set({ planTick: this.state.planTick + 1 });
    if (event.kind === "launch.changed") launchChanged(event.data.taskId);
    if (event.kind === "messenger.changed" || event.kind === "messenger.linked") this.set({ messengerTick: this.state.messengerTick + 1 });
    if (event.kind === "checkin.changed") this.set({ checkinTick: this.state.checkinTick + 1 });
    if (event.kind === "wakeups.changed") void this.refreshTask(event.data.taskId);
    // Following a project on another device is told only as this.
    if (event.kind === "preferences.changed") void this.reloadProjects();
    if (event.kind === "run.changed" && event.data.logCleared != null && this.state.events.has(event.data.id)) this.set({ events: new Map(this.state.events).set(event.data.id, []) });
    const { patch, reread } = applyEvent(this.state, event);
    this.set(patch);
    if (event.kind === "run.changed") this.agentMoved(event.data.agentId);
    else if (event.kind === "agent.created") this.agentMoved(event.data.id);
    // Read once after a group, however many of its events ask for it.
    if (reread && this.grouping) this.stale = true;
    else if (reread) void this.refreshTasks();
    if (event.kind === "task.changed" && this.state.files.has(event.data.id)) void this.loadFiles(event.data.id);
  }

  /** Read again for the counts, which the feed leaves out. */
  async loadProperties(): Promise<void> {
    const w = this.state.workspace?.id;
    if (w === undefined) return;
    await this.guard(async () => {
      const properties = await this.client.properties(w);
      if (w === this.state.workspace?.id) this.set({ properties });
    });
  }

  /** Quiet on failure: the pickers then offer none. */
  async loadStatuses(): Promise<void> {
    const w = this.state.workspace?.id;
    if (w === undefined) return;
    try {
      const statuses = await this.client.statuses(w);
      if (w !== this.state.workspace?.id) return;
      this.set({ statuses });
      this.views.statusesRead();
    } catch (cause) {
      // Kept as they were; the next change reads them again.
      if (ApiError.isApiError(cause) && cause.status === 401) this.signedOut();
    }
  }

  async loadProcesses(): Promise<void> {
    const w = this.state.workspace?.id;
    const generation = this.generation;
    if (w === undefined) return;
    try {
      const processes = await this.client.processes.list(w);
      if (generation === this.generation) this.set({ processes, processesFailed: false });
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) this.signedOut();
      else if (generation === this.generation) this.set({ processesFailed: true });
    }
  }

  async loadSquads(): Promise<void> {
    const w = this.state.workspace?.id;
    const generation = this.generation;
    if (w === undefined || !rightsOf(this.state.workspace?.role).write) return;
    try {
      const squads = await this.client.squads.list(w);
      if (generation === this.generation) this.set({ squads, squadTick: this.state.squadTick + 1 });
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) this.signedOut();
    }
  }

  async loadSkills(): Promise<void> {
    const w = this.state.workspace?.id;
    const generation = this.generation;
    if (w === undefined || !rightsOf(this.state.workspace?.role).write) return;
    try {
      const skills = await this.client.skills.list(w);
      if (generation === this.generation) this.set({ skills, skillsFailed: false, skillTick: this.state.skillTick + 1 });
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) this.signedOut();
      else if (generation === this.generation) this.set({ skillsFailed: true });
    }
  }

  /** The task's own marks, which no event of its own carries. */
  private async refreshTask(id: string): Promise<void> {
    const w = this.state.workspace?.id;
    const generation = this.generation;
    if (w === undefined || !this.state.tasks.some((task) => task.id === id)) return;
    try {
      const { runs: _runs, ...task } = await this.client.task(w, id);
      if (generation === this.generation) this.set({ tasks: upsert(this.state.tasks, task) });
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) this.signedOut();
    }
  }

  /** What an assignment does to the squad and the agent, drawn before the server says. */
  private assigned<T extends { agentId?: string | null; personId?: string | null; squadId?: string }>(change: T): T & Partial<Pick<Task, "agentId" | "personId" | "squadId">> {
    if (change.squadId !== undefined) {
      return { ...change, agentId: this.state.squads.find((one) => one.id === change.squadId)?.leaderId ?? null, personId: null };
    }
    return change.agentId !== undefined || change.personId != null ? { ...change, squadId: null } : change;
  }

  limitsMoved(): void {
    this.set({ limitsTick: this.state.limitsTick + 1 });
  }

  private agentMoved(id: string): void {
    this.set({ agentTicks: new Map(this.state.agentTicks).set(id, (this.state.agentTicks.get(id) ?? 0) + 1) });
  }

  /** What a change to an agent answered, without waiting for the feed. */
  agentSaid(agent: Agent): void {
    this.apply({ seq: 0, kind: "agent.created", data: agent });
  }

  async loadTask(id: string): Promise<void> {
    const w = this.state.workspace?.id;
    if (w === undefined) return;
    await this.guard(async () => {
      const { runs, ...task } = await this.client.task(w, id);
      this.set({ tasks: upsert(this.state.tasks, task), runs: new Map(this.state.runs).set(id, runs) });
    });
  }

  async loadTalk(taskId: string): Promise<boolean> {
    const generation = this.generation;
    return this.act(async (w) => {
      const { entries } = await this.client.timeline(w, taskId);
      if (generation === this.generation) this.set({ talk: new Map(this.state.talk).set(taskId, entries) });
    });
  }

  /** Quiet on failure: a server that keeps no files has none to show. */
  async loadFiles(taskId: string): Promise<void> {
    const w = this.state.workspace?.id;
    const generation = this.generation;
    if (w === undefined) return;
    try {
      const files = await this.client.taskFiles(w, taskId);
      if (generation === this.generation) this.set({ files: new Map(this.state.files).set(taskId, files) });
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) this.signedOut();
    }
  }

  async deleteFile(file: TeamFile): Promise<void> {
    const done = await this.act((w) => this.client.deleteFile(w, file.id));
    if (!done || file.taskId === null) return;
    await Promise.all([this.loadFiles(file.taskId), file.commentId === null ? Promise.resolve(true) : this.loadTalk(file.taskId)]);
  }

  /** What a send or an edit answered, without waiting for the feed. */
  said(comment: Comment, outcomes: Outcome[]): void {
    this.apply({ seq: 0, kind: "comment.changed", data: comment });
    this.set({ outcomes: new Map(this.state.outcomes).set(comment.id, outcomes) });
  }

  private readonly reading = new Set<string>();
  private readonly texts = new TextWrites();

  async loadEvents(runId: string): Promise<void> {
    const w = this.state.workspace?.id;
    if (w === undefined || this.reading.has(runId) || !rightsOf(this.state.workspace?.role).runDetails) return;
    this.reading.add(runId);
    try {
      for (;;) {
        const have = this.state.events.get(runId) ?? [];
        const after = have[have.length - 1]?.seq ?? 0;
        const answer = await this.client.runEvents(w, runId, after);
        this.set({ events: new Map(this.state.events).set(runId, [...have, ...answer.events]) });
        if (answer.events.length === 0 || (answer.events[answer.events.length - 1]?.seq ?? 0) >= answer.last) break;
      }
    } catch (cause) {
      this.refusal(cause);
    } finally {
      this.reading.delete(runId);
    }
  }

  async createTask(input: NewTaskInput): Promise<Task | null> {
    const w = this.state.workspace?.id;
    if (w === undefined) return null;
    let made: Task | null = null;
    await this.guard(async () => {
      made = await this.client.createTask(w, input);
      this.set({ tasks: upsert(this.state.tasks, made) });
    });
    return made;
  }

  /** As `createTask`, but an open task of the same title is answered rather than only said. */
  async createOrTwin(input: NewTaskInput): Promise<Task | Twin | null> {
    const w = this.state.workspace?.id;
    if (w === undefined) return null;
    try {
      const made = await this.client.createTask(w, input);
      this.set({ tasks: upsert(this.state.tasks, made) });
      return made;
    } catch (cause) {
      const twin = twinOf(cause);
      if (twin !== null) return twin;
      this.refusal(cause);
      return null;
    }
  }

  /** A title or a description, refused where somebody else changed either since `base`. */
  async saveText(id: string, patch: { title?: string; description?: string }, base: number | undefined): Promise<TextSaved | null> {
    const w = this.state.workspace?.id;
    const before = this.state.tasks.find((task) => task.id === id);
    if (w === undefined || before === undefined) return null;
    this.set({ tasks: upsert(this.state.tasks, { ...before, ...patch }) });
    const back = (now: Partial<Task>): void => {
      const held = this.state.tasks.find((task) => task.id === id);
      if (held !== undefined) this.set({ tasks: upsert(this.state.tasks, { ...held, ...now }) });
    };
    try {
      const saved = await this.texts.save(id, base, async (textRevision) => {
        const task = await this.client.patchTask(w, id, { ...patch, ...(textRevision !== undefined && { textRevision }) });
        await this.written(task);
        return task.textRevision;
      });
      if ("conflict" in saved) back(saved.conflict);
      return saved;
    } catch (cause) {
      back({ title: before.title, description: before.description });
      this.refusal(cause);
      return null;
    }
  }

  async reassignRun(run: Run, agentId: string): Promise<void> {
    await this.act(async (w) => {
      await this.client.reassignRun(w, run.id, agentId);
      await this.loadTask(run.taskId);
    });
  }

  async clearLog(runId: string): Promise<void> {
    await this.act(async (w) => this.apply({ seq: 0, kind: "run.changed", data: await this.client.clearLog(w, runId) }));
  }

  async follow(projectId: string, following: boolean): Promise<void> {
    const mark = (on: boolean): void => this.set({ projects: this.state.projects.map((one) => (one.id === projectId ? { ...one, following: on } : one)) });
    mark(following);
    if (!(await this.act((w) => this.client.followProject(w, projectId, following)))) mark(!following);
  }

  async react(taskId: string, commentId: string | null, emoji: string, given: boolean): Promise<void> {
    await this.act(async (w) => {
      const reactions = await this.client.react(w, commentId === null ? { taskId } : { commentId }, emoji, given);
      if (commentId === null) return this.set({ tasks: this.state.tasks.map((one) => (one.id === taskId ? { ...one, reactions } : one)) });
      const entries = this.state.talk.get(taskId);
      const held = entries?.flatMap((one) => (one.type === "comment" && one.comment.id === commentId ? [one.comment] : []))[0];
      if (entries !== undefined && held !== undefined) this.set({ talk: new Map(this.state.talk).set(taskId, upsertComment(entries, { ...held, reactions })) });
    });
  }

  /** Read again after an answer or a refusal, so that the question shows who answered. */
  async answerQuestion(taskId: string, commentId: string, body: AnswerBody): Promise<boolean> {
    const done = await this.act((w) => this.client.answerComment(w, commentId, body));
    await this.loadTalk(taskId);
    return done;
  }

  async dismissQuestion(taskId: string, commentId: string): Promise<void> {
    await this.act((w) => this.client.dismissComment(w, commentId));
    await this.loadTalk(taskId);
  }

  private async loadFolders(): Promise<void> {
    const w = this.state.workspace?.id;
    const generation = this.generation;
    if (w === undefined) return;
    try {
      const folders = await this.client.projectFolders(w);
      if (generation === this.generation) this.set({ folders });
    } catch (cause) {
      // Without them the projects are listed flat.
      if (ApiError.isApiError(cause) && cause.status === 401) this.signedOut();
    }
  }

  /** The folders and what is in them are read again, whether it was done or refused. */
  async changeFolders(work: (w: string) => Promise<unknown>): Promise<boolean> {
    const done = await this.act(work);
    await this.act(async (w) => {
      const [folders, projects] = await Promise.all([this.client.projectFolders(w), this.client.projects(w)]);
      this.set({ folders, projects });
    });
    return done;
  }

  private async reloadProjects(): Promise<void> {
    const w = this.state.workspace?.id;
    const generation = this.generation;
    if (w === undefined) return;
    try {
      const projects = await this.client.projects(w);
      if (generation === this.generation) this.set({ projects });
    } catch (cause) {
      // Kept as they were until something else reads them.
      if (ApiError.isApiError(cause) && cause.status === 401) this.signedOut();
    }
  }

  /** Drawn at once, and put back if the server refuses it. */
  async patchTask(id: string, patch: TaskPatch, undone = false): Promise<void> {
    const w = this.state.workspace?.id;
    const before = this.state.tasks.find((task) => task.id === id);
    if (w === undefined || before === undefined) return;
    const { start: _start, properties, ...shown } = this.marked(this.assigned(patch));
    const set = Object.entries({ ...before.properties, ...properties }).filter((one): one is [string, PropertyValue] => one[1] !== null);
    this.set({ tasks: upsert(this.state.tasks, { ...before, ...shown, ...(properties !== undefined && { properties: Object.fromEntries(set) }), updatedAt: Date.now() }) });
    try {
      await this.written(await this.client.patchTask(w, id, patch));
      if (!undone && patch.projectId !== undefined && patch.projectId !== before.projectId) this.moved(before, patch.projectId);
    } catch (cause) {
      this.set({ tasks: upsert(this.state.tasks, before) });
      this.refusal(cause);
    }
  }

  /** A wrong pick of a project is silent otherwise. */
  private moved(before: Task, to: string | null): void {
    const name = (id: string | null): string | undefined => this.state.projects.find((one) => one.id === id)?.name;
    const words = to === null ? `Removed from ${name(before.projectId) ?? "its project"}` : `Moved to ${name(to) ?? "another project"}`;
    toast("ok", words, { label: "Undo", onPress: () => void this.patchTask(before.id, { projectId: before.projectId }, true) }, `moved:${before.id}`);
  }

  async moveTask(id: string, move: TaskMove): Promise<void> {
    const w = this.state.workspace?.id;
    const before = this.state.tasks.find((task) => task.id === id);
    if (w === undefined || before === undefined) return;
    const status = move.status ?? before.status;
    const position = positionFor(this.state.tasks.filter((task) => task.status === status), id, move.above, move.below);
    const { above: _above, below: _below, start: _start, ...shown } = move;
    this.set({ tasks: upsert(this.state.tasks, { ...before, ...this.marked(this.assigned(shown)), position }) });
    try {
      await this.written(await this.client.moveTask(w, id, move));
    } catch (cause) {
      this.set({ tasks: upsert(this.state.tasks, before) });
      if (ApiError.isApiError(cause) && cause.code === "order_changed") {
        this.onFailure("The column had changed, so the card was not moved. It has been read again.");
        await this.refreshTasks();
      } else this.refusal(cause);
    }
  }

  private marked<T extends { duplicateOf?: string; status?: string }>(change: T) {
    const closes = change.status !== undefined && statusOf(this.state.statuses, change.status).category === "closed";
    return categorised(this.state.statuses, marking(change, closes));
  }

  private async written(task: WrittenTask): Promise<void> {
    const outcome = task.outcome;
    if (outcome !== undefined && outcome !== null && (outcome.status === "blocked" || outcome.reason === "waiting_on_tasks")) {
      this.onFailure(outcomeWords(outcome, this.state.agents.find((one) => one.id === outcome.id)?.name ?? "The agent"));
    }
    this.set({ tasks: upsert(this.state.tasks, task) });
    if (this.state.runs.has(task.id)) await this.loadTask(task.id);
  }

  async deleteTask(id: string): Promise<boolean> {
    return this.act(async (w) => {
      await this.client.deleteTask(w, id);
      this.apply({ seq: 0, kind: "task.deleted", data: { id } });
    });
  }

  /** Nothing is drawn ahead of the answer, so a refusal of the whole leaves the screen as it was. */
  async batchTasks(input: BatchInput): Promise<BatchAnswer | null> {
    const w = this.state.workspace?.id;
    if (w === undefined) return null;
    try {
      const answer = await this.client.batchTasks(w, input);
      if (input.dryRun !== true && !this.state.live) void this.refreshTasks();
      return answer;
    } catch (cause) {
      this.wholeRefused(cause);
      return null;
    }
  }

  async batchDelete(ids: string[], dryRun: boolean): Promise<string[] | null> {
    const w = this.state.workspace?.id;
    if (w === undefined) return null;
    try {
      const { deleted } = await this.client.batchDelete(w, ids, dryRun);
      if (!dryRun && w === this.state.workspace?.id) this.set(deletedTasks(this.state, deleted));
      return deleted;
    } catch (cause) {
      this.wholeRefused(cause);
      return null;
    }
  }

  private wholeRefused(cause: unknown): void {
    if (ApiError.isApiError(cause) && cause.status === 401) this.signedOut();
    else this.onFailure(wholeRefusal(ApiError.isApiError(cause) ? cause.code : "", errorText(cause)));
  }

  async createLabel(name: string, color: LabelColor): Promise<Label | null> {
    let made: Label | null = null;
    await this.act(async (w) => {
      made = await this.client.createLabel(w, name, color);
      this.set({ labels: sortedLabels(upsert(this.state.labels, made)) });
    });
    return made;
  }

  async createAgent(input: NewAgentInput): Promise<Agent | null> {
    const w = this.state.workspace?.id;
    if (w === undefined) return null;
    let made: Agent | null = null;
    await this.guard(async () => {
      made = await this.client.createAgent(w, input);
      this.set({ agents: upsert(this.state.agents, filledAgent(made)) });
    });
    return made;
  }

  async cancelRun(runId: string): Promise<void> {
    const w = this.state.workspace?.id;
    if (w === undefined) return;
    await this.guard(async () => {
      const run = await this.client.cancelRun(w, runId);
      this.apply({ seq: 0, kind: "run.changed", data: run });
    });
  }

  private async guard(act: () => Promise<void>): Promise<void> {
    try {
      await act();
    } catch (cause) {
      this.refusal(cause);
    }
  }

  private refusal(cause: unknown): void {
    if (ApiError.isApiError(cause) && cause.status === 401) this.signedOut();
    else this.onFailure(processRefusal(cause, (key) => statusOf(this.value.statuses, key).name) ?? projectRefusal(cause) ?? (ApiError.isApiError(cause) ? (REFUSALS[cause.code] ?? AGENT_REFUSALS[cause.code] ?? CHAT_WORDS[cause.code]) : undefined) ?? errorText(cause));
  }
}

export function useTeam(store: TeamStore): TeamState {
  return useSyncExternalStore(store.subscribe, store.get);
}
