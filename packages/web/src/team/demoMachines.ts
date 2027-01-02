import { ApiError } from "../http";
import type { TeamClient } from "./api";
import { MACHINES } from "./demoData";
import type { Enrollment, Machine, OwnMachine, KeptFolder } from "./types";

type MachineCalls = Pick<TeamClient, "machines" | "machineAccess" | "lentModels" | "ownMachines" | "addMachine" | "enrollMachine" | "renameMachine" | "removeMachine" | "forgetMachine" | "kept" | "removeKept" | "renameHere">;

const LINK_MS = 6000;
export const AS = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("as");
const THEIRS = [{ id: "g_mira_sorter", name: "Inbox sorter", ownerName: "Mira", userId: "u_mira" }, { id: "g_kim_notes", name: "Release notes", ownerName: "Tom", userId: "u_tom" }];

const seenAs = (one: Machine): Machine => {
  if (AS === null || !one.mine) return one;
  const { access: _access, disk: _disk, ...rest } = one;
  const usable = AS === "colleague" && one.id === "m_studio";
  return { ...rest, mine: false, usable, ownerName: "Mira", ...(usable && { chosenOnly: true as const }) };
};

export function demoMachines(later: (run: () => void) => void = (run) => void setTimeout(run, LINK_MS)): MachineCalls {
  const left = new Map<string, KeptFolder[]>([["m_studio", [{ name: "REE-4-1a2b", run: "r_demo", task: "REE-4", branch: "reemoat/ree-4", bytes: 48_300_000, since: Date.now() - 90_000_000, why: "uncommitted_work" }, { name: "work.w_demo.4-9f31c27ab0d4", run: "r_done4", task: "4", branch: "agent/builder/4", bytes: 212_000_000, since: Date.now() - 16 * 86_400_000, why: "reemoat holds uncommitted files" }]]]);
  const linked: Machine[] = MACHINES.map((one) => ({ ...one }));
  const own: OwnMachine[] = MACHINES.filter((one) => one.mine).map((one) => ({ id: one.id, name: one.name, enrolled: true, overLimit: false }));
  let serial = 0;
  const find = (id: string): OwnMachine => {
    const found = own.find((one) => one.id === id);
    if (found === undefined) throw new ApiError(404, "machine_not_found", "no such machine");
    return found;
  };
  const free = (name: string, but?: string): void => {
    if (own.some((one) => one.id !== but && one.name === name)) throw new ApiError(409, "machine_exists", "you already have a machine with that name");
  };
  const enrol = (machine: OwnMachine): Enrollment => {
    const before = linked.find((one) => one.id === machine.id);
    if (before !== undefined) before.online = false;
    later(() => {
      if (!own.includes(machine)) return;
      machine.enrolled = true;
      const now = linked.find((one) => one.id === machine.id);
      if (now !== undefined) now.online = true;
      else linked.push({ id: machine.id, name: machine.name, online: true, mine: true, harnesses: [] });
    });
    return { machineId: machine.id, code: "demo-code", expiresAt: Date.now() + 3_600_000, address: "https://team.example.com" };
  };

  return {
    machines: async () => linked.map((one) => seenAs({ ...one })).filter((one) => AS === null || one.id !== "m_attic"),
    machineAccess: async (_w, id, body) => {
      const found = linked.find((one) => one.id === id);
      if (found === undefined) throw new ApiError(404, "machine_not_found", "no such machine");
      const keeps = (user: string): boolean => body.mode === "everyone" || (body.mode === "people" && body.userIds.includes(user));
      const cut = id === "m_studio" ? THEIRS.filter((one) => !keeps(one.userId)) : [];
      if (cut.length > 0 && body.confirm !== true) throw new ApiError(409, "machine_has_dependents", "agents of others would lose this machine", { agents: cut.map(({ userId: _user, ...one }) => one), runs: 1 });
      found.access = { mode: body.mode, userIds: [...body.userIds] };
    },
    lentModels: async (_w, _machine, harness) => (harness === "claude" ? [{ id: "opus", name: "Opus" }, { id: "sonnet", name: "Sonnet" }] : [{ id: "default", name: "Default" }]),
    ownMachines: async () => (AS === null ? own.map((one) => ({ ...one })) : []),
    addMachine: async (name) => {
      free(name);
      const made: OwnMachine = { id: `m_demo${(serial += 1)}`, name, enrolled: false, overLimit: false };
      own.push(made);
      return enrol(made);
    },
    enrollMachine: async (id) => enrol(find(id)),
    renameMachine: async (id, name) => {
      free(name, id);
      find(id).name = name;
    },
    removeMachine: async (id) => {
      own.splice(own.indexOf(find(id)), 1);
    },
    kept: async (id) => left.get(id) ?? [],
    removeKept: async (id, name) => {
      const rest = (left.get(id) ?? []).filter((one) => one.name !== name);
      left.set(id, rest);
      return rest;
    },
    forgetMachine: async (id) => {
      const at = linked.findIndex((one) => one.id === id);
      if (at >= 0) linked.splice(at, 1);
    },
    renameHere: async (id, name) => {
      const found = linked.find((one) => one.id === id);
      if (found !== undefined) found.name = name;
    },
  };
}
