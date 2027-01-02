import type { Member, Project, Role } from "./types";

export interface Rights {
  write: boolean;
  pin: boolean;
  settings: boolean;
  people: boolean;
  owners: boolean;
  delete: boolean;
  joinPrivate: boolean;
  restore: boolean;
  runDetails: boolean;
  chat: boolean;
}

export const ADMINS_ONLY = "Only admins can change this";
export const OWNER_ONLY = "Only the owner can change this";
export const MEMBERS_ONLY = "Only members can change this";
export const AGENT_ONLY = "Only admins and the agent's owner can change this";
export const LEAD_ONLY = "Only admins and the project's lead can change this";
export const PROJECT_ONLY = "Only the project's people can change this";
export const PROCESS_ONLY = "Only admins and the process's owner can change this";
export const AGENT_OWNER_ONLY = "Only the agent's owner can change this";
export const AUTOPILOT_ONLY = "Only admins, its maker and its helpers can change this";
export const WAKE_ONLY = "Only admins and whoever set it can change this";

export function rightsOf(role: Role | undefined): Rights {
  const inside = role === "owner" || role === "admin" || role === "member";
  const boss = role === "owner" || role === "admin";
  const owner = role === "owner";
  return { write: inside, pin: inside, settings: boss, people: boss, owners: owner, delete: owner, joinPrivate: owner, restore: boss, runDetails: inside, chat: inside };
}

export function mayStop(role: Role | undefined, me: string | undefined, run: { startedBy?: string }, agent: { owner?: { id: string } } | undefined): boolean {
  if (role === "owner" || role === "admin") return true;
  return role === "member" && me !== undefined && (run.startedBy === me || agent?.owner?.id === me);
}

export function memberActions(role: Role, me: string, target: Pick<Member, "userId" | "role">): { roles: Role[]; remove: boolean; projects: boolean } {
  const rights = rightsOf(role);
  const reach = rights.people && target.userId !== me && (target.role !== "owner" || rights.owners);
  const all: Role[] = rights.owners ? ["owner", "admin", "member", "guest"] : ["admin", "member", "guest"];
  return { roles: reach ? all : [], remove: reach, projects: rights.people && target.role === "guest" };
}

export function projectRights(role: Role, me: string, project: Pick<Project, "access" | "mine" | "manager">): { rename: boolean; people: boolean; close: boolean; open: boolean } {
  const rights = rightsOf(role);
  const boss = rights.people;
  const manages = rights.write && (project.access === "workspace" ? boss : project.mine && (boss || project.manager === me));
  return {
    rename: rights.write && (project.access === "workspace" || project.mine),
    people: manages,
    close: project.access === "workspace" && boss,
    open: project.access === "private" && manages,
  };
}
