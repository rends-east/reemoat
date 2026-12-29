import { realAgents, type AgentApi } from "./agents/api";
import type { AnswerBody } from "./questions/words";
import { filledAgent } from "./agents/model";
import { realChat, type ChatApi } from "./chat/api";
import { realViews, type ViewsApi } from "./views/api";
import { realDocs, type DocsApi } from "./docs/api";
import { realAutomation, type AutoApi } from "./automation/api";
import { realSquads, type SquadApi } from "./squads/api";
import { realBuilder, type BuilderApi } from "./agents/builder";
import { realSkills, type SkillApi } from "./skills/api";
import { realTools, type ToolApi } from "./tools/api";
import { realApps, type AppsApi } from "./apps/api";
import { realGit, type GitApi } from "./git/api";
import { realUsage, type UsageApi } from "./usage/api";
import { realMessengers, type MessengersApi } from "./messengers/api";
import { realConnections, type ConnectionsApi } from "./connections/api";
import { realPolicy, type PolicyApi } from "./machine/policy";
import { realProcesses, type ProcessApi } from "./processes/api";
import { realCheckins, type CheckinApi } from "./checkins/api";
import type { GithubSettings, Repo } from "./git/types";
import type { Quiet } from "./automation/types";
import { authHeader, changePassword, clearSession, createMachine, currentCredential, login, logout, machines as ownedAndShared, me, mintEnrollment, mintToken, onPasswordOwed, renameMachine, revokeMachine } from "../cp";
import { fileRefusal, readFile, readFiles } from "./files";
import { filledTask, sortedLabels } from "./ties";
import { browserSessionDeps, type SessionDeps } from "./session/connection";
import { filterQuery, type InboxFilter } from "./inbox";
import { follow, type FeedDeps, type FeedListener, type FeedSocket } from "./feed";
import { ApiError } from "../http";
import type {
  Access, Agent, AgentAccess, BulkAction, Comment, Follower, FolderMode, InboxRow, Invitation, KeptFolder, Joined, Label, LabelColor, LeadType, Link, Machine, Member, OwnMachine, Enrollment, Outcome, OwnInvitation, PlaceBody, Preferences, Priority, PrivateProject, Project, ProjectPlace, ProjectFolder, ProjectStatus, PublicLink, Reaction, Role, RowAction, Run, RunEvent, Start, Starter, Subscribing, Task, TaskStatus, TeamFile, TimelineEntry, Workspace, PropertyType, PropertyValue, PropertyValues, TeamProperty
} from "./types";
import type { Status, StatusInput, StatusPatch } from "./statuses";

export interface NewTaskInput {
  title: string;
  description?: string;
  status?: TaskStatus;
  agentId?: string;
  /** Instead of an agent: the squad's leader starts. */
  squadId?: string;
  projectId?: string;
  parentId?: string;
  stage?: number;
  labelIds?: string[];
  properties?: PropertyValues;
  priority?: Priority;
  startOn?: string;
  dueOn?: string;
  /** The writer's drafts, attached before anything starts. */
  fileIds?: string[];
  /** False makes the change without the run it would start. */
  start?: boolean;
  /** Makes it though an open task of this title stands. */
  allowDuplicate?: boolean;
}

export interface QuickInput {
  text: string;
  agentId: string;
  projectId?: string;
}

export interface ActivityEntry {
  id: string;
  taskId: string;
  key: string;
  title: string;
  at: number;
  kind: string;
  actor: { type: string; id: string };
  data: unknown;
}

export type ReactionTarget = { taskId: string } | { commentId: string };

/** An option without an id is a new one. */
export interface PropertyOptionInput {
  id?: string;
  name: string;
  color?: LabelColor;
}

export interface PropertyInput {
  name: string;
  type: PropertyType;
  options?: PropertyOptionInput[];
}

export type PropertyPatch = Partial<{ name: string; options: PropertyOptionInput[]; position: number; archived: boolean }>;

export type TaskPatch = Partial<{
  title: string;
  description: string;
  status: TaskStatus;
  agentId: string | null;
  squadId: string;
  personId: string | null;
  projectId: string | null;
  priority: Priority;
  parentId: string | null;
  stage: number | null;
  blockedBy: string[];
  labelIds: string[];
  /** By a property's id; null clears, and one not named stays. */
  properties: Record<string, PropertyValue | null>;
  startOn: string | null;
  dueOn: string | null;
  /** Sent alone but for `start`. */
  duplicateOf: string;
  start: boolean;
  /** As it was when the title or the description was read; an older one is refused. */
  textRevision: number;
  /** Runs the step the task is in again. */
  enterStep: true;
  stopPrevious: true;
}>;

export type BatchChange = Pick<TaskPatch, "status" | "agentId" | "squadId" | "personId" | "projectId" | "priority" | "properties" | "startOn" | "dueOn">;

export interface BatchInput {
  ids: string[];
  change: BatchChange;
  addLabelIds?: string[];
  removeLabelIds?: string[];
  start?: boolean;
  dryRun?: boolean;
}

export interface BatchResult {
  id: string;
  result: "changed" | "same" | "skipped";
  reason?: string;
}

export interface BatchAnswer {
  results: BatchResult[];
  started: number;
}

/** A place between two neighbours of the column it goes to, the one above first. */
export interface TaskMove {
  above: string | null;
  below: string | null;
  status?: TaskStatus;
  agentId?: string | null;
  squadId?: string;
  personId?: string | null;
  start?: boolean;
}

