import type { AgentAccess, Machine } from "../../types";
import { zoneOf } from "../../prefs.js";
import { filledStarters, homeLike, type AccessChoice, type Fields } from "../model.js";

export type Step = 1 | 2 | 3;

export const STEPS: readonly { n: Step; name: string; ask: string }[] = [
  { n: 1, name: "Where it runs", ask: "Where should it run?" },
  { n: 2, name: "About it", ask: "Who is it?" },
  { n: 3, name: "Done", ask: "It is ready" },
];

export const usableMachines = <M extends Pick<Machine, "mine" | "usable">>(machines: readonly M[]): M[] => [...machines.filter((one) => one.mine), ...machines.filter((one) => !one.mine && one.usable === true)];

export function firstMachine(usable: readonly Machine[], on: string | undefined): Machine | undefined {
  return usable.find((one) => one.id === on) ?? usable.find((one) => one.mine && one.online) ?? usable.find((one) => one.mine) ?? usable.find((one) => one.online) ?? usable[0];
}

export function withMachine(fields: Fields, machine: Machine | undefined): Fields {
  if (machine === undefined) return fields;
  const keeps = machine.harnesses.some((one) => one.id === fields.harness);
  const harness = keeps ? fields.harness : (machine.harnesses[0]?.id ?? "");
  return { ...fields, machineId: machine.id, harness, ...(harness !== fields.harness && { model: "", effort: "" }) };
}

export function arrivedMachine(fields: Fields, machine: Machine): Fields {
  const only = machine.harnesses.length === 1 ? (machine.harnesses[0]?.id ?? "") : "";
  return { ...fields, machineId: machine.id, harness: only, model: "", effort: "", cwd: "" };
}

export function pickMachine(fields: Fields, machine: Machine): Fields {
  if (machine.id === fields.machineId) return fields;
  return { ...withMachine(fields, machine), cwd: "" };
}

export function pickRuntime(fields: Fields, harness: string): Fields {
  return harness === fields.harness ? fields : { ...fields, harness, model: "", effort: "" };
}

export interface WhereProblems {
  runtime?: string;
}

export function whereProblems(fields: Fields, machine: Machine | undefined): WhereProblems {
  const problems: WhereProblems = {};
  if (machine === undefined) problems.runtime = "Choose a machine.";
  else if (machine.harnesses.length === 0) problems.runtime = "This machine has no runtime yet. Set one up on it, or choose another machine.";
  else if (fields.harness === "") problems.runtime = "Choose a runtime.";
  return problems;
}

export interface AboutProblems {
  name?: string;
  who?: string;
  starters?: string;
}

export function aboutProblems(fields: Fields, access: AgentAccess | null): AboutProblems {
  const problems: AboutProblems = {};
  if (fields.name.trim() === "") problems.name = "Give it a name.";
  if (access === null) problems.who = "Pick at least one person.";
  if (filledStarters(fields.starters).some((one) => one.label.trim() === "" || one.text.trim() === "")) problems.starters = "A starter needs both a label and a message.";
  return problems;
}

export const shortPath = (path: string): string => path.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, "~").replace(/^\/root(?=\/|$)/, "~");

export function folderChips(used: readonly string[], recent: readonly string[]): string[] {
  const seen = new Set<string>();
  const chips: string[] = [];
  for (const path of [...used, ...recent]) {
    const clean = path.trim().replace(/(.)\/+$/, "$1");
    if (clean === "" || homeLike(clean) || seen.has(clean)) continue;
    seen.add(clean);
    chips.push(clean);
    if (chips.length === 4) break;
  }
  return chips;
}

export const machineState = (machine: Pick<Machine, "online" | "offlineSince">, day: (at: number) => string = shortDay): string =>
  machine.online ? "Online" : machine.offlineSince != null ? `Offline since ${day(machine.offlineSince)}` : "Offline";

const shortDay = (at: number): string => new Date(at).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: zoneOf() });

export const ownedBy = (machine: Pick<Machine, "mine" | "ownerName">): string | null => (machine.mine || machine.ownerName === undefined ? null : `${machine.ownerName}’s`);

export function shownMachines(mine: readonly Machine[], query: string): readonly Machine[] {
  const needle = query.trim().toLowerCase();
  return needle === "" ? mine : mine.filter((one) => [one.name, ownedBy(one) ?? "", ...one.harnesses.map((each) => each.name)].some((word) => word.toLowerCase().includes(needle)));
}

export interface Draft {
  bare?: boolean;
  fields: Fields;
  who: { choice: AccessChoice; people: string[] };
  skills: string[];
  approved: string[];
  upload: { file: File; url: string } | null;
  keepSource: boolean;
}
