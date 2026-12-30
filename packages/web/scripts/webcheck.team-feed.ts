import { check } from "./webcheck.env.js";
import { feedBlocks, feedCounts, layout, newVisit, placeOf, press, runShape, seen, summaryWords, type Block, type Row } from "../src/team/task/feed.js";
import { eventWords, linkTasks, offeredTasks } from "../src/team/talk.js";
import { COLLAPSED_KEY, fold, readCollapsed } from "../src/team/comments/collapsed.js";
import type { Run, TimelineEntry } from "../src/team/types.js";

process.stdout.write("\nthe team page: the task's activity\n");
{
  const event = (id: string, at: number, kind: string, data: Record<string, unknown> = {}, actor = "u"): TimelineEntry => ({ type: "event", id, at, kind, actor: { type: "person", id: actor }, data });
  const run = (id: string, at: number, status: Run["status"] = "succeeded", extra: Partial<Run> = {}): Run => ({
    id, taskId: "t", agentId: "g", machineId: "m", status, attempt: 1, cancelling: false, queuedAt: at, startedAt: at, finishedAt: at + 1, text: null, error: null, sessionId: null, lastEvent: 0, ...extra,
  });
  const said = (id: string, at: number, extra: Record<string, unknown> = {}): TimelineEntry => ({
    type: "comment",
    comment: { id, taskId: "t", parentId: null, author: { type: "agent", id: "g" }, kind: "comment", text: id, mentions: [], runId: null, revision: 1, createdAt: at, editedAt: null, resolved: null, deleted: false, system: null, ...extra } as never,
  });
  const several = (count: number): TimelineEntry[] => Array.from({ length: count }, (_, at) => event(`e${at}`, at, "description", {}, `u${at}`));
  const rows = (block: Block | undefined): Row[] => (block?.kind === "group" ? block.rows : []);
  const kinds = (blocks: Block[]): string => blocks.map((one) => (one.kind === "group" ? `group:${one.rows.length}` : `${one.kind}:${one.key}`)).join(" ");
  const drawn = (count: number, last: boolean): string => {
    if (count === 0) return "none";
    const held = layout(rows(feedBlocks(several(count), [], "all")[0]), last, newVisit());
    return held.kind === "tail" ? `tail:${held.rows.length}+${held.hidden}` : `${held.kind}:${held.rows.length}`;
  };
  const counts = [0, 1, 2, 3, 4, 5, 9];
  check("between two cards one or two rows are plain and three or more are one line", counts.map((n) => drawn(n, false)), ["none", "plain:1", "plain:2", "folded:3", "folded:4", "folded:5", "folded:9"]);
  check("the end of the feed shows up to four whole, then the last four", counts.map((n) => drawn(n, true)), ["none", "plain:1", "plain:2", "plain:3", "plain:4", "tail:4+1", "tail:4+5"]);

  const two = [event("a", 1, "priority", { from: "none", to: "low" }, "x"), event("b", 2, "priority", { from: "low", to: "high" }, "y")];
  const same = [event("a", 1, "priority", { from: "none", to: "low" }), event("b", 2, "priority", { from: "low", to: "high" }), event("c", 3, "priority", { from: "high", to: "none" })];
  const merge = (entries: TimelineEntry[]): [string, number, number, number][] => rows(feedBlocks(entries, [], "all")[0]).map((row) => (row.kind === "event" ? [row.key, row.count, row.from, row.at] : [row.key, 1, row.from, row.at]));
  check("one actor's same kind is one row, from the first to the last change; two actors stay two", [merge(same), merge(two).length], [[["a", 3, 1, 3]], 2]);
  const labels = rows(feedBlocks([event("a", 1, "labels", { from: [], to: ["x"] }), event("b", 2, "labels", { from: ["x"], to: ["x", "y"] }), event("c", 3, "labels", { from: ["x", "y"], to: ["y"] })], [], "all")[0]);
  check("labels added one after another are one row with all of them and no count; a removal is its own", labels.map((row) => (row.kind === "event" ? [row.labels, row.count] : null)), [[{ added: true, ids: ["x", "y"] }, 1], [{ added: false, ids: ["x"] }, 1]]);
  const dates = rows(feedBlocks([event("a", 1, "dates", { from: { startOn: null, dueOn: null }, to: { startOn: "2026-12-27", dueOn: "2026-12-30" } })], [], "all")[0]);
  check("a change of both dates is a row for each", dates.map((row) => (row.kind === "event" ? row.date : null)), ["startOn", "dueOn"]);
  check("taking a person off as an agent is put on is one row", rows(feedBlocks([event("a", 5, "agent", { from: null, to: "g" }), event("b", 6, "person", { from: "u", to: null })], [], "all")[0]).map((row) => row.key), ["a"]);

  check("a card parts two groups", kinds(feedBlocks([...several(2), said("c", 5), event("z", 9, "description")], [], "all")), "group:2 thread:c group:1");
  const quiet = run("q", 3);
  const spoke = run("s", 4);
  const failed = run("f", 5, "failed");
  const handed = run("h", 6, "succeeded", { handover: { branch: "agent/x", commits: 1, leftovers: null, kept: null } });
  const entries = [event("a", 1, "status", { from: "todo", to: "in_progress" }), event("b", 2, "description"), said("c", 4, { runId: "s" }), event("x", 7, "run_cancelled", { runId: "f" })];
  const all = [quiet, spoke, failed, handed];
  check("a quiet run is a row, one with a comment has no line, a failed one is a card, and a branch it left changes nothing", [runShape(quiet, false), runShape(spoke, true), runShape(failed, true), runShape(handed, true), runShape(handed, false)], ["quiet", "none", "card", "none", "quiet"]);
  check("the feed with them, the stopping told by its card and not drawn", kinds(feedBlocks(entries, all, "all")), "group:3 thread:c run:f group:1");
  check("the card says who stopped it", feedBlocks(entries, all, "all").flatMap((one) => (one.kind === "run" && one.key === "f" ? [one.stoppedBy?.id] : [])), ["u"]);
  check("Comments keeps the failed run's card and no rows", kinds(feedBlocks(entries, all, "comments")), "thread:c run:f");
  check("Events is every event and quiet run flat", kinds(feedBlocks(entries, all, "events")), "group:5");
  check("the filter's counts", feedCounts(entries, all), { comments: 1, events: 5 });
  check("the folded line's words, with and without a status and a quiet run", [summaryWords(rows(feedBlocks(entries, all, "all")[0]), () => "In progress"), summaryWords(rows(feedBlocks(several(4), [], "all")[0]), () => "")], ["Status: In progress · 1 quiet run · 3 events", "4 events"]);
  check("where a run stands: its own line, or the comment it wrote", [placeOf(quiet, entries), placeOf(spoke, entries), placeOf(failed, entries)], [{ runId: "q" }, { commentId: "c" }, { runId: "f" }]);

  // A run a comment started stands in that comment's thread.
  const talk = [said("t1", 10), event("d", 11, "description"), event("d2", 40, "title"), said("r1", 20, { parentId: "t1" }), said("r2", 22, { parentId: "t1" }), said("t2", 30)];
  const by = (id: string, at: number, trigger: string | null, status: Run["status"] = "running", extra: Partial<Run> = {}): Run => run(id, at, status, { triggerCommentId: trigger, commentIds: trigger === null ? [] : [trigger], ...extra });
  const nested = (blocks: Block[]): string => blocks.flatMap((one) => (one.kind === "thread" ? one.runs.map((held) => `${one.key}/${held.after}:${held.run.id}`) : [])).join(" ");
  const each = (["queued", "claimed", "waiting_folder", "running", "failed", "cancelled"] as const).map((status) => feedBlocks(talk, [by("n", 21, "r1", status)], "all"));
  check("in any state it is a row under its comment and no card", [...new Set(each.map((one) => `${nested(one)} | ${kinds(one)}`))], ["t1/r1:n | thread:t1 group:1 thread:t2 group:1"]);
  check("Comments draws it so too, Events not at all", [nested(feedBlocks(talk, [by("n", 21, "r1")], "comments")), kinds(feedBlocks(talk, [by("n", 21, "r1")], "events"))], ["t1/r1:n", "group:2"]);
  check("one started by anything else, or by a comment that is not held, keeps its card", [by("n", 35, null), by("n", 35, "zz")].map((one) => `${nested(feedBlocks(talk, [one], "all"))}|${kinds(feedBlocks(talk, [one], "all"))}`), Array(2).fill("|thread:t1 group:1 thread:t2 run:n group:1"));
  check("a reply that joined a waiting run takes it under itself, one of another thread does not", [["r1", "r2"], ["r2", "r1"], ["r1", "t2"], []].map((ids) => nested(feedBlocks(talk, [by("n", 21, "r1", "queued", { commentIds: ids })], "all"))), ["t1/r2:n", "t1/r2:n", "t1/r1:n", "t1/r1:n"]);
  check("without a comment of its own the first it was given places it", nested(feedBlocks(talk, [by("n", 21, null, "queued", { triggerCommentId: undefined, commentIds: ["t2"] })], "all")), "t2/t2:n");
  check("several under one comment stand as they were queued", nested(feedBlocks(talk, [by("late", 29, "r1"), by("soon", 21, "r1", "failed")], "all")), "t1/r1:soon t1/r1:late");
  check("one that ended with a comment has no line, a quiet one is an event", [feedBlocks([...talk, said("ans", 25, { parentId: "t1", runId: "n" })], [by("n", 21, "r1", "succeeded")], "all"), feedBlocks(talk, [by("n", 21, "r1", "succeeded")], "all")].map((one) => `${nested(one)}|${kinds(one)}`), ["|thread:t1 group:1 thread:t2 group:1", "|thread:t1 group:2 thread:t2 group:1"]);
  const line = said("sys", 24, { parentId: "t1", kind: "system", author: { type: "system", id: "system" }, system: { code: "run_failed", runId: "n", detail: {} } });
  const told = feedBlocks([...talk, line, event("st", 41, "run_cancelled", { runId: "n" })], [by("n", 21, "r1", "failed", { commentIds: ["r1", "sys"] })], "all");
  check("its failure is told once, by the row, which also says who stopped it", [told.flatMap((one) => (one.kind === "thread" ? one.thread.replies.map((reply) => reply.id) : [])), kinds(told), nested(told), told.flatMap((one) => (one.kind === "thread" ? one.runs.map((held) => held.stoppedBy?.id) : []))], [["r1", "r2"], "thread:t1 group:1 thread:t2 group:1", "t1/r2:n", ["u"]]);
  check("a lone system line holds no run", kinds(feedBlocks([said("sys", 1, { kind: "system", system: { code: "not_started", runId: null, detail: {} } })], [by("n", 2, "sys", "queued")], "all")), "group:1 run:n");
  check("the way to it is its own line, wherever it stands", placeOf(by("n", 21, "r1"), talk), { runId: "n" });

  // What is being read never folds.
  const visit = newVisit();
  const group = (count: number): Row[] => rows(feedBlocks(several(count), [], "all")[0]);
  const draw = (count: number, last: boolean, wanted: string | null = null): string => {
    const held = layout(group(count), last, visit, wanted);
    seen(visit, held);
    return held.kind;
  };
  check("a group drawn open stays open when more arrives and when a card follows", [draw(3, true), draw(6, true), draw(6, false)], ["plain", "open", "open"]);
  press(visit, group(6), false);
  const shut = draw(7, false);
  check("until its line is pressed, and a link into it opens it", [shut, draw(7, false, "e1")], ["folded", "open"]);
  const tail = newVisit();
  seen(tail, layout(group(9), true, tail));
  const after = layout(group(9), false, tail);
  check("the end that showed its last four still does when a card follows", [after.kind, after.kind === "tail" ? after.hidden : 0], ["tail", 5]);

  const names = { person: (id: string) => (id === "u" ? "Rin" : "Ada"), agent: () => "Builder", project: () => "Daemon", status: (key: string) => key.toUpperCase(), task: () => "RMT-4", label: () => "x" };
  const words = (kind: string, data: Record<string, unknown>): string => eventWords({ type: "event", id: "h", at: 0, kind, actor: { type: "person", id: "u" }, data }, names);
  check("the words of a row", [
    words("status", { from: "backlog", to: "todo" }), words("priority", { from: "medium", to: "none" }), words("person", { to: "u" }), words("agent", { from: "g", to: null }),
    words("title", { from: "a", to: "b" }), words("title", { to: "b" }), words("project", { to: "p" }), words("dates", { from: { startOn: null, dueOn: "2000-01-01" }, to: { startOn: null, dueOn: null } }),
    words("blockers", { from: [], to: ["t"] }), words("parent", { to: "t" }),
  ], [
    "Rin changed status from BACKLOG to TODO", "Rin changed priority from Medium to No priority", "Rin assigned it to themselves", "Rin removed the assignee",
    "Rin renamed it from “a” to “b”", "Rin renamed it to “b”", "Rin moved it to the project Daemon", "Rin removed the due date",
    "Rin made it wait for RMT-4", "Rin made it a subtask of RMT-4",
  ]);

  const link = (text: string): string => linkTasks(text, (key) => (key === "RMT-4" ? "#/t" : null));
  const left = ["xRMT-4", "RMT-4x", "RMT-44", "a/RMT-4", "`RMT-4`", "```\nRMT-4\n```", "[see RMT-4](https://a.example/x)", "https://a.example/?k=RMT-4", "[x](#/RMT-4)", "RMT-9"];
  check("a known key standing alone is a link; inside a word, code, a link or unknown it is left", [link("see RMT-4, then (RMT-4)."), left.map(link)], ["see [RMT-4](#/t), then ([RMT-4](#/t)).", left]);
  const tasks = [{ key: "RMT-4", title: "Sessions" }, { key: "RMT-12", title: "Restart sessions" }];
  check("`@` offers tasks from two letters, by key then title", [offeredTasks(tasks, "r"), offeredTasks(tasks, "rm").length, offeredTasks(tasks, "start").map((one) => one.key)], [[], 2, ["RMT-12"]]);

  check("folded threads are kept newest last and no more than 300", [fold(["a", "b"], ["a"], true), fold(["a", "b"], ["a"], false), fold(Array.from({ length: 300 }, (_, n) => `k${n}`), ["new"], true).length, readCollapsed("{"), COLLAPSED_KEY], [["b", "a"], ["b"], 300, [], "reemoat.team.collapsed"]);
}
