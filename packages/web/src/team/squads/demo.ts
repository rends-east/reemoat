import { ApiError } from "../../http";
import type { Agent, Run, Task } from "../types";
import type { SquadApi } from "./api";
import { packZip } from "./pack.js";
import type { ExportPreview, Squad, Taken } from "./types";

interface World {
  me: string;
  agents: Agent[];
  tasks: Task[];
  runs: Run[];
  changed(task: Task): void;
  publish(event: { kind: "squad.changed" | "squad.deleted"; data: { id: string } }): void;
  /** The task an import is handed to its agent as. */
  importTask(input: { title: string; description: string; agentId: string }): Promise<{ id: string; number: number }>;
}

const DAY = 86_400_000;
const SINCE = Date.UTC(2026, 11, 18, 9);

/** The stand-in's squads; `leader` is what a task given to one is given to. */
export function demoSquads({ me, agents, tasks, runs, changed, publish, importTask }: World): { api: SquadApi; leader(id: string): string; join(squadId: string, agentId?: string): void } {
  const squads: Squad[] = [
    {
      id: "sq_release", name: "Release crew", description: "Gets a change from asked to shipped.", instructions: "One small change at a time. Nothing ships unread.", routing: "leader", leaderId: "g_builder",
      members: [
        { type: "agent", id: "g_builder", role: "leader" },
        { type: "agent", id: "g_reviewer", role: "reads the diff" },
        { type: "agent", id: "g_scout", role: "looks things up" },
        { type: "person", id: "u_mira", role: "signs off" },
      ],
      emoji: "🚢", avatar: null, createdBy: me, createdAt: SINCE, updatedAt: SINCE + 8 * DAY, archivedAt: null, may: { change: true },
    },
    {
      id: "sq_mail", name: "Mail desk", description: "", instructions: "", routing: "direct", leaderId: "g_courier",
      members: [{ type: "agent", id: "g_courier", role: "leader" }], emoji: null, avatar: null, createdBy: "u_mira", createdAt: SINCE + 2 * DAY, updatedAt: SINCE + 3 * DAY, archivedAt: null, may: { change: false },
    },
    {
      id: "sq_night", name: "Night watch", description: "Looks at what failed overnight.", instructions: "", routing: "leader", leaderId: "g_old",
      members: [
        { type: "agent", id: "g_old", role: "leader" },
        { type: "agent", id: "g_reviewer", role: "" },
      ],
      emoji: "🌙", avatar: null, createdBy: me, createdAt: SINCE + 4 * DAY, updatedAt: SINCE + 4 * DAY, archivedAt: null, may: { change: true },
    },
  ];
  let serial = 0;
  const held = (id: string): Squad => {
    const found = squads.find((one) => one.id === id);
    if (found === undefined) throw new ApiError(404, "not_found", "No such squad");
    return found;
  };
  const pictures = new Map<string, Blob>();
  const said = (squad: Squad): Squad => {
    squad.updatedAt = Date.now();
    publish({ kind: "squad.changed", data: { id: squad.id } });
    return structuredClone(squad);
  };
  const member = (squad: Squad, type: string, id: string): number => squad.members.findIndex((one) => one.type === type && one.id === id);
  const join = (squad: Squad, id: string): void => {
    if (member(squad, "agent", id) < 0) squad.members.push({ type: "agent", id, role: "" });
  };
  const nameOf = (type: string, id: string): string => (type === "agent" ? (agents.find((one) => one.id === id)?.name ?? "") : id === me ? id : id.replace(/^u_/, "").replace(/^./, (first) => first.toUpperCase()));
  const preview = (squad: Squad): ExportPreview => {
    const members = squad.members.flatMap((one) => {
      const agent = one.type === "agent" ? agents.find((each) => each.id === one.id) : undefined;
      if (one.type === "agent" && (agent === undefined || agent.archived === true)) return [];
      return [{ type: one.type, id: one.id, name: nameOf(one.type, one.id), role: one.role, leader: one.type === "agent" && one.id === squad.leaderId, closed: false }];
    });
    const held = members.filter((one) => one.id === "g_reviewer" || one.id === "g_builder").map((one) => one.id);
    return { members, skills: held.length === 0 ? [] : [{ id: "sk_review", name: "Read a change", source: { type: "manual" }, agents: held, closed: false }] };
  };
  const packageOf = (squad: Squad, taken: Taken): Blob => {
    const open = preview(squad);
    const chosen = open.members.filter((one) => taken.members === undefined || taken.members.some((each) => each.type === one.type && each.id === one.id));
    if (!chosen.some((one) => one.leader)) throw new ApiError(open.members.some((one) => one.leader) ? 400 : 409, open.members.some((one) => one.leader) ? "bad_request" : "agent_archived", open.members.some((one) => one.leader) ? "the leader goes with the squad" : "the leader is archived");
    const text = (value: string): Uint8Array => new TextEncoder().encode(value);
    const slug = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return packZip([
      { path: "SQUAD.md", data: text(`---\nformat: 1\nname: ${squad.name}\nrouting: ${squad.routing}\n---\n${squad.instructions}\n`) },
      ...chosen.filter((one) => one.type === "agent").map((one) => ({ path: `agents/${slug(one.name)}.md`, data: text(`---\nname: ${one.name}\n---\n${agents.find((each) => each.id === one.id)?.instructions ?? ""}\n`) })),
    ]);
  };

  const api: SquadApi = {
    list: async () => structuredClone(squads.filter((one) => one.archivedAt === null)),
    get: async (_w, s) => structuredClone(held(s)),
    create: async (_w, body) => {
      const asked = body.members ?? [];
      if (asked.length > 50) throw new ApiError(400, "bad_request", "at most 50 members");
      const seen = new Set([`agent:${body.leaderId}`]);
      for (const one of asked) {
        if (seen.has(`${one.type}:${one.id}`)) throw new ApiError(409, "already_member", "already in the squad");
        seen.add(`${one.type}:${one.id}`);
        if (one.role.length > 200) throw new ApiError(413, "field_too_long", "a role is at most 200 characters");
      }
      const now = Date.now();
      const made: Squad = {
        id: `sq_demo${(serial += 1)}`, name: body.name, description: body.description ?? "", instructions: body.instructions ?? "", routing: body.routing ?? "leader",
        leaderId: body.leaderId, members: [{ type: "agent", id: body.leaderId, role: "leader" }, ...asked.map((one) => ({ ...one }))],
        emoji: body.emoji ?? null, avatar: body.emoji ? { emoji: body.emoji } : null, createdBy: me, createdAt: now, updatedAt: now, archivedAt: null, may: { change: true },
      };
      squads.push(made);
      return said(made);
    },
    avatar: async (_w, s) => {
      const found = pictures.get(s);
      if (found === undefined) throw new ApiError(404, "not_found", "no picture");
      return found;
    },
    putAvatar: async (_w, s, image) => {
      if (image.size > 256 * 1024) throw new ApiError(413, "payload_too_large", "a picture is at most 256 KB");
      const squad = held(s);
      pictures.set(s, image);
      Object.assign(squad, { emoji: null, avatar: { image: `e${(serial += 1)}` } });
      said(squad);
    },
    deleteAvatar: async (_w, s) => {
      pictures.delete(s);
      Object.assign(held(s), { emoji: null, avatar: null });
      said(held(s));
    },
    exportPreview: async (_w, s) => preview(held(s)),
    exportZip: async (_w, s, taken) => packageOf(held(s), taken),
    importSquad: async (_w, source, agentId, note) => {
      let title = "squad";
      if ("url" in source) {
        const found = /^https:\/\/github\.com\/[^/]+\/([^/#?]+)/.exec(source.url);
        if (found === null) throw new ApiError(422, "bad_source", "That is not a public GitHub address.");
        title = found[1]!;
      } else if ("file" in source) {
        const head = new Uint8Array(await source.file.slice(0, 2).arrayBuffer());
        if (head[0] !== 0x50 || head[1] !== 0x4b) throw new ApiError(400, "bad_request", "That is not a squad package.");
        title = source.name.replace(/\.(squad|zip)$/i, "");
      } else title = held(source.squadId).name;
      const task = await importTask({ title: `Import squad: ${title}`, description: `Make the skills, the agents and the squad from the attached package.${note === "" ? "" : `\n\n${note}`}`, agentId });
      return { taskId: task.id, number: task.number };
    },
    patch: async (_w, s, body) => {
      const squad = held(s);
      Object.assign(squad, body);
      if (body.emoji !== undefined) {
        squad.avatar = body.emoji === null ? null : { emoji: body.emoji };
        pictures.delete(s);
      }
      if (body.leaderId !== undefined) {
        join(squad, body.leaderId);
        for (const task of tasks.filter((one) => one.squadId === s)) {
          task.agentId = body.leaderId;
          changed(task);
        }
      }
      return said(squad);
    },
    archive: async (_w, s) => {
      const squad = held(s);
      squad.archivedAt = Date.now();
      for (const task of tasks.filter((one) => one.squadId === s)) {
        task.squadId = null;
        changed(task);
      }
      publish({ kind: "squad.deleted", data: { id: s } });
    },
    addMember: async (_w, s, one) => {
      const squad = held(s);
      if (member(squad, one.type, one.id) >= 0) throw new ApiError(409, "already_member", "already in the squad");
      squad.members.push({ ...one });
      return said(squad);
    },
    changeMember: async (_w, s, one) => {
      const squad = held(s);
      const at = member(squad, one.type, one.id);
      if (at < 0) throw new ApiError(404, "not_found", "not in the squad");
      squad.members[at] = { ...one };
      return said(squad);
    },
    removeMember: async (_w, s, type, id) => {
      const squad = held(s);
      if (type === "agent" && id === squad.leaderId) throw new ApiError(400, "bad_request", "the leader stays until another one is named");
      squad.members = squad.members.filter((one) => one.type !== type || one.id !== id);
      return said(squad);
    },
    status: async (_w, s) =>
      held(s).members.flatMap((one) => {
        const agent = one.type === "agent" ? agents.find((each) => each.id === one.id) : undefined;
        if (agent === undefined) return [];
        const own = runs.filter((run) => run.agentId === agent.id);
        const busy = own.filter((run) => run.status === "running" || run.status === "claimed");
        const state = agent.archived ? "archived" : busy.length > 0 ? "working" : agent.id === "g_courier" ? "unstable" : agent.online ? "idle" : "offline";
        const last = Math.max(0, ...own.map((run) => run.finishedAt ?? run.startedAt ?? 0));
        return [{
          agentId: agent.id,
          status: state,
          tasks: tasks.filter((task) => busy.some((run) => run.taskId === task.id)).map(({ id, key, title, status }) => ({ id, key, title, status })),
          lastWorkAt: last === 0 ? Date.now() - DAY : last,
        }];
      }),
    briefs: async (_w, s) => {
      const squad = held(s);
      return squad.members.flatMap((one) =>
        one.type !== "agent"
          ? []
          : [{ agentId: one.id, text: `${one.id === squad.leaderId ? `You lead the squad "${squad.name}".` : `You are a member of the squad "${squad.name}". Your role: ${one.role}.`}\n\nThe squad's instructions:\n${squad.instructions}` }],
      );
    },
  };
  return {
    api,
    leader: (id) => held(id).leaderId,
    join: (squadId, agentId) => {
      const squad = squads.find((one) => one.id === squadId && one.archivedAt === null);
      if (squad === undefined) throw new ApiError(400, "bad_request", "there is no such squad");
      if (!squad.may.change) throw new ApiError(403, "forbidden", "you may not change that squad");
      if (agentId === undefined) return;
      join(squad, agentId);
      said(squad);
    },
  };
}
