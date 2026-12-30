import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { tmp } from "../../../scripts/tmp.js";
import { check, sleep, until, type World } from "./teamcheck.world.js";

const git = (dir: string, ...args: string[]): string =>
  execFileSync("git", ["-c", "user.name=ann", "-c", "user.email=ann@example.com", ...args], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

function repository(): string {
  const dir = tmp("team-repo-");
  git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "kept.txt"), "one\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "first");
  // Uncommitted, as a person's folder usually is.
  writeFileSync(join(dir, "kept.txt"), "one\ntwo\n");
  return dir;
}

export async function folders(w: World): Promise<void> {
  const ann = w.person("ann-fo");
  const mac = w.machine(ann, "mac");
  const daemon = await w.daemon(mac, { slots: 2 });
  const { w: ws } = await w.desk(ann, mac);
  const agent = async (name: string, cwd: string, mode?: string): Promise<any> =>
    (await w.call(ann, "POST", `/workspaces/${ws}/agents`, { name, machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd, ...(mode === undefined ? {} : { mode }) })).body;
  const give = async (agentId: string, description: string): Promise<{ task: string; number: number; run: string }> => {
    const made = (await w.call(ann, "POST", `/workspaces/${ws}/tasks`, { title: "t", description, agentId })).body;
    return { task: made.id, number: made.number, run: made.run.id };
  };
  const again = async (task: string, agentId: string, description: string): Promise<string> => {
    await w.call(ann, "PATCH", `/workspaces/${ws}/tasks/${task}`, { agentId: null, description });
    return (await w.call(ann, "PATCH", `/workspaces/${ws}/tasks/${task}`, { agentId })).body.run.id;
  };
  const read = async (run: string): Promise<any> => (await w.call(ann, "GET", `/workspaces/${ws}/runs/${run}`)).body;
  const reaches = (run: string, status: string): Promise<any> => until(async () => ((await read(run)).status === status ? read(run) : null), 5_000);
  const cancel = (run: string): Promise<unknown> => w.call(ann, "POST", `/workspaces/${ws}/runs/${run}/cancel`, {});

  const shared = tmp("team-shared-");
  const [first, second, elsewhere] = [await agent("Ada", shared), await agent("Bob", shared), await agent("Cy", tmp("team-other-"))];
  check("an agent works in the folder itself unless told otherwise", first.mode, "in_place");
  check("a mode nobody knows is refused", (await w.call(ann, "POST", `/workspaces/${ws}/agents`, { name: "x", machineId: mac.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd: shared, mode: "elsewhere" })).status, 400);

  let gate = join(tmp("team-gate-"), "open");
  const holder = await give(first.id, `fake:hold:${gate}`);
  await reaches(holder.run, "running");
  const waiter = await give(second.id, "fake:where");
  const waiting = await reaches(waiter.run, "waiting_folder");
  check("a second run in one folder waits, and says for whom", waiting?.waiting, { folder: basename(shared), by: "Ada" });
  check("without telling where on the disk that is", JSON.stringify(waiting ?? {}).includes(shared), false);
  check("and its agent is not shown as working", (await w.call(ann, "GET", `/workspaces/${ws}/agents`)).body.agents.find((one: any) => one.id === second.id)?.busy, false);
  check("a waiting run takes no slot", (await w.finished(ann, ws, (await give(elsewhere.id, "fake:where")).run))?.status, "succeeded");
  await cancel(waiter.run);
  check("cancelled while it waits, it is over at once", (await w.finished(ann, ws, waiter.run, 2_000))?.status, "cancelled");
  check("and the one it waited for works on", (await read(holder.run)).status, "running");

  const patient = await give(second.id, "fake:where");
  await reaches(patient.run, "waiting_folder");
  await w.restartTeam();
  await until(() => daemon.link.connected);
  await sleep(300);
  check("a wait outlives a restart of the server", (await read(patient.run)).status, "waiting_folder");
  writeFileSync(gate, "");
  const [held, came] = [await w.finished(ann, ws, holder.run), await w.finished(ann, ws, patient.run)];
  check("the folder free, the one that waited works", [held?.status, came?.status, came?.waiting], ["succeeded", "succeeded", null]);
  check("only after the other had ended", came !== null && held !== null && came.startedAt >= held.finishedAt - 50, true);
  check("in the folder itself, with nothing to hand over", [String(came?.text).includes(basename(shared)), came?.handover], [true, null]);

  const gone = await agent("Gone", join(shared, "nowhere"));
  const lost = await w.finished(ann, ws, (await give(gone.id, "fake:where")).run);
  check("a folder that is not there fails the run by name", [lost?.status, lost?.error?.code], ["failed", "folder_missing"]);
  const bare = await agent("Bare", shared, "worktree");
  check("and so does a copy of what is no repository", (await w.finished(ann, ws, (await give(bare.id, "fake:where")).run))?.error?.code, "not_a_repository");

  const repo = repository();
  const looks = (): string[] => [git(repo, "status", "--porcelain"), git(repo, "stash", "list"), git(repo, "rev-parse", "HEAD"), readFileSync(join(repo, "kept.txt"), "utf8")];
  const before = looks();
  const copier = await agent("Dee Dee", repo, "worktree");
  const work = await give(copier.id, "fake:write:made.txt");
  const made = await w.finished(ann, ws, work.run);
  const branch = `agent/dee-dee/${work.number}`;
  check("work in a copy comes back as a branch", [made?.status, made?.handover], ["succeeded", { branch, commits: 1, leftovers: null, kept: null }]);
  check("that holds it, over what the person had not committed", [git(repo, "show", `${branch}:made.txt`), git(repo, "show", `${branch}:kept.txt`)], ["from the agent", "one\ntwo"]);
  check("and the person's own folder is as it was", looks(), before);

  const next = await w.finished(ann, ws, await again(work.task, copier.id, "fake:write:more.txt"));
  check("the next run on the task goes on in the same conversation", [next?.status, next?.sessionId === made?.sessionId], ["succeeded", true]);
  check("and on the same branch", [next?.handover?.branch, git(repo, "show", `${branch}:made.txt`), git(repo, "show", `${branch}:more.txt`)], [branch, "from the agent", "from the agent"]);

  gate = join(tmp("team-gate-"), "open");
  const two = await Promise.all([give(copier.id, `fake:hold:${gate}`), give(copier.id, `fake:hold:${gate}`)]);
  check("two tasks work beside each other in copies of one folder", (await Promise.all(two.map((one) => reaches(one.run, "running")))).map((one) => one?.status), ["running", "running"]);
  writeFileSync(gate, "");
  check("and having changed nothing leave no branch", (await Promise.all(two.map((one) => w.finished(ann, ws, one.run)))).map((one) => [one?.status, one?.handover?.branch]), [["succeeded", null], ["succeeded", null]]);

  const strayed = await w.finished(ann, ws, (await give(copier.id, "fake:stray:stray.txt")).run);
  check("work left off the branch is asked back onto it", [strayed?.status, strayed?.handover?.branch !== null && git(repo, "show", `${strayed?.handover?.branch}:stray.txt`)], ["succeeded", "from the agent"]);

  const fell = await w.finished(ann, ws, (await give(copier.id, "fake:writecrash:half.txt")).run);
  check("an agent that fell still has its work handed over", [fell?.status, fell?.error?.code !== "handover_failed", git(repo, "show", `${fell?.handover?.branch}:half.txt`)], ["failed", true, "from the agent"]);

  const stopped = await give(copier.id, "fake:writehold:stopped.txt");
  await until(async () => String(JSON.stringify((await w.call(ann, "GET", `/workspaces/${ws}/runs/${stopped.run}/events`)).body)).includes("written"));
  await cancel(stopped.run);
  const halted = await w.finished(ann, ws, stopped.run);
  check("and so has one that was cancelled", [halted?.status, git(repo, "show", `${halted?.handover?.branch}:stopped.txt`)], ["cancelled", "from the agent"]);

  // The person and the agent both make one file: the next run is told, does nothing about it, and nothing is lost.
  writeFileSync(join(repo, "made.txt"), "from the person\n");
  const clash = await w.finished(ann, ws, await again(work.task, copier.id, "just look"));
  check("an agent given a conflict is told first", /resolve every conflict/.test(String(clash?.text)), true);
  check("left unfinished, the run fails and names what it kept", [clash?.status, clash?.error?.code, typeof clash?.handover?.kept === "string" && existsSync(clash.handover.kept)], ["failed", "handover_failed", true]);
  check("and the branch still has the earlier work", git(repo, "show", `${branch}:made.txt`), "from the agent");
  check("while the person's file is theirs", readFileSync(join(repo, "made.txt"), "utf8"), "from the person\n");
  await daemon.close();
}
