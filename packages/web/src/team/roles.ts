import type { Member, Project, Role } from "./types";

/** The one place that says what a role may press; the server judges it again. */
export interface Rights {
  /** Make and change tasks, agents and projects, and stop runs. */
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

export function rightsOf(role: Role | undefined): Rights {
  const inside = role === "owner" || role === "admin" || role === "member";
  const boss = role === "owner" || role === "admin";
  const owner = role === "owner";
  return { write: inside, pin: inside, settings: boss, people: boss, owners: owner, delete: owner, joinPrivate: owner, restore: boss, runDetails: inside, chat: inside };
}

/** A task's, a document's or an autopilot's run: the agent's owner, who started it, owners and admins. */
export function mayStop(role: Role | undefined, me: string | undefined, run: { startedBy?: string }, agent: { owner?: { id: string } } | undefined): boolean {
  if (role === "owner" || role === "admin") return true;
  return role === "member" && me !== undefined && (run.startedBy === me || agent?.owner?.id === me);
}

/** What may be done to one member: nothing to oneself here (leaving is in the settings), and only an owner touches an owner. */
export function memberActions(role: Role, me: string, target: Pick<Member, "userId" | "role">): { roles: Role[]; remove: boolean; projects: boolean } {
  const rights = rightsOf(role);
  const reach = rights.people && target.userId !== me && (target.role !== "owner" || rights.owners);
  const all: Role[] = rights.owners ? ["owner", "admin", "member", "guest"] : ["admin", "member", "guest"];
  return { roles: reach ? all : [], remove: reach, projects: rights.people && target.role === "guest" };
}

export function projectRights(role: Role, me: string, project: Pick<Project, "access" | "mine" | "manager">): { rename: boolean; people: boolean; close: boolean; open: boolean } {
  const rights = rightsOf(role);
  const boss = rights.people;
  // An owner or admin outside a private list is answered as for no project at all.
  const manages = rights.write && (project.access === "workspace" ? boss : project.mine && (boss || project.manager === me));
  return {
    rename: rights.write && (project.access === "workspace" || project.mine),
    people: manages,
    close: project.access === "workspace" && boss,
    open: project.access === "private" && manages,
  };
}
