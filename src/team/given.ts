import { mkdirSync, rmSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

import type { TeamClaimedSkill, TeamRunGiven } from "@reemoat/protocol";

import { endLeftServers } from "./ext.js";

/** What a run's agent is given as files: under the daemon's state, never in the working folder, gone with the run. */

export interface SkillBundle {
  name: string;
  description: string;
  text: string;
  files: { path: string; content: string }[];
}

export interface Laid {
  /** Appended to the run's prompt; empty when there is nothing to say. */
  note: string;
  given: TeamRunGiven;
}

const MAIN_FILE = "SKILL.md";
const SLUG_MAX = 64;
const SAID_MAX = 1_000;
const PRIVATE = { mode: 0o600, flag: "wx" } as const;

const oneLine = (text: string): string => [...text.replace(/\s+/g, " ").trim()].slice(0, SAID_MAX).join("");

function slugOf(name: string, taken: Set<string>): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, SLUG_MAX).replace(/^-+|-+$/g, "") || "skill";
  let slug = base;
  for (let n = 2; taken.has(slug); n += 1) slug = `${base}-${n}`;
  taken.add(slug);
  return slug;
}

/** The main file with its header's `name` set to the folder's, and a header where it has none. */
function headed(text: string, slug: string, description: string): { text: string; manual: boolean } {
  const found = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?=\r?\n|$)/.exec(text);
  if (found === null) return { text: `---\nname: ${slug}\ndescription: ${JSON.stringify(oneLine(description))}\n---\n${text}`, manual: false };
  const lines = (found[1] as string).split(/\r?\n/);
  const at = lines.findIndex((line) => /^name:/.test(line));
  if (at === -1) lines.unshift(`name: ${slug}`);
  else {
    let more = 1;
    while (/^[ \t]/.test(lines[at + more] ?? "")) more += 1;
    lines.splice(at, more, `name: ${slug}`);
  }
  const manual = lines.some((line) => /^disable-model-invocation:[ \t]*["']?true["']?[ \t]*$/i.test(line));
  return { text: `---\n${lines.join("\n")}\n---${text.slice(found[0].length)}`, manual };
}

/** The server checked the path; a machine writes by its own reading of it. */
function inside(folder: string, path: string): string {
  const parts = path.split("/");
  const plain = !path.includes("\\") && !path.includes("\u0000") && !/^[A-Za-z]:/.test(path) && parts.every((part) => part !== "" && part !== "." && part !== "..");
  const at = resolve(folder, path);
  if (!plain || !at.startsWith(folder + sep) || path.toLowerCase() === MAIN_FILE.toLowerCase()) throw new Error("a skill's file has a path this machine will not write");
  return at;
}

export class Given {
  private constructor(private readonly root: string) {}

  /** What a daemon that died left here is emptied. */
  static open(options: { root: string }): Given {
    const root = resolve(options.root);
    // Their records go with the folder, so the processes they name are ended first.
    endLeftServers(root);
    rmSync(root, { recursive: true, force: true });
    mkdirSync(root, { recursive: true, mode: 0o700 });
    return new Given(root);
  }

  /** The run's own folder, made if it is not there. */
  async folder(runId: string): Promise<string> {
    const folder = join(this.root, runId);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    return folder;
  }

  async lay(runId: string, skills: TeamClaimedSkill[], load: (skillId: string) => Promise<SkillBundle>): Promise<Laid> {
    const given: TeamRunGiven = { instructions: true, skills: [], servers: [], not: [] };
    const listed: string[] = [];
    const taken = new Set<string>();
    for (const skill of skills) {
      const bundle = await load(skill.id);
      const slug = slugOf(bundle.name, taken);
      const folder = join(this.root, runId, "skills", slug);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const main = headed(bundle.text, slug, bundle.description);
      await writeFile(join(folder, MAIN_FILE), main.text, PRIVATE);
      for (const file of bundle.files) {
        const at = inside(folder, file.path);
        await mkdir(dirname(at), { recursive: true, mode: 0o700 });
        await writeFile(at, file.content, PRIVATE);
      }
      given.skills.push({ id: skill.id, revision: skill.revision });
      if (main.manual && !skill.picked) continue;
      const about = oneLine(bundle.description);
      const picked = skill.picked ? "\n  You were asked to use this one: use it." : "";
      listed.push(`- ${oneLine(bundle.name)}${about === "" ? "" : `: ${about}`}\n  ${join(folder, MAIN_FILE)}${picked}`);
    }
    const note = listed.length === 0 ? "" : `Skills for this run. Read a skill's file when it applies; its other files are beside it.\n${listed.join("\n")}`;
    return { note, given };
  }

  remove(runId: string): void {
    rmSync(join(this.root, runId), { recursive: true, force: true });
  }
}
