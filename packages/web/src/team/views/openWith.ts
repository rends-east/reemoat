import type { PropField } from "@reemoat/protocol";
import type { TeamStore } from "../store";
import { go, href } from "../route";
import { builtinDefinition } from "./places";

export function openTasks(store: TeamStore, field: "status" | "label" | PropField, value: string, not = false): void {
  store.views.show("all", { ...store.views.shownAt("all"), layout: "list", filter: { ...builtinDefinition("all").filter, rules: [{ field, values: [value], ...(not && { not }) }] } });
  go(href.board);
}
