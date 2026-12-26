import { check } from "./webcheck.env.js";
import { srcFile } from "./webcheck.source.js";

const { faceOf, firstLines, nowOf, SECTIONS, shortFolder, tokenWords, weekOf, weekWords } = await import("../src/team/agents/overview/model.js");
const { href, parseRoute } = await import("../src/team/route.js");

process.stdout.write("\nthe team page: the page of an agent\n");
{
  check("no part of the address is the overview; a name of a section is it; waiting is resolved; any other is the first", [faceOf(undefined), faceOf(""), faceOf("runs"), faceOf("waiting"), faceOf("nonsense")], [null, null, "runs", "waiting", "settings"]);
  check("every address the nine tabs had is a section", ["settings", "instructions", "skills", "tools", "environment", "arguments", "access", "messengers", "runs"].map((one) => SECTIONS.includes(one as never)), Array(9).fill(true));
  check("a section's address is read back by the route", parseRoute(href.agentSection("g1", "skills")).sub, "skills");

  const run = (agentId: string, status: string, startedAt: number | null) => ({ agentId, status, startedAt, queuedAt: 100 });
  const task = (id: string, r: ReturnType<typeof run> | null) => ({ id, run: r }) as never;
  const now = nowOf("a", [task("1", run("a", "running", 50)), task("2", run("a", "running", 10)), task("3", run("a", "queued", null)), task("4", run("a", "waiting_folder", null)), task("5", run("b", "running", 1)), task("6", run("a", "succeeded", 1)), task("7", null)]);
  check("what it does now: running ones oldest first, and how many wait", [now.doing.map((one) => [(one.task as { id: string }).id, one.since]), now.waiting], [[["2", 10], ["1", 50]], 2]);
  check("nothing is both", nowOf("a", []), { doing: [], waiting: 0 });

  const DAY = 86_400_000;
  const at = 100 * DAY;
  const used = (n: number) => ({ models: [{ input: n, output: 0, cacheRead: 0, cacheWrite: 0 }], costUsd: null });
  const runs = [{ queuedAt: at - DAY, usage: used(1000) }, { queuedAt: at - 2 * DAY, usage: null }, { queuedAt: at - 8 * DAY, usage: used(5) }] as never;
  check("a week is counted from the runs read, with their tokens", weekOf(runs, false, at), { count: 2, tokens: 1000, exact: true });
  check("a page that is full of the week may hide more of it", [weekOf(runs, true, at).exact, weekOf([{ queuedAt: at - DAY, usage: null }] as never, true, at).exact], [true, false]);
  check("the words for a week", [weekWords({ count: 5, exact: true }), weekWords({ count: 50, exact: false }), tokenWords(null), tokenWords(2_100_000), tokenWords(2_100_000, false)], ["5", "50+", "Not reported", "2.1M", "2.1M+"]);
  check("the first lines skip the blank ones and say that it goes on", [firstLines("a\n\n b \nc", 2), firstLines("a", 2), firstLines("", 2)], [{ lines: ["a", " b "], more: true }, { lines: ["a"], more: false }, { lines: [], more: false }]);
  check("a long folder is its end, a short one whole", [shortFolder("/srv/reemoat"), shortFolder("/home/ada/work/site"), shortFolder("~/x")], ["/srv/reemoat", "…/work/site", "~/x"]);

  const page = srcFile("team/agents/AgentPage.tsx");
  check("the page is kept per agent, so its edits outlast a change of section", [/key=\{id\}/.test(srcFile("team/App.tsx")), page.includes("useState<Partial<Fields>>({})"), page.includes("visited.has(one)")], [true, true, true]);
  check("archiving is asked once more in a dialog that says what happens to the runs", [srcFile("team/agents/overview/acts.tsx").includes("Its unfinished runs are cancelled"), srcFile("team/agents/overview/acts.tsx").includes("<Modal")], [true, true]);
  check("the properties are the task page's rows, and model and effort are quiet picks written at once", [srcFile("team/agents/overview/AgentProps.tsx").includes("<PropRow"), srcFile("team/agents/overview/AgentProps.tsx").includes("<QuietPick")], [true, true]);
  const acts = srcFile("team/agents/overview/acts.tsx");
  const props = srcFile("team/agents/overview/AgentProps.tsx");
  check("moving to another machine waits for the settings to be drawn, not for a timer", [acts.includes("setTimeout"), page.includes("document.querySelector<HTMLElement>(\"[data-where]\")")], [false, true]);
  check("a secret shown goes when its section is left", [page.includes("active={one === section}"), srcFile("team/agents/EnvTab.tsx").includes("if (!active) setShown")], [true, true]);
  check("an archived agent's restore stands in the page, not in the header that cannot shrink", [srcFile("team/agents/overview/Header.tsx").includes("<Restore"), srcFile("team/agents/overview/Overview.tsx").includes("<Restore")], [false, true]);
  check("model and effort are left out where the answer carries neither", [props.includes("detail.model !== undefined &&"), props.includes("detail.effort !== undefined &&")], [true, true]);
  check("an agent that says it is working is not told to do nothing", srcFile("team/agents/overview/Overview.tsx").includes('agent.load === "working" ? "It is working."'), true);
}
