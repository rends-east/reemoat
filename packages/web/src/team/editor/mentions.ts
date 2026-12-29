/** What `@` and `#` offer: people and agents at once, the rest once something is typed. */
import { mayStart } from "../agents/model.js";
import { docLink, linkLabel } from "../docs/model.js";
import type { Doc } from "../docs/types";
import { rightsOf } from "../roles.js";
import type { TeamState } from "../store";
import { cleanName } from "../talk.js";

export interface Offer {
  href: string;
  label: string;
  name: string;
  kind: "agent" | "squad" | "member" | "skill" | "all" | "task" | "project" | "doc";
  /** Said at the right in place of the kind. */
  note?: string;
}

/** `box` is a message's: it offers skills, not oneself, and a guest calls no agent and not everybody. */
export function offered(state: TeamState, docs: readonly Doc[], sign: "@" | "#", query: string, box = false): Offer[] {
  const of = (kind: "project" | "task" | "doc", id: string, name: string): Offer => {
    const [, label, href] = /^\[(.*)\]\((.*)\)$/.exec(docLink(kind, id, name))!;
    return { href: href!, label: label!, name, kind };
  };
  const person = (kind: "agent" | "squad" | "member" | "skill", id: string, name: string, note?: string): Offer => ({ href: `mention://${kind}/${id}`, label: `@${cleanName(name)}`, name, kind, ...(note !== undefined && { note }) });
  const may = !box || rightsOf(state.workspace?.role).write;
  const barred = (held: boolean): string | undefined => (box && !held ? "may not start" : undefined);
  const tasks = state.tasks.map((task) => of("task", task.id, `${task.key} ${task.title}`));
  const squads = state.squads
    .filter((one) => one.archivedAt === null)
    .map((one) => {
      const leader = state.agents.find((agent) => agent.id === one.leaderId);
      return person("squad", one.id, one.name, barred(leader !== undefined && mayStart(leader)));
    });
  const wanted: Offer[] =
    sign === "#"
      ? tasks
      : [
          ...(may ? state.agents.filter((one) => !one.archived).map((one) => person("agent", one.id, one.name, barred(mayStart(one)))) : []),
          ...(may ? squads : []),
          ...state.members.filter((one) => !box || one.userId !== state.me?.id).map((one) => person("member", one.userId, one.name || one.email || "Somebody")),
          ...(box ? (state.skills ?? []).map((one) => person("skill", one.id, one.name)) : []),
          ...(may ? [{ href: "mention://all/all", label: "@All members", name: "All members", kind: "all" } satisfies Offer] : []),
          ...(query === ""
            ? []
            : [
                ...tasks,
                // An untitled or private document's name reaches no shared text.
                ...docs.filter((one) => one.title !== "" && one.visibility === "workspace").map((one) => of("doc", one.id, one.title)),
                ...state.projects.filter((one) => !one.archived).map((one) => of("project", one.id, linkLabel(one.name))),
              ]),
        ];
  const needle = query.toLowerCase();
  return wanted.filter((one) => one.name.toLowerCase().includes(needle)).slice(0, 30);
}
