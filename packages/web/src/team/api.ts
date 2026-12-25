import { authHeader, clearSession, currentCredential, login, logout, me, mintToken } from "../cp";
import { fileRefusal, readFile, readFiles } from "./files";
import { follow, type FeedDeps, type FeedListener, type FeedSocket } from "./feed";
import { ApiError } from "../http";
import type {
  Access, Agent, Chat, Comment, FolderMode, Invitation, Joined, Link, Machine, Member, Notice, Outcome, OwnInvitation, PrivateProject, Project, PublicLink, Role, Run, RunEvent, Start, Task, TaskStatus, TeamFile, TimelineEntry, Workspace,
} from "./types";

export interface NewTaskInput {
  title: string;
  description?: string;
  status?: TaskStatus;
  agentId?: string;
  projectId?: string;
  parentId?: string;
  /** The writer's drafts, attached before anything starts. */
  fileIds?: string[];
  /** False makes the change without the run it would start. */
  start?: boolean;
}

export type TaskPatch = Partial<{ title: string; description: string; status: TaskStatus; agentId: string | null; projectId: string | null; start: boolean }>;

export interface NewComment {
  text: string;
  parentId?: string;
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
  cwd: string;
  instructions?: string;
  mode?: FolderMode;
  maxRuns?: number;
}

/** What the contract has no API for yet; absent against a real server. */
export interface Extras {
  me: string;
  chats(): Chat[];
  notices(): Notice[];
  newChat(agentId: string): string;
  send(chatId: string, text: string): void;
  stop(chatId: string): void;
  read(chatId: string): void;
  onChange(listener: () => void): () => void;
}

export interface Person {
  id: string;
  name: string;
}

export interface NewWorkspaceInput {
  name: string;
  slug?: string;
  prefix?: string;
}

export type WorkspacePatch = Partial<{ name: string; description: string; context: string; prefix: string; chainLimit: number }>;
export type ProjectPatch = Partial<{ name: string; access: Access; people: string[] }>;

export interface NewLinkInput {
  role: Role;
  hours?: number;
  uses?: number;
}

export interface TeamClient {
  extras: Extras | null;
  me(): Promise<Person>;
  signedIn(): boolean;
  login(name: string, password: string): Promise<void>;
  logout(): Promise<void>;
  /** Drops a credential a server has refused. */
  forget(): void;
  workspaces(): Promise<Workspace[]>;
  createWorkspace(input: NewWorkspaceInput): Promise<Workspace>;
  patchWorkspace(w: string, patch: WorkspacePatch): Promise<void>;
  pinWorkspace(w: string, pinned: boolean): Promise<void>;
  leaveWorkspace(w: string): Promise<void>;
  deleteWorkspace(w: string, name: string): Promise<void>;
  members(w: string): Promise<Member[]>;
  changeMember(w: string, userId: string, role: Role, projects?: string[]): Promise<void>;
  setGuestProjects(w: string, userId: string, projects: string[]): Promise<void>;
  removeMember(w: string, userId: string): Promise<void>;
  invitations(w: string): Promise<Invitation[]>;
  invite(w: string, email: string, role: Role, projects?: string[]): Promise<Invitation>;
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
  createProject(w: string, name: string, access: Access): Promise<Project>;
  patchProject(w: string, id: string, patch: ProjectPatch): Promise<Project>;
  projectPeople(w: string, id: string): Promise<Member[]>;
  addPeople(w: string, id: string, people: string[]): Promise<void>;
  removePerson(w: string, id: string, userId: string): Promise<void>;
  privateProjects(w: string): Promise<PrivateProject[]>;
  joinProject(w: string, id: string): Promise<Project>;
  archivedAgents(w: string): Promise<Agent[]>;
  restoreAgent(w: string, id: string, machineId: string): Promise<Agent>;
  setMaxRuns(w: string, agentId: string, maxRuns: number): Promise<Agent>;
  timeline(w: string, taskId: string): Promise<{ entries: TimelineEntry[]; truncated: { comments: boolean; events: boolean } }>;
  /** `key` makes a repeat answer the first comment and start nothing. */
  comment(w: string, taskId: string, input: NewComment, key: string): Promise<{ comment: Comment; outcomes: Outcome[] }>;
  previewComment(w: string, taskId: string, input: { text: string; parentId?: string; commentId?: string }): Promise<CommentPreview>;
  editComment(w: string, id: string, input: CommentEdit): Promise<{ comment: Comment; outcomes: Outcome[] }>;
  deleteComment(w: string, id: string): Promise<void>;
  resolveComment(w: string, id: string, resolved: boolean): Promise<Comment>;
  retryRun(w: string, runId: string, fresh: boolean): Promise<Run>;
  previewStarts(w: string, tasks: { taskId?: string; status?: TaskStatus; agentId?: string | null }[]): Promise<Start[]>;
  machines(w: string): Promise<Machine[]>;
  agents(w: string): Promise<Agent[]>;
  createAgent(w: string, input: NewAgentInput): Promise<Agent>;
  tasks(w: string): Promise<{ tasks: Task[]; seq: number }>;
  task(w: string, id: string): Promise<Task & { runs: Run[] }>;
  createTask(w: string, input: NewTaskInput): Promise<Task>;
  patchTask(w: string, id: string, patch: TaskPatch): Promise<Task>;
  run(w: string, id: string): Promise<Run>;
  runEvents(w: string, id: string, after: number): Promise<{ events: RunEvent[]; last: number }>;
  cancelRun(w: string, id: string): Promise<Run>;
  workspaceTicket(w: string): Promise<string>;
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
  /** Stays caught up across breaks; the returned call ends it. */
  subscribe(w: string, after: number, listener: FeedListener): () => void;
}

