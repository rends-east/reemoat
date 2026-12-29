/** What `@` and `#` offer in a document. */
import { createElement } from "react";
import { ProjectIcon } from "../projects/ProjectIcon";
import type { TeamState } from "../store";
import type { At, Option } from "./SuggestArea";
import { docLink } from "./model";
import type { Doc } from "./types";

export type Named = Option & { insert: string };

export function triggerAt(text: string, caret: number): At | null {
  const found = /(?:^|[\s(])([@#])([^\s@#()[\]]{0,40})$/u.exec(text.slice(0, caret));
  return found === null ? null : { sign: found[1] as "@" | "#", query: found[2]!, start: caret - found[2]!.length - 1 };
}

/** Untitled and private documents are left out, so that a private draft's name reaches no shared text. */
export function offeredIn(state: TeamState, docs: readonly Doc[], at: At): Named[] {
  const named = (type: Parameters<typeof docLink>[0], id: string, name: string, hint: string): Named => ({ key: `${type}:${id}`, name, hint, insert: docLink(type, id, name) });
  const tasks = state.tasks.map((task) => named("task", task.id, `${task.key} ${task.title}`, "Task"));
  const all =
    at.sign === "#"
      ? tasks
      : [
          ...state.members.map((one) => named("member", one.userId, one.name || one.email || "Somebody", "Person")),
          ...state.agents.filter((one) => !one.archived).map((one) => named("agent", one.id, one.name, "Agent")),
          ...docs.filter((one) => one.title !== "" && one.visibility === "workspace").map((one) => named("doc", one.id, one.title, "Document")),
          ...state.projects.filter((one) => !one.archived).map((one) => ({ ...named("project", one.id, one.name, "Project"), mark: createElement(ProjectIcon, { project: one }) })),
          ...tasks,
        ];
  const needle = at.query.toLowerCase();
  return all.filter((one) => one.name.toLowerCase().includes(needle)).slice(0, 8);
}
