/** What `@` and `#` offer: people and agents at once, the rest once something is typed. */
import { docLink, linkLabel } from "../docs/model.js";
import type { Doc } from "../docs/types";
import type { TeamState } from "../store";

export interface Offer {
  href: string;
  label: string;
  name: string;
  kind: "agent" | "squad" | "member" | "all" | "task" | "project" | "doc";
}

export function offered(state: TeamState, docs: readonly Doc[], sign: "@" | "#", query: string): Offer[] {
  const of = (kind: "agent" | "member" | "project" | "task" | "doc", id: string, name: string): Offer => {
    const [, label, href] = /^\[(.*)\]\((.*)\)$/.exec(docLink(kind, id, name))!;
    return { href: href!, label: label!, name, kind };
  };
  const tasks = state.tasks.map((task) => of("task", task.id, `${task.key} ${task.title}`));
  const squads: Offer[] = state.squads.filter((one) => one.archivedAt === null).map((one) => ({ href: `mention://squad/${one.id}`, label: `@${linkLabel(one.name)}`, name: one.name, kind: "squad" }));
  const wanted: Offer[] =
    sign === "#"
      ? tasks
      : [
          ...state.agents.filter((one) => !one.archived).map((one) => of("agent", one.id, one.name)),
          ...squads,
          ...state.members.map((one) => of("member", one.userId, one.name || one.email || "Somebody")),
          { href: "mention://all/all", label: "@All members", name: "All members", kind: "all" },
          ...(query === ""
            ? []
            : [
                ...tasks,
                // An untitled or private document's name reaches no shared text.
                ...docs.filter((one) => one.title !== "" && one.visibility === "workspace").map((one) => of("doc", one.id, one.title)),
                ...state.projects.filter((one) => !one.archived).map((one) => of("project", one.id, one.name)),
              ]),
        ];
  const needle = query.toLowerCase();
  return wanted.filter((one) => one.name.toLowerCase().includes(needle)).slice(0, 30);
}