const enc = encodeURIComponent;

async function call<T>(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<T> {
  const headers: Record<string, string> = { ...authHeader(currentCredential()), ...extra };
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`/team/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (response.status === 204) return undefined as T;
  const parsed = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
  if (!response.ok) {
    throw new ApiError(response.status, parsed?.error?.code ?? `http_${response.status}`, parsed?.error?.message ?? `HTTP ${response.status}`);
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
    later: (run, ms) => {
      const timer = window.setTimeout(run, ms);
      return () => window.clearTimeout(timer);
    },
  };
}

/** A guest is told an agent's name and id alone. */
export const filledAgent = (agent: Partial<Agent> & { id: string; name: string }): Agent => ({
  machineId: "", harness: "", cwd: "", instructions: "", online: true, busy: false, ...agent,
});

export function createRealClient(): TeamClient {
  const ws = (w: string): string => `/workspaces/${enc(w)}`;
  const client: TeamClient = {
    extras: null,
    me: () => me(),
    signedIn: () => currentCredential() !== null,
    login: async (name, password) => {
      await login(name, password);
    },
    logout: () => logout(),
    forget: () => clearSession(),
    workspaces: async () => (await call<{ workspaces: Workspace[] }>("GET", "/workspaces")).workspaces,
    createWorkspace: (input) => call("POST", "/workspaces", input),
    patchWorkspace: (w, patch) => call("PATCH", ws(w), patch),
    pinWorkspace: (w, pinned) => call("PUT", `${ws(w)}/pin`, { pinned }),
    leaveWorkspace: (w) => call("POST", `${ws(w)}/leave`),
    deleteWorkspace: (w, name) => call("DELETE", ws(w), { name }),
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
    createProject: (w, name, access) => call("POST", `${ws(w)}/projects`, { name, access }),
    patchProject: (w, id, patch) => call("PATCH", `${ws(w)}/projects/${enc(id)}`, patch),
    projectPeople: async (w, id) => (await call<{ people: Member[] }>("GET", `${ws(w)}/projects/${enc(id)}/people`)).people,
    addPeople: (w, id, people) => call("POST", `${ws(w)}/projects/${enc(id)}/people`, { people }),
    removePerson: (w, id, u) => call("DELETE", `${ws(w)}/projects/${enc(id)}/people/${enc(u)}`),
    privateProjects: async (w) => (await call<{ projects: PrivateProject[] }>("GET", `${ws(w)}/projects/private`)).projects,
    joinProject: (w, id) => call("POST", `${ws(w)}/projects/${enc(id)}/join`),
    archivedAgents: async (w) => (await call<{ agents: Agent[] }>("GET", `${ws(w)}/agents?archived=1`)).agents.filter((one) => one.archived).map(filledAgent),
    restoreAgent: (w, id, machineId) => call("POST", `${ws(w)}/agents/${enc(id)}/restore`, { machineId }),
    setMaxRuns: (w, id, maxRuns) => call("PATCH", `${ws(w)}/agents/${enc(id)}`, { maxRuns }),
    timeline: (w, t) => call("GET", `${ws(w)}/tasks/${enc(t)}/timeline`),
    comment: (w, t, input, key) => call("POST", `${ws(w)}/tasks/${enc(t)}/comments`, input, { "idempotency-key": key }),
    previewComment: (w, t, input) => call("POST", `${ws(w)}/tasks/${enc(t)}/comments/preview`, input),
    editComment: (w, c, input) => call("PATCH", `${ws(w)}/comments/${enc(c)}`, input),
    deleteComment: (w, c) => call("DELETE", `${ws(w)}/comments/${enc(c)}`),
    resolveComment: (w, c, resolved) => call(resolved ? "POST" : "DELETE", `${ws(w)}/comments/${enc(c)}/resolve`),
    retryRun: (w, r, fresh) => call("POST", `${ws(w)}/runs/${enc(r)}/retry`, { fresh }),
    previewStarts: async (w, tasks) => (await call<{ starts: Start[] }>("POST", `${ws(w)}/tasks/preview`, { tasks })).starts,
    machines: async (w) => (await call<{ machines: Machine[] }>("GET", `${ws(w)}/machines`)).machines,
    agents: async (w) => {
      const answer = await call<{ agents: Agent[] } | Agent[]>("GET", `${ws(w)}/agents`);
      return (Array.isArray(answer) ? answer : answer.agents).map(filledAgent);
    },
    createAgent: (w, input) => call("POST", `${ws(w)}/agents`, input),
    tasks: (w) => call("GET", `${ws(w)}/tasks`),
    task: (w, id) => call("GET", `${ws(w)}/tasks/${enc(id)}`),
    createTask: (w, { parentId: _demoOnly, ...input }) => call("POST", `${ws(w)}/tasks`, input),
    patchTask: (w, id, patch) => call("PATCH", `${ws(w)}/tasks/${enc(id)}`, patch),
    run: (w, id) => call("GET", `${ws(w)}/runs/${enc(id)}`),
    runEvents: (w, id, after) => call("GET", `${ws(w)}/runs/${enc(id)}/events?after=${after}`),
    cancelRun: (w, id) => call("POST", `${ws(w)}/runs/${enc(id)}/cancel`),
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
    subscribe: (w, after, listener) => follow(feedDeps(client, w), after, listener),
  };
  return client;
}
