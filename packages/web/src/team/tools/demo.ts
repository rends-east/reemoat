import { ApiError } from "../../http";
import type { ToolApi } from "./api";
import type { Server, ServerBody, ServerLink } from "./types";

interface Link {
  serverId: string;
  enabled: boolean;
  accepted: number | null;
}

/** The stand-in's tool servers: names of values only, as the server would answer them. */
export function demoTools({ owns, publish }: {
  owns: (agentId: string) => boolean;
  publish: (event: { kind: "server.changed" | "server.deleted"; data: { id: string } } | { kind: "extensions.changed"; data: { agentId: string } }) => void;
}): ToolApi {
  let serial = 0;
  const servers = new Map<string, Server>();
  const links = new Map<string, Link[]>();
  const add = (server: Omit<Server, "agents">): Server => {
    servers.set(server.id, { ...server, agents: 0 });
    return servers.get(server.id)!;
  };
  add({ id: "srv_docs", name: "docs-search", kind: "remote", agentId: null, content: 1, url: "https://docs.example.com/mcp", headerKeys: ["Authorization"] });
  add({ id: "srv_db", name: "postgres", kind: "command", agentId: null, content: 2, command: "npx", args: ["-y", "postgres-tools", "--read-only"], envKeys: ["DATABASE_URL"] });
  add({ id: "srv_browser", name: "browser", kind: "command", agentId: null, content: 1, command: "browser-tools", args: [], envKeys: [] });
  add({ id: "srv_notes", name: "notes", kind: "command", agentId: "g_builder", content: 1, command: "/usr/local/bin/notes", args: ["serve", "--dir", "/srv/notes"], envKeys: [] });
  links.set("g_builder", [
    { serverId: "srv_db", enabled: true, accepted: 1 },
    { serverId: "srv_notes", enabled: true, accepted: 1 },
  ]);
  links.set("g_reviewer", [{ serverId: "srv_docs", enabled: true, accepted: null }]);

  const held = (id: string): Server => {
    const found = servers.get(id);
    if (found === undefined) throw new ApiError(404, "not_found", "No such server");
    return found;
  };
  const counted = (server: Server): Server => structuredClone({ ...server, agents: [...links.values()].filter((list) => list.some((one) => one.serverId === server.id)).length });
  const check = (body: ServerBody, agentId: string | null, but: string): void => {
    if (body.name !== undefined && [...servers.values()].some((one) => one.id !== but && one.agentId === agentId && one.name.toLowerCase() === body.name!.toLowerCase())) {
      throw new ApiError(409, "name_taken", "another server here has that name");
    }
    if (body.url !== undefined && !/^https:\/\/(?!localhost|127\.|10\.|192\.168\.)[^/]+\./.test(body.url)) {
      throw new ApiError(422, "address_not_allowed", "that is not a public https address that can be reached");
    }
  };
  const linkOf = (agentId: string, link: Link): ServerLink => {
    const server = held(link.serverId);
    const state = !link.enabled ? "disabled" : link.accepted === null ? "pending" : link.accepted === server.content ? "active" : "changed";
    return { agentId, serverId: server.id, name: server.name, enabled: link.enabled, state, content: server.content, accepted: link.accepted };
  };
  const found = (agentId: string, serverId: string): Link => {
    const link = links.get(agentId)?.find((one) => one.serverId === serverId);
    if (link === undefined) throw new ApiError(404, "not_found", "The agent is not given that server");
    return link;
  };
  const said = (agentId: string): void => publish({ kind: "extensions.changed", data: { agentId } });
  const give = (agentId: string, server: Server): Link => {
    const link = { serverId: server.id, enabled: true, accepted: owns(agentId) ? server.content : null };
    links.set(agentId, [...(links.get(agentId) ?? []), link]);
    return link;
  };

  return {
    list: async (_w, agentId) => [...servers.values()].filter((one) => one.agentId === (agentId ?? null)).sort((a, b) => a.name.localeCompare(b.name)).map(counted),
    create: async (_w, body) => {
      const agentId = body.agentId ?? null;
      check(body, agentId, "");
      const base = { id: `srv_demo${(serial += 1)}`, name: body.name!, kind: body.kind!, agentId, content: 1 };
      const server = add(
        body.kind === "command"
          ? { ...base, command: body.command!, args: body.args ?? [], envKeys: Object.keys(body.env ?? {}).sort() }
          : { ...base, url: body.url!.split("?")[0]!, headerKeys: Object.keys(body.headers ?? {}).sort() },
      );
      if (agentId !== null) {
        give(agentId, server);
        said(agentId);
      }
      publish({ kind: "server.changed", data: { id: server.id } });
      return counted(server);
    },
    patch: async (_w, id, body) => {
      const server = held(id);
      check(body, server.agentId, id);
      const { env, headers, url, ...plain } = body;
      const before = JSON.stringify({ ...server, name: "" });
      Object.assign(server, plain);
      if (url !== undefined) server.url = url.split("?")[0]!;
      if (env !== undefined) server.envKeys = Object.keys(env).sort();
      if (headers !== undefined) server.headerKeys = Object.keys(headers).sort();
      if (env !== undefined || headers !== undefined || JSON.stringify({ ...server, name: "" }) !== before) {
        server.content += 1;
        for (const [agentId, list] of links) {
          const link = list.find((one) => one.serverId === id);
          if (link === undefined) continue;
          if (owns(agentId)) link.accepted = server.content;
          said(agentId);
        }
      }
      publish({ kind: "server.changed", data: { id } });
      return counted(server);
    },
    remove: async (_w, id) => {
      held(id);
      servers.delete(id);
      for (const [agentId, list] of links) {
        if (!list.some((one) => one.serverId === id)) continue;
        links.set(agentId, list.filter((one) => one.serverId !== id));
        said(agentId);
      }
      publish({ kind: "server.deleted", data: { id } });
    },
    agents: async (_w, id) => {
      held(id);
      return [...links].filter(([, list]) => list.some((one) => one.serverId === id)).map(([agentId]) => agentId);
    },
    links: async (_w, a) => (links.get(a) ?? []).map((link) => linkOf(a, link)).sort((x, y) => x.name.localeCompare(y.name)),
    put: async (_w, a, s, enabled) => {
      const link = links.get(a)?.find((one) => one.serverId === s) ?? give(a, held(s));
      if (enabled !== undefined) link.enabled = enabled;
      said(a);
      return linkOf(a, link);
    },
    take: async (_w, a, s) => {
      links.set(a, (links.get(a) ?? []).filter((one) => one.serverId !== s));
      said(a);
    },
    accept: async (_w, a, s, content) => {
      if (held(s).content !== content) throw new ApiError(409, "revision_conflict", "it has changed since it was read");
      found(a, s).accepted = content;
      said(a);
      return linkOf(a, found(a, s));
    },
  };
}
