import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { textOf } from "../../git.js";
import type { Git } from "./git.js";

/** Two hidden refs a branch of ours: who it belongs to, and the last of the person's states it was built over. */
export const ownerRef = (branch: string): string => `refs/reemoat/owner/${branch}`;
export const baseRef = (branch: string): string => `refs/reemoat/base/${branch}`;
/** The uncommitted files the branch's last run left, as a commit. */
export const leftRef = (branch: string): string => `refs/reemoat/left/${branch}`;

export function branchName(agent: string, conversation: string): string {
  const slug = agent.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "") || "agent";
  const about = conversation.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64) || "work";
  return `agent/${slug}/${about}`;
}

export async function writeOwner(git: Git, dir: string, branch: string, owner: string): Promise<void> {
  const scratch = await mkdtemp(join(tmpdir(), "reemoat-owner-"));
  try {
    const file = join(scratch, "owner");
    await writeFile(file, owner);
    await git.setRef(dir, ownerRef(branch), await git.text(dir, ["hash-object", "-w", "--no-filters", file]));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** Hidden refs outlive a branch its person deleted until the next run here. */
export async function dropStale(git: Git, dir: string): Promise<void> {
  const names = textOf(await git.run(dir, ["for-each-ref", "--format=%(refname)", "refs/reemoat/owner", "refs/reemoat/base", "refs/reemoat/left", "refs/heads"])).split("\n");
  const present = new Set(names.filter((name) => name.startsWith("refs/heads/")).map((name) => name.slice("refs/heads/".length)));
  for (const name of names) {
    const branch = /^refs\/reemoat\/(?:owner|base|left)\/(.+)$/.exec(name)?.[1];
    if (branch !== undefined && !present.has(branch)) await git.dropRef(dir, name);
  }
}

export interface Chosen {
  branch: string;
  /** Where the branch stands now, null where it is to be made. */
  tip: string | null;
  /** The commit the agent's earlier work stands on, null to begin from the person's HEAD. */
  from: string | null;
  base: string | null;
}

export async function chooseBranch(git: Git, dir: string, wanted: string, owner: string, run: string, head: string): Promise<Chosen> {
  const fingerprint = createHash("sha256").update(owner).digest("hex").slice(0, 8);
  const tail = run.slice(-12).replace(/[^A-Za-z0-9_-]+/g, "-");
  const fresh = (branch: string): Chosen => ({ branch, tip: null, from: null, base: null });
  for (const branch of [wanted, `${wanted}-${fingerprint}`, `${wanted}-${tail}`]) {
    const tip = await git.commitOf(dir, `refs/heads/${branch}`);
    if (tip === null) return fresh(branch);
    const held = await git.find(dir, ["cat-file", "blob", ownerRef(branch)]);
    const base = await git.commitOf(dir, baseRef(branch));
    if (held !== owner || base === null || !(await git.contains(dir, tip, base))) continue;
    const merged = await git.contains(dir, head, tip);
    const open = (await git.text(dir, ["for-each-ref", "--format=%(worktreepath)", `refs/heads/${branch}`])) !== "";
    if (!open) return merged ? { branch, tip, from: null, base: null } : { branch, tip, from: tip, base };
    // Open in another copy: a branch of this run's own, off the last commit there.
    for (let n = 1; n <= 16; n += 1) {
      const other = `${branch}-${tail}${n === 1 ? "" : `-${n}`}`;
      if ((await git.commitOf(dir, `refs/heads/${other}`)) !== null) continue;
      return merged ? fresh(other) : { branch: other, tip: null, from: tip, base };
    }
  }
  return fresh(`${wanted}-${tail}-${fingerprint}`);
}
