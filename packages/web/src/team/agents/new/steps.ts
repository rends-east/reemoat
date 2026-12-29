/** What the three steps of making an agent work out, apart from drawing them. No React, so the checks can run it. */
import type { AgentAccess, Machine } from "../../types";
import { zoneOf } from "../../prefs.js";
import { filledStarters, homeLike, type AccessChoice, type Fields } from "../model.js";

export type Step = 1 | 2 | 3;

export const STEPS: readonly { n: Step; name: string; ask: string }[] = [
  { n: 1, name: "Where it runs", ask: "Where should it run?" },
  { n: 2, name: "About it", ask: "Who is it?" },
  { n: 3, name: "Done", ask: "It is ready" },
];

export const stepOf = (n: Step): (typeof STEPS)[number] => STEPS[n - 1] ?? STEPS[0]!;

/** The machine a page opens on: the one asked for, else the first that is online, else the first. */
export function firstMachine(mine: readonly Machine[], on: string | undefined): Machine | undefined {
  return mine.find((one) => one.id === on) ?? mine.find((one) => one.online) ?? mine[0];
}

/** The machine put in, and its first runtime where the one held is not on it. */
export function withMachine(fields: Fields, machine: Machine | undefined): Fields {
  if (machine === undefined) return fields;
  const keeps = machine.harnesses.some((one) => one.id === fields.harness);
  const harness = keeps ? fields.harness : (machine.harnesses[0]?.id ?? "");
  return { ...fields, machineId: machine.id, harness, ...(harness !== fields.harness && { model: "", effort: "" }) };
}

/** Another machine has other folders, so a copy's folder stays behind. */
export function pickMachine(fields: Fields, machine: Machine): Fields {
  if (machine.id === fields.machineId) return fields;
  return { ...withMachine(fields, machine), cwd: "" };
}

/** Another runtime has models of its own. */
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

/** A home folder written as `~`, which is how a person says it. */
export const shortPath = (path: string): string => path.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, "~").replace(/^\/root(?=\/|$)/, "~");

/** Up to `limit` folders to press: what the person's agents use there, then what the machine ran in lately, once each, no home folder. */
export function folderChips(used: readonly string[], recent: readonly string[], limit = 4): string[] {
  const seen = new Set<string>();
  const chips: string[] = [];
  for (const path of [...used, ...recent]) {
    const clean = path.trim().replace(/(.)\/+$/, "$1");
    if (clean === "" || homeLike(clean) || seen.has(clean)) continue;
    seen.add(clean);
    chips.push(clean);
    if (chips.length === limit) break;
  }
  return chips;
}

export const machineState = (machine: Pick<Machine, "online" | "offlineSince">, day: (at: number) => string = shortDay): string =>
  machine.online ? "Online" : machine.offlineSince != null ? `Offline since ${day(machine.offlineSince)}` : "Offline";

const shortDay = (at: number): string => new Date(at).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: zoneOf() });

/** By a machine's name or a runtime's. */
export function shownMachines(mine: readonly Machine[], query: string): readonly Machine[] {
  const needle = query.trim().toLowerCase();
  return needle === "" ? mine : mine.filter((one) => [one.name, ...one.harnesses.map((each) => each.name)].some((word) => word.toLowerCase().includes(needle)));
}

export interface Draft {
  /** The picture was taken off, so none is suggested again. */
  bare?: boolean;
  fields: Fields;
  who: { choice: AccessChoice; people: string[] };
  /** Skills of the workspace it is made with. */
  skills: string[];
  approved: string[];
  upload: { file: File; url: string } | null;
  /** A copy of an agent with a picture keeps it until the person picks or removes one. */
  keepSource: boolean;
}
