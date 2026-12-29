import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";
import { addGroups, errorDetail, runLine, standingSections, startedBy, wakeLine } from "../src/team/task/model.js";

const source = (file: string): string => stripComments(srcFile(`team/${file}`));

process.stdout.write("\nthe team page: the task page\n");
{
  const row = source("task/PropRow.tsx");
  const props = source("task/Props.tsx");
  const ties = source("task/Ties.tsx");
  const page = source("task/TaskPage.tsx");
  const activity = source("task/Activity.tsx");
  const editable = source("task/Editable.tsx");
  check("a property row knows nothing of tasks", [/from "\.\.\/(context|types|store|api)/.test(row), /\b(task|agent|project)s?\b/i.test(row)], [false, false]);
  check("no property is a native date field or a boxed dropdown", [/type="date"/.test(props + ties), /\bDropdown\b|\bFIELD\b/.test(props + ties)], [false, false]);
  check("status, assignee and priority are rows with no condition; the others are shown once set and stay; relations and the parent have no row", [
    /<PropRow name="Status">/.test(props),
    /<PropRow name="Assignee">/.test(props),
    /<PropRow name="Priority">/.test(props),
    ["project", "start", "due", "labels", "stage"].filter((key) => !props.includes(`shown("${key}")`)),
    ["Parent", "Waits for", "Blocks", "Duplicate of"].filter((name) => props.includes(`<PropRow name="${name}">`)),
  ], [true, true, true, [], []]);
  check("an unset property is offered in one menu, put in its row and its pick opened there", [/<ActionMenu\b/.test(props), /seen\.add\(key\)/.test(props), /\[data-prop="\$\{WORD\[opening\]\}"\] button/.test(props), /onRelation\(key\)/.test(props), /kind="parent"/.test(props)], [true, true, true, true, true]);
  check("the assignee list is searched and ends in the two pages", [/search\s*\n?\s*onChange/.test(props) || /\bsearch\b/.test(props), /Squad’s page/.test(props), /Agent’s page/.test(props)], [true, true, true]);
  check("an overdue day is red and says so by title, with no second line", [/tone=\{late \? "late" : "normal"\}/.test(props), /title=\{late \? "Overdue"/.test(props), /text-2xs font-medium text-danger/.test(props)], [true, true, false]);
  check("a stage is a pick, and no field is drawn at rest", [/label="Stage"/.test(props), /type="number"|FIELD/.test(props)], [true, false]);
  const follow = source("task/Followers.tsx");
  check("followers stand at Activity's heading, a pick of people on their faces, and have no row in the panel", [/<Follow key=\{task\.id\} task=\{task\}/.test(activity), /label="Followers"/.test(follow), /Followers/.test(props)], [true, true, false]);
  check("collapsing threads is in the page's menu and only where there is a thread", [/Collapse threads/.test(activity), /threads: threads\.length === 0 \? null/.test(page), /Collapse threads/.test(source("task/taskMenu.tsx"))], [false, true, true]);
  const panel = source("task/Panel.tsx");
  check("an empty wake-ups section is not drawn and the panel's Add menu makes one", [/standing\.includes\("wakeups"\)|<Fold id="wakeups"/.test(panel), /onWakeup/.test(panel), /Add a wake-up/.test(page)], [true, true, false]);
  check("the body of the page holds no wake-ups, launches, pull requests or usage", ["<Wakeups", "<LaunchesSection", "<PullsBlock", "<PullsSection", "<TaskUsageBlock", "<RunLog"].filter((one) => page.includes(one)), []);
  check("the description is read and written in one box, its text stays text and a small button is the keyboard's way in", [/<ProseBox\b[^>]*from=\{drawn\.current\}/.test(editable) && /<ProseRead\b/.test(editable) && /pointerup/.test(editable), /role="button"/.test(editable), /label=\{`Edit \$\{label\.toLowerCase\(\)\}`\}/.test(editable)], [true, false, true]);
  check("the box is sized by what lies in it, never measured, and is focused without scrolling; the unsaved row stands only after a failure", [/scrollHeight/.test(editable), /preventScroll: true/.test(editable), /autoFocus/.test(editable), /Not saved yet/.test(editable)], [false, true, false, false]);
  const keys = source("task/keys.ts");
  check("a key finds the button on the row or on the button itself, and an unset property is asked for by event", [/button\[data-key=/.test(keys), /ADD_EVENT/.test(keys), /ADD_EVENT/.test(props)], [true, true, true]);
  check("Enter in the labels search takes what was typed: nothing when empty, the exact name, then the new one", [/typed/.test(ties), /needle === "" \? undefined : \(exact \?\? made/.test(ties)], [true, true]);
  check("overdue is a word in the row, a duplicate is undone from the page, and both picks say what a status does", [/>Overdue</.test(props), /Not a duplicate/.test(page), /removes the mark/.test(source("task/Relations.tsx"))], [true, true, true]);
  check("attach and react stand on one line under the description", /<AttachButton onPick=\{attach\} \/>\}\s*<Reactions/.test(page), true);
}

process.stdout.write("\nthe team page: what the task's panel and runs say\n");
{
  const run = (extra: Record<string, unknown>) => ({ id: "r", status: "succeeded", attempt: 1, triggerCommentId: null, commentIds: [], ...extra }) as never;
  const why = (cause: string | undefined, step?: string) => startedBy(run({ ...(cause === undefined ? {} : { cause }), ...(step === undefined ? {} : { step }) }), null, (key) => (key === "review" ? "Review" : key));
  check("what started a run is said in words for every cause, and an unknown one is never empty", [
    why("assign"), why("status"), why("retry"), why("blockers_done"), why("child_done"), why("wakeup"), why("autopilot"), why("quick"), why("chat"), why("connected"), why("comment"), why("step", "review"), why("step"), why(undefined), why("something_new"),
    startedBy(run({ cause: "comment" }), "**@Builder** please look at the failing replay test again today", (key) => key),
  ], [
    "Assigned", "Moved out of the backlog", "Retry", "Blocker done", "Subtasks finished", "Wake-up", "Autopilot", "Quick action", "Asked in chat", "App connected", "A comment", "Step: Review", "Next step", "Started", "Something new",
    "Please look at the failing replay test…",
  ]);
  check("a run's one line has a state and words for every status", ["queued", "waiting_folder", "running", "succeeded", "failed", "cancelled"].map((status) => {
    const line = runLine(run({ status, error: null, cancelling: false }), "Reading a file");
    return [line.state, line.words !== ""].join();
  }), ["waiting,true", "waiting,true", "live,true", "done,true", "failed,true", "stopped,true"]);
  check("only what holds something is a section", [standingSections({ wakeups: 0, launches: 0, pulls: 0, runs: 0 }), standingSections({ wakeups: 2, launches: 0, pulls: 1, runs: 3 })], [["properties"], ["properties", "wakeups", "pulls", "runs"]]);
  check("`+ Add` has two groups, offers only what can be added and draws no empty group", [
    addGroups(new Set(["project", "stage", "pull", "wakeup"])).map((one) => [one.title, one.keys.join()].join(":")),
    addGroups(new Set(["due"])).map((one) => one.title),
    addGroups(new Set()),
  ], [["Properties:project,stage", "Linked:wakeup,pull"], ["Properties"], []]);
  check("an opened run says its error again only where there is more to it", [
    errorDetail("the agent's process exited", "The agent's program ended before it finished"),
    errorDetail("exit code 137", "The agent's program ended before it finished"),
    errorDetail("boom", "boom"),
    errorDetail("x".repeat(80), "x".repeat(80))?.length,
  ], [null, "exit code 137", null, 80]);
  check("a failed run's line in a thread is left out by its run where the feed has that run", /code === "run_failed" && carded\.has\(one\.system\.runId/.test(source("task/feed.ts")), true);
  const now = new Date(2026, 11, 28, 12, 0).getTime();
  const rule = (extra: Record<string, unknown>) => wakeLine({ enabled: true, problem: null, pausedReason: null, disabledAt: null, expiredAt: null, nextAt: null, ...extra } as never, now);
  check("a wake-up's second line is the next time, Off, or in red why it cannot wake", [
    rule({ nextAt: now + 3_600_000 }), rule({ disabledAt: now, disabledBy: null }), rule({ problem: "The agent was archived" }).tone,
  ], [{ words: "Next: today 13:00", tone: "muted" }, { words: "Off", tone: "muted" }, "danger"]);
  const drawn = ["task/TaskPage.tsx", "task/Activity.tsx", "task/Props.tsx", "task/Panel.tsx", "task/RunBlock.tsx", "task/RunLog.tsx", "comments/Thread.tsx"].map(source).join("\n");
  // The run log says tokens in a row's tooltip and nowhere drawn.
  check("no Usage block, and no tokens drawn outside the windows of runs", [/TaskUsageBlock/.test(drawn), /\btokens?\b/i.test(["task/TaskPage.tsx", "task/Activity.tsx", "task/Props.tsx", "task/Panel.tsx", "task/RunBlock.tsx", "comments/Thread.tsx"].map(source).join("\n"))], [false, false]);
  const thread = source("comments/Thread.tsx");
  check("resolving a thread is only ever a row of a menu", [...thread.matchAll(/.{0,60}"Resolve thread"/g)].map((hit) => /label: $/.test(hit[0].slice(0, -"\"Resolve thread\"".length))), [true]);
}
