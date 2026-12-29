import { useSyncExternalStore } from "react";

export type Section = "work" | "docs" | "team" | "chat" | "automations" | "settings";

export interface Route {
  /** The workspace the address names; null until one is put in it. */
  slug: string | null;
  section: Section;
  /** Under work: "" is the board and "task" one task; anything else is a page of its own. */
  page: string;
  id: string | null;
  /** The fourth part of an address under work: a session's id after its machine's. */
  sub?: string;
  /** A page that stands outside any workspace. */
  outside: { kind: "invite" | "join"; code: string } | null;
}

const SECTIONS: readonly Section[] = ["work", "docs", "team", "chat", "automations", "settings"];

/** Where an address of an earlier layout leads now; any other is answered as it came. */
export function moved(path: string): string {
  return path
    .replace(/^((?:w\/[^/]+\/)?)settings\/account(?=$|\/)/, "$1settings/profile")
    .replace(/^((?:w\/[^/]+\/)?)settings\/server(?=$|\/)/, "$1settings/people")
    .replace(/^((?:w\/[^/]+\/)?)team\/tools(?=$|\/)/, "$1settings/mcp")
    .replace(/^((?:w\/[^/]+\/)?)team\/processes(?=$|\/)/, "$1settings/processes");
}

export function parseRoute(hash: string): Route {
  let parts = moved(hash.replace(/^#\/?/, "")).split("/");
  let slug: string | null = null;
  let outside: Route["outside"] = null;
  const [head = "", value = ""] = parts;
  if ((head === "invite" || head === "join") && value !== "") outside = { kind: head, code: value };
  if (head === "w" && value !== "") {
    slug = value;
    parts = parts.slice(2);
  }
  const [first = "", second = "", third = "", ...rest] = parts;
  const fourth = rest.join("/");
  const section = SECTIONS.find((one) => one === first) ?? "work";
  if (section === "chat") return { slug, section, page: "", id: second || null, outside, ...(third !== "" && { sub: third }) };
  return { slug, section, page: outside === null ? second : "", id: third || null, outside, ...(fourth !== "" && { sub: fourth }) };
}

/** What the fourth part of the new-agent address says. */
export function newAgentFrom(sub: string | undefined): { on?: string; copy?: string; chat?: string; squad?: string } {
  if (sub === undefined) return {};
  if (sub.startsWith("ai/") && sub.length > 3) return { chat: sub.slice(3) };
  if (sub.startsWith("on-") && sub.length > 3) return { on: sub.slice(3) };
  if (sub.startsWith("copy-") && sub.length > 5) return { copy: sub.slice(5) };
  if (sub.startsWith("squad-") && sub.length > 6) return { squad: sub.slice(6) };
  return {};
}

let current: string | null = null;

/** The address of the open workspace, which every link inside it carries. */
export function nameAddresses(slug: string | null): void {
  current = slug;
}

export const at = (path: string, slug: string | null = current): string => (slug === null ? `#/${path}` : `#/w/${slug}/${path}`);

/** To another address in place of this one, which "back" then skips. */
export function redirect(hash: string): void {
  window.history.replaceState(null, "", hash);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

export const href = {
  get board(): string {
    return at("work");
  },
  task: (id: string): string => at(`work/task/${id}`),
  project: (id: string): string => at(`work/projects/${id}`),
  projectActivity: (id: string): string => at(`work/projects/${id}/activity`),
  agent: (id: string): string => at(`team/agents/${id}`),
  /** The maker of an agent; `on` names a machine to start on, `copy` an agent to start from, `squad` one the new agent joins. */
  newAgent: (from: { on?: string; copy?: string; squad?: string } = {}): string =>
    at(from.copy !== undefined ? `team/agents/new/copy-${from.copy}` : from.on !== undefined ? `team/agents/new/on-${from.on}` : from.squad !== undefined ? `team/agents/new/squad-${from.squad}` : "team/agents/new"),
  /** The conversation that writes an agent. */
  builder: (session: string): string => at(`team/agents/new/ai/${session}`),
  machine: (id: string): string => at(`team/machines/${id}`),
  /** The machines page with the dialog that adds one already open. */
  get addMachine(): string {
    return at("team/runtimes/new");
  },
  analytics: (machineId?: string): string => at(machineId === undefined ? "team/analytics" : `team/analytics/${machineId}`),
  squad: (id: string): string => at(`team/squads/${id}`),
  person: (id: string): string => at(`team/people/${id}`),
  /** A section of the settings, and the tab or item inside it. */
  setting: (section: string, tab?: string, row?: string): string => at(["settings", section, tab, row].filter((one) => one !== undefined).join("/")),
  get account(): string {
    return at("settings/profile");
  },
  get server(): string {
    return at("settings/people");
  },
  get processes(): string {
    return at("settings/processes");
  },
  process: (id: string): string => at(`settings/processes/${id}`),
  skill: (id: string): string => at(`team/skills/${id}`),
  tool: (id: string): string => at(`settings/mcp/${id}`),
  get apps(): string {
    return at("team/apps");
  },
  app: (id: string): string => at(`team/apps/${id}`),
  appAccount: (serverId: string, accountId: string): string => at(`team/apps/${serverId}/${accountId}`),
  /** The tab of an agent where something waits to be accepted. */
  agentWaiting: (id: string): string => at(`team/agents/${id}/waiting`),
  /** A section of an agent's settings; none is its overview's own address. */
  agentSection: (id: string, section: string): string => at(`team/agents/${id}/${section}`),
  projectTasks: (id: string): string => at(`work/of/${id}`),
  view: (id: string): string => at(`work/views/${id}`),
  mine: (tab?: string): string => at(tab === undefined ? "work/mine" : `work/mine/${tab}`),
  session: (machineId: string, sessionId: string): string => at(`work/session/${machineId}/${sessionId}`),
  section: (section: Section): string => at(section),
  page: (section: Section, page: string): string => at(page === "" ? section : `${section}/${page}`),
  chat: (id: string, messageId?: string): string => at(messageId === undefined ? `chat/${id}` : `chat/${id}/${messageId}`),
  /** A chat with this agent that nothing is sent in yet. */
  newChat: (agentId: string): string => at(`chat/new/${agentId}`),
  autopilot: (id: string): string => at(`automations/a/${id}`),
  doc: (id: string): string => at(`docs/d/${id}`),
  docHistory: (id: string, version?: number): string => at(version === undefined ? `docs/d/${id}/history` : `docs/d/${id}/history/${version}`),
  docFolder: (id: string): string => at(`docs/f/${id}`),
  workspace: (slug: string): string => at("work", slug),
  invite: (id: string): string => `#/invite/${id}`,
  join: (code: string): string => `#/join/${code}`,
};

/** A link to hand to somebody else, on this page's own origin. */
export const shareable = (hash: string): string => `${window.location.origin}${window.location.pathname}${window.location.search}${hash}`;

export function go(to: string): void {
  window.location.hash = to;
}

function subscribe(listener: () => void): () => void {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

export function useRoute(): Route {
  return parseRoute(useSyncExternalStore(subscribe, () => window.location.hash));
}