export interface Found {
  task: Task;
  where: "title" | "description" | "comment";
  excerpt: string | null;
}

export type WrittenTask = Task & { outcome?: Outcome | null };

export interface NewComment {
  text: string;
  parentId?: string;
  /** Agents whose running turn is to take these words. */
  now?: string[];
  suppressAgentIds?: string[];
  fileIds?: string[];
}

export interface CommentEdit {
  text: string;
  expectedRevision: number;
  suppressAgentIds?: string[];
  /** Replaces the comment's set; left out, it stays. */
  fileIds?: string[];
}

export interface CommentPreview {
  agents: { id: string; reason: string }[];
  outcomes: Outcome[];
}

export interface NewAgentInput {
  name: string;
  machineId: string;
  harness: string;
  cwd?: string;
  instructions?: string;
  mode?: FolderMode;
  maxRuns?: number;
  description?: string;
  avatarEmoji?: string | null;
  /** All seen by the maker, or nothing is made. */
  skills?: string[];
  /** The conversation it was written in, which goes with the making. */
  builder?: string;
  /** The made agent joins it, in the same write. */
  squadId?: string;
  starters?: Starter[];
  model?: string | null;
  effort?: string | null;
  args?: string[];
  access?: AgentAccess;
  toolDetails?: "everyone" | "restricted";
}

/** Set by the demo alone, for what the contract has no API for yet. */
export interface Extras {
  me: string;
}

export interface Person {
  id: string;
  name: string;
  mustChangePassword?: boolean;
}

export interface NewWorkspaceInput {
  name: string;
  slug?: string;
  prefix?: string;
}

export type WorkspacePatch = Partial<{ name: string; description: string; context: string; prefix: string; chainLimit: number; childDone: boolean; childDoneInstruction: string; quiet: Quiet | null; repos: Repo[]; github: GithubSettings }>;
export type ProjectFields = Partial<{
  icon: string | null;
  description: string;
  status: ProjectStatus;
  priority: Priority;
  leadType: LeadType | null;
  leadId: string | null;
  startOn: string | null;
  dueOn: string | null;
}>;
export type ProjectPatch = ProjectFields & Partial<{ name: string; access: Access; people: string[]; dropPeople: string[]; openLead: boolean }>;
/** What a project may be made with beside its fields. */
export type NewProjectFields = ProjectFields & Partial<{ openLead: boolean; repos: { url: string; folders?: string[]; ref?: string }[]; processId: string | null; folderId: string | null; people: string[]; places: PlaceBody[] }>;
/** What becomes of a deleted project's tasks. */
export type ProjectTasks = "keep" | "delete";

export interface NewLinkInput {
  role: Role;
  hours?: number;
  uses?: number;
}

export interface MySettings {
  timeZone: string | null;
  gitName: string | null;
  gitEmail: string | null;
}

