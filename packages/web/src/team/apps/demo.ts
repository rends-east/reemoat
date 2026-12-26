import { ApiError } from "../../http";
import type { InboxRow } from "../types";
import type { AppsApi } from "./api";
import { APP_CLASSES, type Account, type AccountScope, type App, type AppCall, type AppLevel, type AppLink, type AppRules } from "./types";

interface Link {
  serverId: string;
  scope: AccountScope;
  level: AppLevel;
  enabled: boolean;
  accepted: number | null;
}

interface Request {
  requestId: string;
  agentId: string;
  agent: string;
  serverId: string;
  scope: AccountScope;
  note: string;
}

const HOUR = 3_600_000;
const open = (): AppRules => Object.fromEntries(APP_CLASSES.map((one) => [one, "allow"])) as AppRules;

/** The stand-in's apps: signing in goes straight back to the page, and no token is anywhere. */
export function demoApps({ me, owns, changed, inbox }: {
  me: string;
  owns: (agentId: string) => boolean;
  changed: (serverId: string) => void;
  inbox: () => void;
}): { api: AppsApi; rows(): InboxRow[] } {
  let serial = 0;
  const apps = new Map<string, App>([
    ["srv_issues", { id: "srv_issues", name: "issues", kind: "app", content: 1, agents: 0, url: "https://issues.example.com/mcp", clientId: null, clientSecretSet: false }],
    ["srv_calendar", { id: "srv_calendar", name: "calendar", kind: "app", content: 1, agents: 0, url: "https://calendar.example.com/mcp", clientId: "reemoat-team", clientSecretSet: true }],
  ]);
  const accounts: Account[] = [
    { id: "acct_issues", serverId: "srv_issues", scope: "personal", userId: me, state: "active", connectedAt: Date.now() - 50 * HOUR, agents: [], rules: { ...open(), delete: "block" } },
    { id: "acct_cal_team", serverId: "srv_calendar", scope: "team", userId: null, state: "expired", connectedAt: Date.now() - 400 * HOUR, agents: [], rules: open() },
  ];
  const links = new Map<string, Link[]>([["g_builder", [{ serverId: "srv_issues", scope: "personal", level: "write", enabled: true, accepted: 1 }]]]);
  const calls: (AppCall & { accountId: string; taskId: string })[] = Array.from({ length: 60 }, (_, at) => ({
    accountId: "acct_issues", taskId: "t_demo03", agentId: "g_builder", runId: "r_fail3", server: "issues", tool: at % 3 === 0 ? "create_issue" : at % 7 === 0 ? "delete_issue" : "list_issues",
    class: at % 3 === 0 ? "write" : at % 7 === 0 ? "delete" : "read", outcome: at % 3 !== 0 && at % 7 === 0 ? "blocked" : "ok", at: Date.now() - (at + 1) * HOUR,
  }));
  let requests: Request[] = [
    { requestId: "areq_1", agentId: "g_courier", agent: "Courier", serverId: "srv_issues", scope: "personal", note: "I need to file what the mail asks for." },
    { requestId: "areq_2", agentId: "g_builder", agent: "Builder", serverId: "srv_calendar", scope: "personal", note: "" },
  ];

  const app = (id: string): App => {
    const found = apps.get(id);
    if (found === undefined) throw new ApiError(404, "not_found", "No such app");
    return found;
  };
  const account = (id: string): Account => {
    const found = accounts.find((one) => one.id === id);
    if (found === undefined) throw new ApiError(404, "not_found", "No such account");
    return found;
  };
  const counted = (one: App): App => ({ ...one, agents: [...links.values()].filter((list) => list.some((link) => link.serverId === one.id)).length });
  const answered = (wanted: (one: Request) => boolean): void => {
    const gone = requests.filter(wanted);
    requests = requests.filter((one) => !wanted(one));
    if (gone.length > 0) inbox();
  };
  const linkOf = (agentId: string, link: Link): AppLink => {
    const server = app(link.serverId);
    const state = !link.enabled ? "disabled" : link.accepted === null ? "pending" : link.accepted === server.content ? "active" : "changed";
    return { agentId, serverId: server.id, name: server.name, enabled: link.enabled, state, content: server.content, accepted: link.accepted, scope: link.scope, level: link.level };
  };
  const taken = (name: string | undefined, but: string): void => {
    if (name !== undefined && [...apps.values()].some((one) => one.id !== but && one.name.toLowerCase() === name.toLowerCase())) throw new ApiError(409, "name_taken", "another server here has that name");
  };

  const api: AppsApi = {
    list: async () => [...apps.values()].sort((a, b) => a.name.localeCompare(b.name)).map(counted),
    create: async (_w, body) => {
      taken(body.name, "");
      const made: App = { id: `srv_app${(serial += 1)}`, name: body.name!, kind: "app", content: 1, agents: 0, url: body.url!, clientId: body.clientId ?? null, clientSecretSet: body.clientSecret !== undefined };
      apps.set(made.id, made);
      changed(made.id);
      return counted(made);
    },
    patch: async (_w, id, { clientSecret, ...body }) => {
      taken(body.name, id);
      const held = app(id);
      Object.assign(held, body, clientSecret === undefined ? {} : { clientSecretSet: true });
      if (body.url !== undefined || body.clientId !== undefined || clientSecret !== undefined) held.content += 1;
      if (body.url !== undefined) for (const one of accounts) if (one.serverId === id && one.state === "active") one.state = "expired";
      changed(id);
      return counted(held);
    },
    remove: async (_w, id) => {
      app(id);
      apps.delete(id);
      for (let at = accounts.length - 1; at >= 0; at -= 1) if (accounts[at]!.serverId === id) accounts.splice(at, 1);
      for (const [agentId, list] of links) links.set(agentId, list.filter((one) => one.serverId !== id));
      answered((one) => one.serverId === id);
      changed(id);
    },
    accounts: async () => structuredClone(accounts),
    begin: async (_w, s, scope) => {
      app(s);
      const signinId = `asn_demo:${s}:${scope}`;
      const { pathname, search } = window.location;
      const query = new URLSearchParams(search);
      // A query that differs makes the browser load the page again, as a real sign-in would.
      query.set("back", String(Date.now()));
      return { signinId, url: `${pathname}?${query}#/oauth?state=demo&code=demo` };
    },
    finish: async (_w, signinId) => {
      const [, serverId = "", scope = ""] = signinId.split(":");
      app(serverId);
      const wide: AccountScope = scope === "team" ? "team" : "personal";
      let held = accounts.find((one) => one.serverId === serverId && one.scope === wide);
      if (held === undefined) {
        held = { id: `acct_demo${(serial += 1)}`, serverId, scope: wide, userId: wide === "team" ? null : me, state: "active", connectedAt: Date.now(), agents: [], rules: open() };
        accounts.push(held);
      }
      Object.assign(held, { state: "active", connectedAt: Date.now() });
      answered((one) => one.serverId === serverId && one.scope === wide);
      changed(serverId);
      return structuredClone(held);
    },
    disconnect: async (_w, c) => {
      const held = account(c);
      Object.assign(held, { state: "revoked", agents: [] });
      changed(held.serverId);
    },
    rules: async (_w, c, rules) => {
      const held = account(c);
      held.rules = { ...held.rules!, ...rules };
      changed(held.serverId);
      return structuredClone(held);
    },
    allow: async (_w, c, a, on) => {
      const held = account(c);
      held.agents = [...(held.agents ?? []).filter((one) => one !== a), ...(on ? [a] : [])];
      if (on) answered((one) => one.serverId === held.serverId && one.agentId === a);
      changed(held.serverId);
    },
    calls: async (_w, c, limit, offset) => calls.filter((one) => one.accountId === c).slice(offset, offset + limit),
    taskCalls: async (_w, t) => calls.filter((one) => one.taskId === t),
    taskRequests: async (_w, t) =>
      t !== "t_demo03" ? [] : requests.filter((one) => one.agentId === "g_builder").map((one) => ({ id: one.requestId, serverId: one.serverId, server: app(one.serverId).name, agentId: one.agentId, initiator: me, scope: one.scope, note: one.note, state: "pending", reason: null })),
    reject: async (_w, q) => {
      if (!requests.some((one) => one.requestId === q)) throw new ApiError(409, "request_resolved", "that request is no longer waiting");
      answered((one) => one.requestId === q);
    },
    links: async (_w, a) => (links.get(a) ?? []).map((link) => linkOf(a, link)),
    put: async (_w, a, s, wanted) => {
      let link = links.get(a)?.find((one) => one.serverId === s);
      if (link === undefined) {
        link = { serverId: s, scope: "personal", level: "write", enabled: true, accepted: owns(a) ? app(s).content : null };
        links.set(a, [...(links.get(a) ?? []), link]);
      }
      const wider = (wanted.scope !== undefined && wanted.scope !== link.scope) || (wanted.level === "write" && link.level === "read");
      Object.assign(link, wanted);
      if (wider && !owns(a)) link.accepted = null;
      changed(s);
      return linkOf(a, link);
    },
  };

  return {
    api,
    rows: () =>
      requests.map((one, at): InboxRow => ({
        taskId: one.agentId, agentId: one.agentId, key: "", title: one.agent, unread: true, kind: "app_request", level: "action_required", actor: { type: "agent", id: one.agentId },
        at: Date.now() - (at + 1) * 60_000, commentId: null, runId: null, excerpt: null, snoozedUntil: null, archivedAt: null, target: {},
        details: { title: one.agent, requestId: one.requestId, serverId: one.serverId, server: app(one.serverId).name, scope: one.scope, note: one.note },
      })),
  };
}
