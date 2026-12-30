import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";
import { agentShares, branchLines, costCell, findSteps, flatSteps, hasLog, panelRuns, runCounts, runDays, runReason, runSums, stepKind, stepsWords, stoppedBy, type StepKind } from "../src/team/task/model.js";
import type { Run } from "../src/team/types.js";
import type { TailNode } from "../src/ui/tail.js";

process.stdout.write("\nthe team page: runs\n");
{
  const run = (status: Run["status"], queuedAt: number, more: Partial<Run> = {}): Run => ({
    id: `r${queuedAt}`, taskId: "t", agentId: "a", machineId: "m", status, attempt: 1, cancelling: false, queuedAt, startedAt: status === "queued" ? null : queuedAt,
    finishedAt: ["succeeded", "failed", "cancelled"].includes(status) ? queuedAt + 60_000 : null, text: null, error: null, sessionId: null, lastEvent: 0, ...more,
  });
  const usage = (costUsd: number | null, input = 100): Run["usage"] => ({ models: [{ model: "m1", input, output: 0, cacheRead: 0, cacheWrite: 0 }], costUsd });

  check("a cost has two decimals, a dash where unknown, and is never nought", [0.67, null, undefined, 0.004, 0.01, 2].map(costCell), ["$0.67", "—", "—", "<$0.01", "$0.01", "$2.00"]);
  check("a log is one that began and was not cleared", [run("running", 1), run("queued", 2), run("failed", 3, { logCleared: { at: 1, by: "x" } })].map(hasLog), [true, false, false]);

  const rows = (list: Run[], all = false): [string, number] => {
    const got = panelRuns(list, all);
    return [got.shown.map((one) => one.id).join(" "), got.more];
  };
  const ended = [1, 2, 3, 4, 5].map((n) => run("succeeded", n));
  check("the panel shows three: nothing, one, three, five", [rows([]), rows(ended.slice(0, 1)), rows(ended.slice(0, 3)), rows(ended), rows(ended, true)], [["", 0], ["r1", 0], ["r3 r2 r1", 0], ["r5 r4 r3", 2], ["r5 r4 r3 r2 r1", 2]]);
  check("active ones lead and are never cut", [rows([...ended, run("running", 0)]), rows([1, 2, 3, 4].map((n) => run("queued", n)).concat(ended.slice(0, 1).map((one) => ({ ...one, id: "old" }))))], [["r0 r5 r4", 3], ["r4 r3 r2 r1", 1]]);

  const repo = (commits: number, more: Record<string, unknown> = {}): NonNullable<Run["repositories"]>[number] => ({ repository: "h/a/app", branch: "x", commits, pushed: false, uncommitted: false, ...more }) as never;
  const left = (...runs: Run[]): [string, string][] => [...branchLines(runs)].map(([id, one]) => [id, one.line]);
  const did = (at: number, repositories: Run["repositories"], more: Partial<Run> = {}): Run => run("succeeded", at, { repositories, ...more });
  check("a branch is said by the newest run that names it, whose number is the whole branch's", left(did(1, [repo(2)]), did(3, [repo(4)]), did(2, [repo(4)])), [["r3", "app 4 commits, not pushed"]]);
  check("one with nothing left on it silences the older ones", left(did(1, [repo(2)]), did(2, [repo(0)])), []);
  check("another branch or repository is its own", left(did(1, [repo(1, { branch: "y", pushed: true })]), did(2, [repo(0, { uncommitted: true }), repo(2, { repository: "h/a/web", uncommitted: true })])), [["r2", "app uncommitted changes · web 2 commits, not pushed, uncommitted changes"], ["r1", "app 1 commit"]]);
  check("a run still going says nothing and silences nothing, a failed one says", left(did(1, [repo(1)], { status: "failed" }), did(2, [repo(3)], { status: "running" })), [["r1", "app 1 commit, not pushed"]]);
  const over = (at: number, branch: string | null, commits: number, leftovers: string | null): Run => run("succeeded", at, { handover: { branch, commits, leftovers, kept: null } });
  check("a copy's branch and the files saved beside it, with a branch or without", [left(over(1, "agent/x", 3, null)), left(over(1, "agent/x", 1, "refs/l")), left(over(1, null, 0, "refs/a"), over(2, null, 0, "refs/b")), left(over(1, null, 0, null))], [[["r1", "agent/x 3 commits"]], [["r1", "agent/x 1 commit, uncommitted files saved"]], [["r2", "uncommitted files saved"], ["r1", "uncommitted files saved"]], []]);
  check("the tooltip names the branch, one a line", branchLines([did(1, [repo(1), repo(1, { repository: "h/a/web" })])]).get("r1")?.title, "app x 1 commit, not pushed\nweb x 1 commit, not pushed");
  check("a guest, who is sent neither, reads nothing", left(run("succeeded", 1)), []);

  const all = [
    run("succeeded", 1, { usage: usage(0.67) }),
    run("failed", 2, { usage: usage(0.19, 300), agentId: "b" }),
    run("cancelled", 3, { usage: usage(null) }),
    run("cancelled", 4, { startedAt: null }),
    run("running", 5, { usage: usage(9) }),
    run("queued", 6),
  ];
  const sum = runSums(all);
  check("active runs are counted and left out of cost, tokens and time", [sum.runs, sum.failed, sum.stopped, sum.active, sum.finished, sum.priced, sum.costUsd, sum.seconds, sum.tokens?.input], [6, 1, 2, 2, 3, 2, 0.86, 180, 500]);
  check("the counts say only what there is", [runCounts(sum), runCounts({ failed: 0, stopped: 0, active: 0 }), runCounts({ failed: 0, stopped: 1, active: 0 })], ["1 failed · 2 stopped · 2 active", "", "1 stopped"]);
  check("agents by what they cost, with their share", agentShares(all).map((one) => [one.id, one.runs, one.costUsd, one.share]), [["a", 5, 0.67, 78], ["b", 1, 0.19, 22]]);
  check("days newest first, each with its own sums", runDays([run("succeeded", 10, { usage: usage(1) }), run("succeeded", 100_000, { usage: usage(null) })], (at) => (at < 1000 ? "one" : "two")).map((day) => [day.day, day.runs.length, day.seconds, day.costUsd]), [["two", 1, 60, null], ["one", 1, 60, 1]]);

  const history = [{ type: "event", kind: "run_cancelled", actor: { type: "person", id: "Rin" }, data: { runId: "r3" } }, { type: "comment" }];
  check("who stopped it is read from the history", [stoppedBy("r3", history)?.id, stoppedBy("r9", history)], ["Rin", null]);
  check("only a failed or stopped run has a reason", [
    runReason(run("cancelled", 1), "Rin"),
    runReason(run("cancelled", 1), null),
    runReason(run("cancelled", 1, { movedTo: "r2" }), "Rin"),
    runReason(run("failed", 1, { error: { code: "provider_overloaded", message: "x" } }), "Rin"),
    runReason(run("succeeded", 1), "Rin"),
  ], ["Stopped by Rin", "Stopped", "Handed over", "The provider is overloaded. Try again later.", null]);

  const text = (seq: number, words: string, thought = false): TailNode => ({ kind: "text", key: `t${seq}`, seq, role: "agent", thought, text: words, parentId: null });
  const tool = (seq: number, toolKind: string, title: string, command: string | null = null): TailNode =>
    ({ kind: "tool", key: `c${seq}`, seq, toolKind, title, rawInput: command === null ? null : { command }, locations: [], output: command === null ? null : ["3 passed"], changes: [], children: [] }) as unknown as TailNode;
  const group = { kind: "group", key: "g", seq: 2, children: [tool(2, "read", "Read a.ts"), tool(3, "edit", "Edit b.ts")] } as unknown as TailNode;
  const steps = flatSteps([text(1, "Looking"), group, tool(4, "execute", "Run tests", "pnpm test"), tool(5, "fetch", "Fetch"), text(6, "hmm", true), { kind: "update" } as unknown as TailNode]);
  check("groups are opened and what draws nothing is no step", steps.map(stepKind), ["words", "reading", "editing", "commands", "other", "thinking"]);
  const found = (query: string, ...kinds: StepKind[]): number[] => findSteps(steps, query, new Set(kinds)).map((one) => one.seq);
  check("search reads words, commands, paths and output; kinds add up", [found("look"), found("pnpm"), found("PASSED"), found("b.ts"), found("zzz"), found("", "words", "commands"), found("a.ts", "editing")], [[1], [4], [4], [3], [], [1, 4], []]);
  check("steps and tools are counted in words", [stepsWords(14, 5), stepsWords(1, 1), stepsWords(0, 0)], ["14 steps · 5 tools", "1 step · 1 tool", "0 steps · 0 tools"]);

  const source = (file: string): string => stripComments(srcFile(`team/${file}`));
  const panel = source("task/RunLog.tsx");
  check("the panel's stop asks in the card's words, and a row's state carries no tooltip of its own", [panel.includes('title="Stop this run?"'), panel.includes("It cannot be resumed."), /title=\{line\.words\}/.test(panel)], [true, true, false]);
  check("the window of runs opens a log and retries", [source("usage/TaskUsage.tsx").includes("<LogWindow"), source("usage/TaskUsage.tsx").includes('label="Retry"')], [true, true]);
}