export interface TeamClient {
  extras: Extras | null;
  chat: ChatApi;
  views: ViewsApi;
  docs: DocsApi;
  automation: AutoApi;
  squads: SquadApi;
  builder: BuilderApi;
  skills: SkillApi;
  tools: ToolApi;
  apps: AppsApi;
  git: GitApi;
  usage: UsageApi;
  messengers: MessengersApi;
  connections: ConnectionsApi;
  /** Which of one's machines let their agents write to each other. */
  policy: PolicyApi;
  agent: AgentApi;
  /** What a page at an agent's session reaches its machine through. */
  sessions: SessionDeps;
  me(): Promise<Person>;
  signedIn(): boolean;
  changePassword(current: string, next: string): Promise<void>;
  watchPassword?(owed: () => void): void;
  login(name: string, password: string): Promise<void>;
  logout(): Promise<void>;
  /** Drops a credential a server has refused. */
  forget(): void;
  workspaces(): Promise<Workspace[]>;
  /** As the last `workspaces()` answered. */
  mayCreateWorkspace?(): boolean;
  workspacePicture(w: string): Promise<Blob>;
  putWorkspacePicture(w: string, image: Blob): Promise<void>;
  removeWorkspacePicture(w: string): Promise<void>;
  createWorkspace(input: NewWorkspaceInput): Promise<Workspace>;
  patchWorkspace(w: string, patch: WorkspacePatch): Promise<void>;
  pinWorkspace(w: string, pinned: boolean): Promise<void>;
  leaveWorkspace(w: string): Promise<void>;
  deleteWorkspace(w: string, name: string): Promise<void>;
  /** What the person wrote of themselves for their agents. */
  aboutMe(): Promise<string>;
  setAboutMe(about: string): Promise<void>;
  mySettings(): Promise<MySettings>;
  saveMySettings(change: Partial<MySettings>): Promise<MySettings>;
  /** The workspaces that have no other owner, which deleting the account is refused for. */
  soleOwned(): Promise<{ id: string; name: string }[]>;
  members(w: string): Promise<Member[]>;
  changeMember(w: string, userId: string, role: Role, projects?: string[]): Promise<void>;
  setGuestProjects(w: string, userId: string, projects: string[]): Promise<void>;
  removeMember(w: string, userId: string): Promise<void>;
  invitations(w: string): Promise<Invitation[]>;
  invite(w: string, email: string, role: Role, projects?: string[]): Promise<Invitation & { mailed?: boolean }>;
  withdrawInvitation(w: string, id: string): Promise<void>;
  myInvitations(): Promise<OwnInvitation[]>;
  myInvitation(id: string): Promise<OwnInvitation>;
  acceptInvitation(id: string): Promise<Joined>;
  declineInvitation(id: string): Promise<void>;
  links(w: string): Promise<Link[]>;
  createLink(w: string, input: NewLinkInput): Promise<Link>;
  revokeShareLink(w: string): Promise<void>;
  /** Needs no sign-in. */
  showLink(code: string): Promise<PublicLink>;
  joinByLink(code: string): Promise<Joined>;
  projects(w: string): Promise<Project[]>;
  projectFolders(w: string): Promise<ProjectFolder[]>;
  createProjectFolder(w: string, name: string, parentId: string | null): Promise<ProjectFolder>;
  renameProjectFolder(w: string, id: string, name: string): Promise<ProjectFolder>;
  moveProjectFolder(w: string, id: string, parentId: string | null): Promise<ProjectFolder>;
  deleteProjectFolder(w: string, id: string): Promise<void>;
  fileProject(w: string, projectId: string, folderId: string | null): Promise<Project>;
  createProject(w: string, name: string, access: Access, fields?: NewProjectFields): Promise<Project>;
  archiveProject(w: string, id: string, archived: boolean): Promise<Project>;
  deleteProject(w: string, id: string, tasks: ProjectTasks | null): Promise<void>;
  patchProject(w: string, id: string, patch: ProjectPatch): Promise<Project>;
  projectPeople(w: string, id: string): Promise<Member[]>;
  projectPlaces(w: string, id: string): Promise<ProjectPlace[]>;
  addPlace(w: string, id: string, body: PlaceBody): Promise<unknown>;
  changePlace(w: string, id: string, placeId: string, body: PlaceBody): Promise<unknown>;
  removePlace(w: string, id: string, placeId: string): Promise<unknown>;
  addPeople(w: string, id: string, people: string[]): Promise<void>;
  removePerson(w: string, id: string, userId: string): Promise<void>;
  privateProjects(w: string): Promise<PrivateProject[]>;
  joinProject(w: string, id: string): Promise<Project>;
  archivedAgents(w: string): Promise<Agent[]>;
  restoreAgent(w: string, id: string, machineId: string): Promise<Agent>;
  timeline(w: string, taskId: string): Promise<{ entries: TimelineEntry[]; truncated: { comments: boolean; events: boolean } }>;
  /** `key` makes a repeat answer the first comment and start nothing. */
  comment(w: string, taskId: string, input: NewComment, key: string): Promise<{ comment: Comment; outcomes: Outcome[] }>;
  previewComment(w: string, taskId: string, input: { text: string; parentId?: string; commentId?: string }): Promise<CommentPreview>;
  editComment(w: string, id: string, input: CommentEdit): Promise<{ comment: Comment; outcomes: Outcome[] }>;
  deleteComment(w: string, id: string): Promise<void>;
  resolveComment(w: string, id: string, resolved: boolean): Promise<Comment>;
  pinComment(w: string, id: string, pinned: boolean): Promise<Comment>;
  retryRun(w: string, runId: string, fresh: boolean): Promise<Run>;
  previewStarts(w: string, tasks: { taskId?: string; status?: TaskStatus; agentId?: string | null; squadId?: string }[]): Promise<Start[]>;
  machines(w: string): Promise<Machine[]>;
  ownMachines(): Promise<OwnMachine[]>;
  addMachine(name: string): Promise<Enrollment>;
  enrollMachine(id: string): Promise<Enrollment>;
  renameMachine(id: string, name: string): Promise<void>;
  removeMachine(id: string): Promise<void>;
  /** The team server's side of a removal and of a rename, which identity hears first. */
  forgetMachine(id: string): Promise<void>;
  kept(machineId: string): Promise<KeptFolder[]>;
  removeKept(machineId: string, name: string): Promise<KeptFolder[]>;
  renameHere(id: string, name: string): Promise<void>;
  agents(w: string): Promise<Agent[]>;
  createAgent(w: string, input: NewAgentInput): Promise<Agent>;
  tasks(w: string): Promise<{ tasks: Task[]; seq: number }>;
  task(w: string, id: string): Promise<Task & { runs: Run[] }>;
  /** `replayed`: the key was used before, and this is the task it made then. */
  createTask(w: string, input: NewTaskInput, key?: string): Promise<Task & { replayed?: true }>;
  moveTask(w: string, id: string, move: TaskMove): Promise<WrittenTask>;
  deleteTask(w: string, id: string): Promise<void>;
  processes: ProcessApi;
  checkins: CheckinApi;
  statuses(w: string): Promise<Status[]>;
  createStatus(w: string, input: StatusInput): Promise<Status>;
  patchStatus(w: string, key: string, patch: StatusPatch): Promise<Status>;
  deleteStatus(w: string, key: string): Promise<void>;
  labels(w: string): Promise<Label[]>;
  createLabel(w: string, name: string, color: LabelColor): Promise<Label>;
  patchLabel(w: string, id: string, patch: { name?: string; color?: LabelColor }): Promise<Label>;
  deleteLabel(w: string, id: string): Promise<void>;
  /** How many tasks of the whole workspace carry it, the ones not shown here too. */
  labelTasks(w: string, id: string): Promise<number>;
  properties(w: string): Promise<TeamProperty[]>;
  createProperty(w: string, input: PropertyInput): Promise<TeamProperty>;
  patchProperty(w: string, id: string, patch: PropertyPatch): Promise<TeamProperty>;
  /** Of an archived one. */
  deleteProperty(w: string, id: string): Promise<void>;
  search(w: string, query: { q: string; offset: number }, signal: AbortSignal): Promise<{ tasks: Found[]; more: boolean }>;
  patchTask(w: string, id: string, patch: TaskPatch): Promise<Task>;
  batchTasks(w: string, input: BatchInput): Promise<BatchAnswer>;
  batchDelete(w: string, ids: string[], dryRun: boolean): Promise<{ deleted: string[] }>;
  run(w: string, id: string): Promise<Run>;
  runEvents(w: string, id: string, after: number): Promise<{ events: RunEvent[]; last: number }>;
  cancelRun(w: string, id: string): Promise<Run>;
  workspaceTicket(w: string): Promise<string>;
  health(): Promise<{ version: string }>;
  /** One use, 30 s, for a live socket to the person's own machine at `path`. */
  machineTicket(machineId: string, path: string): Promise<string>;
  /** Makes a draft: nobody else sees it until it is attached. */
  uploadFile(w: string, file: Blob, name: string, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<TeamFile>;
  file(w: string, id: string): Promise<TeamFile>;
  taskFiles(w: string, taskId: string): Promise<TeamFile[]>;
  attachFiles(w: string, taskId: string, fileIds: string[]): Promise<TeamFile[]>;
  deleteFile(w: string, id: string): Promise<void>;
  fileTicket(w: string, id: string): Promise<{ ticket: string; expiresAt: number }>;
  contentUrl(w: string, id: string, ticket: string, download: boolean): string;
  inbox(w: string): Promise<InboxRow[]>;
  snoozedInbox(w: string): Promise<InboxRow[]>;
  archivedInbox(w: string, limit: number, cursor: string | null, filter?: InboxFilter): Promise<{ rows: InboxRow[]; next: string | null }>;
  inboxRow(w: string, taskId: string, action: RowAction): Promise<void>;
  inboxAll(w: string, action: BulkAction): Promise<void>;
  /** Gone for good, from the part it is in. */
  removeRow(w: string, taskId: string, archived: boolean): Promise<void>;
  snooze(w: string, taskId: string, until: number): Promise<void>;
  /** `read` leaves it read unless something came while it slept. */
  unsnooze(w: string, taskId: string, read: boolean): Promise<void>;
  /** Reading a task reads its row too. */
  readTask(w: string, taskId: string): Promise<void>;
  unreadTasks(w: string): Promise<string[]>;
  inboxSummary(): Promise<{ id: string; unread: number }[]>;
  subscribers(w: string, taskId: string): Promise<Follower[]>;
  changeSubscription(w: string, taskId: string, what: Subscribing, userId?: string): Promise<void>;
  preferences(w: string): Promise<Preferences>;
  patchPreferences(w: string, patch: Preferences): Promise<Preferences>;
  quickTask(w: string, input: QuickInput): Promise<void>;
  reassignRun(w: string, runId: string, agentId: string): Promise<Run>;
  clearLog(w: string, runId: string): Promise<Run>;
  followProject(w: string, projectId: string, following: boolean): Promise<void>;
  projectActivity(w: string, projectId: string, cursor: string | null): Promise<{ entries: ActivityEntry[]; next: string | null }>;
  react(w: string, target: ReactionTarget, emoji: string, given: boolean): Promise<Reaction[]>;
  answerComment(w: string, commentId: string, body: AnswerBody): Promise<void>;
  dismissComment(w: string, commentId: string): Promise<void>;
  subtaskOfComment(w: string, commentId: string, input: { title?: string; allowDuplicate?: boolean }): Promise<Task>;
  /** Stays caught up across breaks; the returned call ends it. */
  subscribe(w: string, after: number, listener: FeedListener): () => void;
}

const enc = encodeURIComponent;

export async function call<T>(method: string, path: string, body?: unknown, extra: Record<string, string> = {}, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { ...authHeader(currentCredential()), ...extra };
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`/team/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal });
  if (response.status === 204) return undefined as T;
  const parsed = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string; detail?: unknown } } | null;
  if (!response.ok) {
    throw new ApiError(response.status, parsed?.error?.code ?? `http_${response.status}`, parsed?.error?.message ?? `HTTP ${response.status}`, parsed?.error?.detail);
  }
  if (parsed === null) throw new ApiError(response.status, "bad_response", "The team server sent an unreadable answer");
  return parsed as T;
}

const UPLOAD_STALL_MS = 60_000;

// XMLHttpRequest because fetch reports no upload progress.
function upload(path: string, body: Blob, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<TeamFile> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("upload cancelled", "AbortError"));
    const xhr = new XMLHttpRequest();
    let stall: number | undefined;
    const settle = (): void => {
      window.clearTimeout(stall);
      signal.removeEventListener("abort", cancel);
    };
    const fail = (error: Error): void => {
      settle();
      xhr.abort();
      reject(error);
    };
    const cancel = (): void => fail(new DOMException("upload cancelled", "AbortError"));
    const touch = (): void => {
      window.clearTimeout(stall);
      stall = window.setTimeout(() => fail(new TypeError("upload stalled")), UPLOAD_STALL_MS);
    };
    signal.addEventListener("abort", cancel);
    xhr.open("POST", `/team/v1${path}`, true);
    for (const [name, value] of Object.entries(authHeader(currentCredential()) ?? {})) xhr.setRequestHeader(name, value);
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.upload.addEventListener("progress", (event) => {
      touch();
      onProgress(event.lengthComputable && event.total > 0 ? event.loaded / event.total : 0);
    });
    // Waiting for the answer is not a stall: the server may still be writing.
    xhr.upload.addEventListener("load", () => window.clearTimeout(stall));
    xhr.addEventListener("error", () => fail(new TypeError("upload failed")));
    xhr.addEventListener("load", () => {
      settle();
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(xhr.responseText);
      } catch {
        // Said below as an unreadable answer.
      }
      const refusal = (parsed as { error?: { code?: string; message?: string } } | null)?.error;
      const file = xhr.status === 201 ? readFile(parsed) : null;
      if (file !== null) return resolve(file);
      const code = refusal?.code ?? (xhr.status === 413 ? "file_too_large" : xhr.status < 300 ? "bad_response" : `http_${xhr.status}`);
      const error = new ApiError(xhr.status, code, refusal?.message ?? `HTTP ${xhr.status}`);
      reject(new ApiError(xhr.status, code, fileRefusal(error)));
    });
    touch();
    xhr.send(body);
  });
}

function feedDeps(client: TeamClient, w: string): FeedDeps {
  return {
    ticket: () => client.workspaceTicket(w),
    open: (after, ticket) => {
      const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
      // The ticket is one use and 30 s; no credential is ever in an address.
      return new WebSocket(`${scheme}//${window.location.host}/team/v1/workspaces/${enc(w)}/feed?ticket=${enc(ticket)}&after=${after}`) as unknown as FeedSocket;
    },
    later: after,
    watch: after,
  };
}

