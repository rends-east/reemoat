import { ApiError } from "../../http";
import type { Agent, Run, Task } from "../types";
import type { SquadApi } from "./api";
import type { Squad } from "./types";

interface World {
  me: string;
  agents: Agent[];
  tasks: Task[];
  runs: Run[];
  changed(task: Task): void;
  publish(event: { kind: "squad.changed" | "squad.deleted"; data: { id: string } }): void;
}

const DAY = 86_400_000;

/** The stand-in's squads; `leader` is what a task given to one is given to. */
export function demoSquads({ me, agents, tasks, runs, changed, publish }: World): { api: SquadApi; leader(id: string): string } {
  const squads: Squad[] = [
    {
      id: "sq_release", name: "Release crew", description: "Gets a change from asked to shipped.", instructions: "One small change at a time. Nothing ships unread.", routing: "leader", leaderId: "g_builder",
      members: [
        { type: "agent", id: "g_builder", role: "leader" },
        { type: "agent", id: "g_reviewer", role: "reads the diff" },
        { type: "agent", id: "g_scout", role: "looks things up" },
        { type: "person", id: "u_mira", role: "signs off" },
      ],
      createdBy: me, archivedAt: null, may: { change: true },
    },
    {
      id: "sq_mail", name: "Mail desk", description: "", instructions: "", routing: "direct", leaderId: "g_courier",
      members: [{ type: "agent", id: "g_courier", role: "leader" }], createdBy: "u_mira", archivedAt: null, may: { change: false },
    },
  ];
  let serial = 0;
  const held = (id: string): Squad => {
    const found = squads.find((one) => one.id === id);
    if (found === undefined) throw new ApiError(404, "not_found", "No such squad");
    return found;
  };
  const said = (squad: Squad): Squad => {
    publish({ kind: "squad.changed", data: { id: squad.id } });
    return structuredClone(squad);
  };
  const member = (squad: Squad, type: string, id: string): number => squad.members.findIndex((one) => one.type === type && one.id === id);
  const join = (squad: Squad, id: string): void => {
    if (member(squad, "agent", id) < 0) squad.members.push({ type: "agent", id, role: "" });
  };

  const api: SquadApi = {
    list: async () => structuredClone(squads.filter((one) => one.archivedAt === null)),
    get: async (_w, s) => structuredClone(held(s)),
    create: async (_w, body) => {
      const made: Squad = {
        id: `sq_demo${(serial += 1)}`, name: body.name, description: body.description ?? "", instructions: body.instructions ?? "", routing: body.routing ?? "leader",
        leaderId: body.leaderId, members: [{ type: "agent", id: body.leaderId, role: "leader" }], createdBy: me, archivedAt: null, may: { change: true },
      };
      squads.push(made);
      return said(made);
    },
    patch: async (_w, s, body) => {
      const squad = held(s);
      Object.assign(squad, body);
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
        const state = agent.archived ? "archived" : busy.length > 0 ? "working" : agent.online ? "idle" : "offline";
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
  return { api, leader: (id) => held(id).leaderId };
}
