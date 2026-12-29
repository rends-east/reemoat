import type { TeamClient } from "./api";
import { ApiError } from "../http";
import { repoKey } from "./git/model";
import { blankProject, DEMO_PROJECTS, ME, T0 } from "./demoData";
import type { Invitation, Link, Member, OwnInvitation, PrivateProject, Project, Workspace } from "./types";

const DAY = 86_400_000;

type PeopleCalls = Pick<
  TeamClient,
  | "workspaces" | "createWorkspace" | "patchWorkspace" | "pinWorkspace" | "leaveWorkspace" | "deleteWorkspace" | "workspacePicture" | "putWorkspacePicture" | "removeWorkspacePicture" | "members" | "changeMember" | "setGuestProjects" | "removeMember"
  | "invitations" | "invite" | "withdrawInvitation" | "myInvitations" | "myInvitation" | "acceptInvitation" | "declineInvitation" | "links" | "createLink" | "revokeShareLink"
  | "showLink" | "joinByLink" | "projects" | "createProject" | "patchProject" | "projectPeople" | "addPeople" | "removePerson" | "privateProjects" | "joinProject"
>;

const person = (userId: string, name: string, role: Member["role"], projects?: string[]): Member => ({
  userId, name, role, joinedAt: T0 - 20 * DAY, email: `${name.toLowerCase()}@example.com`, ...(projects !== undefined && { projects }),
});

