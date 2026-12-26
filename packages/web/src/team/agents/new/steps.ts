/** What the three steps of making an agent work out, apart from drawing them. No React, so the checks can run it. */
import type { AgentAccess, Machine } from "../../types";
import { EMPTY_FIELDS, homeLike, type AccessChoice, type Fields } from "../model";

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

/** Another machine has other folders, so the folder goes, unless it was typed before anybody had picked a machine. */
export function pickMachine(fields: Fields, machine: Machine, picked: boolean): Fields {
  if (machine.id === fields.machineId) return fields;
  return { ...withMachine(fields, machine), cwd: !picked && fields.cwd.trim() !== "" ? fields.cwd : "" };
}

/** Another runtime has models of its own. */
export function pickRuntime(fields: Fields, harness: string): Fields {
  return harness === fields.harness ? fields : { ...fields, harness, model: "", effort: "" };
}

/** What stays for "Make another": where it runs and in what folder, and nothing about who it was. */
export function anotherOf(fields: Fields): Fields {
  const { machineId, harness, cwd, mode } = fields;
  return { ...EMPTY_FIELDS, machineId, harness, cwd, mode };
}

export interface WhereProblems {
  runtime?: string;
  folder?: string;
}

export function whereProblems(fields: Fields, machine: Machine | undefined): WhereProblems {
  const problems: WhereProblems = {};
  if (machine === undefined) problems.runtime = "Choose a machine.";
  else if (machine.harnesses.length === 0) problems.runtime = "This machine has no runtime yet. Set one up on it, or choose another machine.";
  else if (fields.harness === "") problems.runtime = "Choose a runtime.";
  if (fields.cwd.trim() === "") problems.folder = "Choose a folder, or type its path on that machine.";
  else if (homeLike(fields.cwd)) problems.folder = "That is a home or system folder. Name a project's folder.";
  return problems;
}

export interface AboutProblems {
  name?: string;
  who?: string;
}

export function aboutProblems(fields: Fields, access: AgentAccess | null): AboutProblems {
  const problems: AboutProblems = {};
  if (fields.name.trim() === "") problems.name = "Give it a name.";
  if (access === null) problems.who = "Pick at least one person.";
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

export const runtimesWord = (n: number): string => (n === 0 ? "no runtime yet" : n === 1 ? "1 runtime" : `${n} runtimes`);

/** What has been chosen so far, for the foot. */
export function chosenWords(fields: Fields, machines: readonly Machine[]): string {
  const machine = machines.find((one) => one.id === fields.machineId);
  const runtime = machine?.harnesses.find((one) => one.id === fields.harness)?.name;
  return [runtime, machine?.name, fields.cwd.trim() === "" ? undefined : shortPath(fields.cwd.trim())].filter((one) => one !== undefined && one !== "").join(" · ");
}

export interface Draft {
  fields: Fields;
  who: { choice: AccessChoice; people: string[] };
  approved: string[];
  upload: { file: File; url: string } | null;
  /** A copy of an agent with a picture keeps it until the person picks or removes one. */
  keepSource: boolean;
}