function after(run: () => void, ms: number): () => void {
  const timer = window.setTimeout(run, ms);
  return () => window.clearTimeout(timer);
}

/** A row about a document or an autopilot is told with no task; the inbox routes take its id in the task's place. */
export const filledRow = (row: InboxRow): InboxRow => {
  const about = row.docId ?? row.autopilotId ?? row.agentId ?? (row.kind === "project_owner_joined" ? row.projectId : null);
  return about ? { ...row, taskId: about, key: "" } : row;
};

export { filledAgent };

export function createRealClient(): TeamClient {
  const ws = (w: string): string => `/workspaces/${enc(w)}`;
  let mayCreate = true;
  const picture = async (w: string, init: RequestInit): Promise<Response> => {
    const response = await fetch(`/team/v1${ws(w)}/avatar`, { ...init, headers: { ...authHeader(currentCredential()), ...init.headers } });
    if (response.ok) return response;
    const refused = ((await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(response.status, refused?.code ?? `http_${response.status}`, refused?.message ?? `HTTP ${response.status}`);
  };
  const client: TeamClient = {
    extras: null,
    chat: realChat(),
    views: realViews(),
    docs: realDocs(() => authHeader(currentCredential()) ?? {}),
    automation: realAutomation(),
    squads: realSquads(),
    builder: realBuilder(),
    skills: realSkills(() => authHeader(currentCredential()) ?? {}),
    tools: realTools(),
    apps: realApps(),
    git: realGit(),
    usage: realUsage(),
    messengers: realMessengers(),
    connections: realConnections(),
    policy: realPolicy(),
    agent: realAgents(() => authHeader(currentCredential()) ?? {}),
    sessions: browserSessionDeps(() => authHeader(currentCredential()) ?? {}),
    me: () => me(),
    signedIn: () => currentCredential() !== null,
    changePassword: async (current, next) => {
      await changePassword({ kind: "password", password: current }, next);
    },
    watchPassword: (owed) => onPasswordOwed(owed),
    login: async (name, password) => {
      await login(name, password);
    },
    logout: () => logout(),
    forget: () => clearSession(),
    workspaces: async () => {
      const answer = await call<{ workspaces: Workspace[]; mayCreateWorkspace?: boolean }>("GET", "/workspaces");
      mayCreate = answer.mayCreateWorkspace !== false;
      return answer.workspaces;
    },
    mayCreateWorkspace: () => mayCreate,
    workspacePicture: async (w) => (await picture(w, { cache: "no-cache" })).blob(),
    putWorkspacePicture: async (w, image) => void (await picture(w, { method: "PUT", body: image, headers: { "content-type": "application/octet-stream" } })),
    removeWorkspacePicture: async (w) => void (await picture(w, { method: "DELETE" })),
    createWorkspace: (input) => call("POST", "/workspaces", input),
    patchWorkspace: (w, patch) => call("PATCH", ws(w), patch),
    pinWorkspace: (w, pinned) => call("PUT", `${ws(w)}/pin`, { pinned }),
    leaveWorkspace: (w) => call("POST", `${ws(w)}/leave`),
    deleteWorkspace: (w, name) => call("DELETE", ws(w), { name }),
    aboutMe: async () => (await call<{ about: string }>("GET", "/me/about")).about,
    setAboutMe: async (about) => void (await call("PUT", "/me/about", { about })),
    mySettings: () => call<MySettings>("GET", "/me/settings"),
    saveMySettings: (change) => call<MySettings>("PATCH", "/me/settings", change),
    soleOwned: async () => (await call<{ workspaces: { id: string; name: string }[] }>("GET", "/me/sole-owner")).workspaces,
    members: async (w) => (await call<{ members: Member[] }>("GET", `${ws(w)}/members`)).members,
    changeMember: (w, u, role, projects) => call("PATCH", `${ws(w)}/members/${enc(u)}`, { role, projects }),
    setGuestProjects: (w, u, projects) => call("PUT", `${ws(w)}/members/${enc(u)}/projects`, { projects }),
    removeMember: (w, u) => call("DELETE", `${ws(w)}/members/${enc(u)}`),
    invitations: async (w) => (await call<{ invitations: Invitation[] }>("GET", `${ws(w)}/invitations`)).invitations,
    invite: (w, email, role, projects) => call("POST", `${ws(w)}/invitations`, { email, role, projects }),
    withdrawInvitation: (w, id) => call("DELETE", `${ws(w)}/invitations/${enc(id)}`),
    myInvitations: async () => (await call<{ invitations: OwnInvitation[] }>("GET", "/invitations")).invitations,
    myInvitation: (id) => call("GET", `/invitations/${enc(id)}`),
    acceptInvitation: (id) => call("POST", `/invitations/${enc(id)}/accept`),
    declineInvitation: (id) => call("POST", `/invitations/${enc(id)}/decline`),
    links: async (w) => (await call<{ links: Link[] }>("GET", `${ws(w)}/links`)).links,
    createLink: (w, input) => call("POST", `${ws(w)}/links`, input),
    revokeShareLink: (w) => call("DELETE", `${ws(w)}/links`),
    showLink: (code) => call("GET", `/links/${enc(code)}`),
    joinByLink: (code) => call("POST", `/links/${enc(code)}/join`),
    projects: async (w) => (await call<{ projects: Project[] }>("GET", `${ws(w)}/projects`)).projects,
    createProject: (w, name, access, fields) => call("POST", `${ws(w)}/projects`, { ...fields, name, access }),
    archiveProject: (w, id, archived) => call("POST", `${ws(w)}/projects/${enc(id)}/${archived ? "archive" : "restore"}`, {}),
    deleteProject: (w, id, tasks) => call("DELETE", `${ws(w)}/projects/${enc(id)}${tasks === null ? "" : `?tasks=${tasks}`}`),
    patchProject: (w, id, patch) => call("PATCH", `${ws(w)}/projects/${enc(id)}`, patch),
    projectPeople: async (w, id) => (await call<{ people: Member[] }>("GET", `${ws(w)}/projects/${enc(id)}/people`)).people,
    projectPlaces: async (w, id) => (await call<{ places: ProjectPlace[] }>("GET", `${ws(w)}/projects/${enc(id)}/places`)).places,
    addPlace: (w, id, body) => call("POST", `${ws(w)}/projects/${enc(id)}/places`, body),
    changePlace: (w, id, place, body) => call("PATCH", `${ws(w)}/projects/${enc(id)}/places/${enc(place)}`, body),
    removePlace: (w, id, place) => call("DELETE", `${ws(w)}/projects/${enc(id)}/places/${enc(place)}`),
    addPeople: (w, id, people) => call("POST", `${ws(w)}/projects/${enc(id)}/people`, { people }),
    removePerson: (w, id, u) => call("DELETE", `${ws(w)}/projects/${enc(id)}/people/${enc(u)}`),
    privateProjects: async (w) => (await call<{ projects: PrivateProject[] }>("GET", `${ws(w)}/projects/private`)).projects,
    joinProject: (w, id) => call("POST", `${ws(w)}/projects/${enc(id)}/join`),
    archivedAgents: async (w) => (await call<{ agents: Agent[] }>("GET", `${ws(w)}/agents?archived=1`)).agents.filter((one) => one.archived).map(filledAgent),
    restoreAgent: (w, id, machineId) => call("POST", `${ws(w)}/agents/${enc(id)}/restore`, { machineId }),
    timeline: (w, t) => call("GET", `${ws(w)}/tasks/${enc(t)}/timeline`),
    comment: (w, t, input, key) => call("POST", `${ws(w)}/tasks/${enc(t)}/comments`, input, { "idempotency-key": key }),
    previewComment: (w, t, input) => call("POST", `${ws(w)}/tasks/${enc(t)}/comments/preview`, input),
    editComment: (w, c, input) => call("PATCH", `${ws(w)}/comments/${enc(c)}`, input),
    deleteComment: (w, c) => call("DELETE", `${ws(w)}/comments/${enc(c)}`),
    resolveComment: (w, c, resolved) => call(resolved ? "POST" : "DELETE", `${ws(w)}/comments/${enc(c)}/resolve`),
    pinComment: (w, c, pinned) => call(pinned ? "POST" : "DELETE", `${ws(w)}/comments/${enc(c)}/pin`),
    retryRun: (w, r, fresh) => call("POST", `${ws(w)}/runs/${enc(r)}/retry`, { fresh }),
    previewStarts: async (w, tasks) => (await call<{ starts: Start[] }>("POST", `${ws(w)}/tasks/preview`, { tasks })).starts,
    machines: async (w) => (await call<{ machines: Machine[] }>("GET", `${ws(w)}/machines`)).machines,
    ownMachines: async () => {
      const { machines, hidden } = await ownedAndShared();
      return [
        ...machines.filter((one) => one.owned === true).map((one) => ({ id: one.id, name: one.name, enrolled: one.enrolled, overLimit: one.overLimit === true })),
        ...hidden.map((one) => ({ id: one.id, name: one.name, enrolled: true, overLimit: false, hidden: true })),
      ];
    },
    addMachine: async (name) => {
      const made = await createMachine(name, { private: false });
      return { machineId: made.machine.id, code: made.enrollment.code, expiresAt: made.enrollment.expiresAt, address: made.controlPlaneUrl };
    },
    enrollMachine: async (id) => {
      const made = await mintEnrollment(id);
      return { machineId: id, code: made.code, expiresAt: made.expiresAt, address: made.controlPlaneUrl };
    },
    renameMachine: async (id, name) => {
      await renameMachine(id, name);
    },
    removeMachine: async (id) => {
      await revokeMachine(id);
    },
    forgetMachine: (id) => call("DELETE", `/machines/${enc(id)}`),
    kept: async (m) => (await call<{ copies: KeptFolder[] }>("GET", `/machines/${enc(m)}/kept`)).copies,
    removeKept: async (m, name) => (await call<{ copies: KeptFolder[] }>("DELETE", `/machines/${enc(m)}/kept/${enc(name)}`)).copies,
    renameHere: (id, name) => call("PATCH", `/machines/${enc(id)}`, { name }),
    agents: async (w) => {
      const answer = await call<{ agents: Agent[] } | Agent[]>("GET", `${ws(w)}/agents`);
      return (Array.isArray(answer) ? answer : answer.agents).map(filledAgent);
    },
    createAgent: (w, input) => call("POST", `${ws(w)}/agents`, input),
    tasks: async (w) => {
      const answer = await call<{ tasks: Task[]; seq: number }>("GET", `${ws(w)}/tasks`);
      return { ...answer, tasks: answer.tasks.map(filledTask) };
    },
    task: async (w, id) => filledTask(await call<Task & { runs: Run[] }>("GET", `${ws(w)}/tasks/${enc(id)}`)),
    createTask: async (w, input, key) => filledTask(await call<Task>("POST", `${ws(w)}/tasks`, input, key === undefined ? {} : { "idempotency-key": key })),
    patchTask: async (w, id, patch) => filledTask(await call<WrittenTask>("PATCH", `${ws(w)}/tasks/${enc(id)}`, patch)),
    moveTask: async (w, id, move) => filledTask(await call<WrittenTask>("POST", `${ws(w)}/tasks/${enc(id)}/move`, move)),
    deleteTask: (w, id) => call("DELETE", `${ws(w)}/tasks/${enc(id)}`),
    batchTasks: (w, input) => call("POST", `${ws(w)}/tasks/batch`, input),
    batchDelete: (w, ids, dryRun) => call("POST", `${ws(w)}/tasks/batch-delete`, { ids, dryRun }),
    processes: realProcesses,
    checkins: realCheckins(),
    statuses: async (w) => (await call<{ statuses: Status[] }>("GET", `${ws(w)}/statuses`)).statuses,
    createStatus: (w, input) => call("POST", `${ws(w)}/statuses`, input),
    patchStatus: (w, key, patch) => call("PATCH", `${ws(w)}/statuses/${enc(key)}`, patch),
    deleteStatus: (w, key) => call("DELETE", `${ws(w)}/statuses/${enc(key)}`),
    labels: async (w) => sortedLabels((await call<{ labels: Label[] }>("GET", `${ws(w)}/labels`)).labels),
    createLabel: (w, name, color) => call("POST", `${ws(w)}/labels`, { name, color }),
    patchLabel: (w, id, patch) => call("PATCH", `${ws(w)}/labels/${enc(id)}`, patch),
    deleteLabel: (w, id) => call("DELETE", `${ws(w)}/labels/${enc(id)}`),
    labelTasks: async (w, id) => (await call<{ count: number }>("GET", `${ws(w)}/labels/${enc(id)}/count`)).count,
    properties: async (w) => (await call<{ properties: TeamProperty[] }>("GET", `${ws(w)}/properties`)).properties,
    createProperty: (w, input) => call("POST", `${ws(w)}/properties`, input),
    patchProperty: (w, id, patch) => call("PATCH", `${ws(w)}/properties/${enc(id)}`, patch),
    deleteProperty: (w, id) => call("DELETE", `${ws(w)}/properties/${enc(id)}`),
    search: async (w, { q, offset }, signal) => {
      const answer = await call<{ tasks: Found[]; more: boolean }>("GET", `${ws(w)}/search?q=${enc(q)}&closed=1&offset=${offset}`, undefined, {}, signal);
      return { more: answer.more, tasks: answer.tasks.map((one) => ({ ...one, task: filledTask(one.task) })) };
    },
    run: (w, id) => call("GET", `${ws(w)}/runs/${enc(id)}`),
    runEvents: (w, id, after) => call("GET", `${ws(w)}/runs/${enc(id)}/events?after=${after}`),
    cancelRun: (w, id) => call("POST", `${ws(w)}/runs/${enc(id)}/cancel`),
    health: () => call("GET", "/health"),
    workspaceTicket: async (w) => (await call<{ ticket: string }>("POST", `${ws(w)}/tickets`, {})).ticket,
    machineTicket: async (machineId, path) => {
      const { token } = await mintToken(machineId);
      return (await call<{ ticket: string }>("POST", `/machines/${enc(machineId)}/tickets`, { machineToken: token, path })).ticket;
    },
    uploadFile: (w, file, name, onProgress, signal) => upload(`${ws(w)}/files?name=${enc(name)}`, file, onProgress, signal),
    file: async (w, id) => {
      const file = readFile(await call("GET", `${ws(w)}/files/${enc(id)}`));
      if (file === null) throw new ApiError(200, "bad_response", "The team server sent an unreadable answer");
      return file;
    },
    taskFiles: async (w, t) => readFiles((await call<{ files: unknown }>("GET", `${ws(w)}/tasks/${enc(t)}/files`)).files),
    attachFiles: async (w, t, fileIds) => readFiles((await call<{ files: unknown }>("POST", `${ws(w)}/tasks/${enc(t)}/files`, { fileIds })).files),
    deleteFile: (w, id) => call("DELETE", `${ws(w)}/files/${enc(id)}`),
    fileTicket: (w, id) => call("POST", `${ws(w)}/files/${enc(id)}/ticket`, {}),
    contentUrl: (w, id, ticket, download) => `/team/v1${ws(w)}/files/${enc(id)}/content?ticket=${enc(ticket)}${download ? "&download=1" : ""}`,
    inbox: async (w) => (await call<{ rows: InboxRow[] }>("GET", `${ws(w)}/inbox`)).rows.map(filledRow),
    snoozedInbox: async (w) => (await call<{ rows: InboxRow[] }>("GET", `${ws(w)}/inbox/snoozed`)).rows.map(filledRow),
    archivedInbox: async (w, limit, cursor, filter) => {
      const page = await call<{ rows: InboxRow[]; next: string | null }>("GET", `${ws(w)}/inbox/archived?limit=${limit}${cursor === null ? "" : `&cursor=${enc(cursor)}`}${filter === undefined ? "" : filterQuery(filter)}`);
      return { ...page, rows: page.rows.map(filledRow) };
    },
    inboxRow: (w, t, action) => call("POST", `${ws(w)}/inbox/${enc(t)}/${action}`, {}),
    inboxAll: (w, action) => call("POST", `${ws(w)}/inbox/${action}`, {}),
    removeRow: (w, t, archived) => call("DELETE", `${ws(w)}/inbox/${enc(t)}${archived ? "?archived=1" : ""}`),
    snooze: (w, t, until) => call("POST", `${ws(w)}/inbox/${enc(t)}/snooze`, { until }),
    unsnooze: (w, t, read) => call("POST", `${ws(w)}/inbox/${enc(t)}/unsnooze${read ? "?read=1" : ""}`, {}),
    readTask: (w, t) => call("POST", `${ws(w)}/tasks/${enc(t)}/read`, {}),
    unreadTasks: async (w) => (await call<{ taskIds: string[] }>("GET", `${ws(w)}/unread`)).taskIds,
    inboxSummary: async () => (await call<{ workspaces: { id: string; unread: number }[] }>("GET", "/inbox/summary")).workspaces,
    subscribers: async (w, t) => (await call<{ subscribers: Follower[] }>("GET", `${ws(w)}/tasks/${enc(t)}/subscribers`)).subscribers,
    changeSubscription: (w, t, what, userId) => call("POST", `${ws(w)}/tasks/${enc(t)}/${what}`, { ...(userId !== undefined && { userId }) }),
    preferences: (w) => call("GET", `${ws(w)}/preferences`),
    patchPreferences: (w, patch) => call("PATCH", `${ws(w)}/preferences`, patch),
    quickTask: async (w, input) => void (await call("POST", `${ws(w)}/quick-tasks`, input)),
    reassignRun: (w, r, agentId) => call("POST", `${ws(w)}/runs/${enc(r)}/reassign`, { agentId }),
    clearLog: (w, r) => call("DELETE", `${ws(w)}/runs/${enc(r)}/events`),
    projectFolders: async (w) => (await call<{ folders: ProjectFolder[] }>("GET", `${ws(w)}/project-folders`)).folders,
    createProjectFolder: (w, name, parentId) => call("POST", `${ws(w)}/project-folders`, { name, parentId }),
    renameProjectFolder: (w, id, name) => call("PATCH", `${ws(w)}/project-folders/${enc(id)}`, { name }),
    moveProjectFolder: (w, id, parentId) => call("POST", `${ws(w)}/project-folders/${enc(id)}/move`, { parentId }),
    deleteProjectFolder: (w, id) => call("DELETE", `${ws(w)}/project-folders/${enc(id)}`),
    fileProject: (w, projectId, folderId) => call("POST", `${ws(w)}/project-folders/file`, { projectId, folderId }),
    followProject: (w, p, following) => call(following ? "PUT" : "DELETE", `${ws(w)}/projects/${enc(p)}/follow`),
    projectActivity: (w, p, cursor) => call("GET", `${ws(w)}/projects/${enc(p)}/activity${cursor === null ? "" : `?cursor=${enc(cursor)}`}`),
    react: async (w, target, emoji, given) => {
      const at = "taskId" in target ? `${ws(w)}/tasks/${enc(target.taskId)}/reactions` : `${ws(w)}/comments/${enc(target.commentId)}/reactions`;
      const answer = given ? await call<{ reactions: Reaction[] }>("POST", at, { emoji }) : await call<{ reactions: Reaction[] }>("DELETE", `${at}?emoji=${enc(emoji)}`);
      return answer.reactions;
    },
    answerComment: async (w, c, body) => void (await call("POST", `${ws(w)}/comments/${enc(c)}/answer`, body)),
    dismissComment: async (w, c) => void (await call("POST", `${ws(w)}/comments/${enc(c)}/dismiss`, {})),
    subtaskOfComment: async (w, c, input) => filledTask(await call<Task>("POST", `${ws(w)}/comments/${enc(c)}/task`, input)),
    subscribe: (w, after, listener) => follow(feedDeps(client, w), after, listener),
  };
  return client;
}