/** People, projects and settings of the stand-in, kept for the life of the page. */
export function demoPeople(rekey: (prefix: string) => void, projects: Project[] = DEMO_PROJECTS.map((one) => ({ ...one }))): PeopleCalls {
  const pictures = new Map<string, Blob>();
  const workspaces: Workspace[] = [
    { id: "w_demo", name: "Lakeside", slug: "lakeside", prefix: "RMT", role: "owner", pinned: true, chainLimit: 10, childDone: true, description: "Where the daemon and its clients are built.", context: "Run the checks before you say it is done.",
      repos: typeof window !== "undefined" && new URLSearchParams(window.location.search).has("empty") ? [] : [
        { url: "https://github.com/lakeside/app", description: "The pages and the server." },
        { url: "git@github.com:lakeside/site.git" },
        { url: "https://git.home.lan/lake/notes.git" },
        { url: "https://github.com/lakeside/vault" },
        { url: "https://gitlab.lakeside.dev/lakeside/charts" },
        { url: "https://codeberg.org/lakeside/mirror" },
      ], github: { enabled: true, autoLink: true, sidebar: true, mergeStatus: "done" } },
  ];
  const members = [person(ME, ME, "owner"), person("u_mira", "Mira", "admin"), person("u_tom", "Tom", "member"), person("u_ana", "Ana", "guest", ["p_web"])];
  const listed = new Map<string, string[]>([["p_daemon", [ME, "u_mira"]], ["p_web", ["u_ana"]], ["p_hiring", ["u_mira"]]]);
  let hidden: Project[] = [blankProject("p_hiring", "Hiring", "private", { mine: false, manager: "u_mira", createdBy: "u_mira" })];
  let waiting: Invitation[] = [
    { id: "i_old", email: "sam@example.com", role: "member", invitedBy: ME, createdAt: T0 - 12 * DAY, expiresAt: T0 - 5 * DAY, expired: true },
    { id: "i_sent", email: "lee@example.com", role: "member", invitedBy: ME, createdAt: T0 - DAY, expiresAt: T0 + 6 * DAY },
  ];
  let mine: OwnInvitation[] = [
    { id: "i_demo", email: "rin@example.com", role: "member", invitedBy: "u_kim", createdAt: T0 - DAY, expiresAt: T0 + 6 * DAY, workspace: { id: "w_hill", name: "Hillside", slug: "hillside" }, state: "pending", inviter: { name: "Kim" } },
  ];
  let link: Link | null = { code: "demo", role: "member", expiresAt: T0 + 5 * DAY, usesLeft: 8, createdBy: ME };
  let serial = 0;
  const fresh = (prefix: string): string => `${prefix}_new${(serial += 1)}`;
  const missing = (): ApiError => new ApiError(404, "not_found", "not found");
  const workspaceOf = (id: string): Workspace => workspaces.find((one) => one.id === id) ?? workspaces[0]!;
  const projectOf = (id: string): Project => projects.find((one) => one.id === id)!;
  const memberOf = (id: string): Member => members.find((one) => one.userId === id)!;
  const drop = <T>(list: T[], gone: (one: T) => boolean): void => {
    const at = list.findIndex(gone);
    if (at >= 0) list.splice(at, 1);
  };
  const joined = (name: string, slug: string, role: Workspace["role"]) => {
    const known = workspaces.find((one) => one.slug === slug);
    if (known !== undefined) throw new ApiError(409, "already_member", "you are already a member");
    const workspace: Workspace = { id: fresh("w"), name, slug, prefix: slug.slice(0, 4).toUpperCase(), role, pinned: false, description: "", context: "" };
    workspaces.push(workspace);
    return { workspace: { id: workspace.id, name, slug }, role };
  };

  return {
    workspaces: async () => [...workspaces].sort((a, b) => Number(b.pinned) - Number(a.pinned)),
    createWorkspace: async (input) => {
      const slug = input.slug ?? input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      if (workspaces.some((one) => one.slug === slug)) throw new ApiError(409, "slug_taken", "that address is taken");
      joined(input.name, slug, "owner");
      return workspaces[workspaces.length - 1]!;
    },
    workspacePicture: async (w) => {
      const held = pictures.get(w);
      if (held === undefined) throw new ApiError(404, "not_found", "No picture");
      return held;
    },
    putWorkspacePicture: async (w, image) => {
      pictures.set(w, image);
      workspaceOf(w).avatar = { image: `demo${image.size}-${Date.now()}` };
    },
    removeWorkspacePicture: async (w) => {
      pictures.delete(w);
      delete workspaceOf(w).avatar;
    },
    patchWorkspace: async (w, patch) => {
      if (patch.name !== undefined && patch.name.trim() === "") throw new ApiError(400, "bad_request", "name must not be empty");
      const keys = new Set<string>();
      for (const repo of patch.repos ?? []) {
        const at = repo.url.includes("://") && URL.canParse(repo.url) ? new URL(repo.url) : null;
        if (at !== null && (at.password !== "" || (at.protocol !== "ssh:" && at.username !== ""))) throw new ApiError(400, "bad_request", "url must not hold a name and password");
        const key = repoKey(repo.url) ?? repo.url;
        if (keys.has(key)) throw new ApiError(409, "repo_listed", "that repository is listed already");
        keys.add(key);
      }
      const as: unknown = patch.github?.agentsAs;
      if (as !== undefined && as !== "app" && as !== "machine") throw new ApiError(400, "bad_request", "agentsAs is app or machine");
      if (patch.github?.mergeStatus === "blocked") throw new ApiError(400, "bad_merge_status", "mergeStatus is a started or done status, or none");
      Object.assign(workspaceOf(w), patch);
      if (patch.prefix !== undefined) rekey(patch.prefix);
    },
    pinWorkspace: async (w, pinned) => {
      workspaceOf(w).pinned = pinned;
    },
    leaveWorkspace: async (w) => drop(workspaces, (one) => one.id === w),
    deleteWorkspace: async (w) => drop(workspaces, (one) => one.id === w),
    members: async () => members.map((one) => ({ ...one })),
    changeMember: async (_w, userId, role, given) => {
      const member = memberOf(userId);
      member.role = role;
      if (role === "guest") member.projects = given;
      else delete member.projects;
    },
    setGuestProjects: async (_w, userId, given) => {
      memberOf(userId).projects = given;
    },
    removeMember: async (_w, userId) => drop(members, (one) => one.userId === userId),
    invitations: async () => [...waiting],
    invite: async (_w, email, role, given) => {
      if (members.some((one) => one.email === email)) throw new ApiError(409, "already_member", "already a member");
      if (waiting.some((one) => one.email === email && one.expired !== true)) throw new ApiError(409, "already_invited", "already invited");
      drop(waiting, (one) => one.email === email);
      const made: Invitation = { id: fresh("i"), email, role, ...(given !== undefined && { projects: given }), invitedBy: ME, createdAt: Date.now(), expiresAt: Date.now() + 7 * DAY };
      waiting.push(made);
      return made;
    },
    withdrawInvitation: async (_w, id) => {
      waiting = waiting.filter((one) => one.id !== id);
    },
    myInvitations: async () => mine.filter((one) => one.state === "pending"),
    myInvitation: async (id) => {
      const found = mine.find((one) => one.id === id);
      if (found === undefined) throw missing();
      return { ...found };
    },
    acceptInvitation: async (id) => {
      const found = mine.find((one) => one.id === id);
      if (found === undefined) throw missing();
      const answer = joined(found.workspace.name, found.workspace.slug, found.role);
      found.state = "accepted";
      return answer;
    },
    declineInvitation: async (id) => {
      mine = mine.filter((one) => one.id !== id);
    },
    links: async () => (link === null ? [] : [link]),
    createLink: async (_w, input) => {
      link = { code: fresh("demo"), role: input.role, expiresAt: input.hours === undefined ? null : Date.now() + input.hours * 3_600_000, usesLeft: input.uses ?? null, createdBy: ME };
      return link;
    },
    revokeShareLink: async () => {
      link = null;
    },
    showLink: async (code) => {
      if (code !== link?.code) throw missing();
      return { workspace: { name: "Northshore", slug: "northshore" }, createdBy: { name: "Kim" }, role: link.role };
    },
    joinByLink: async () => joined("Northshore", "northshore", link?.role ?? "member"),
    projects: async () => projects.map((one) => ({ ...one })),
    createProject: async (_w, name, access) => {
      const made = blankProject(fresh("p"), name, access);
      projects.push(made);
      if (made.mine) listed.set(made.id, [ME]);
      return made;
    },
    patchProject: async (_w, id, patch) => {
      const project = projectOf(id);
      Object.assign(project, patch.name !== undefined && { name: patch.name }, patch.access !== undefined && { access: patch.access });
      if (patch.access === "private") {
        listed.set(id, [...new Set([...(listed.get(id) ?? []), ME])]);
        Object.assign(project, { mine: true, manager: ME });
      }
      return { ...project };
    },
    projectPeople: async (_w, id) => (listed.get(id) ?? []).map(memberOf),
    addPeople: async (_w, id, people) => {
      listed.set(id, [...(listed.get(id) ?? []), ...people]);
    },
    removePerson: async (_w, id, userId) => {
      listed.set(id, (listed.get(id) ?? []).filter((one) => one !== userId));
    },
    privateProjects: async () =>
      [...projects.filter((one) => one.access === "private"), ...hidden].map((one): PrivateProject => ({ id: one.id, name: one.name, people: (listed.get(one.id) ?? []).map(memberOf) })),
    joinProject: async (_w, id) => {
      const found = hidden.find((one) => one.id === id);
      if (found === undefined) return projectOf(id);
      hidden = hidden.filter((one) => one.id !== id);
      const project = { ...found, mine: true };
      projects.push(project);
      listed.set(id, [...(listed.get(id) ?? []), ME]);
      return project;
    },
  };
}
