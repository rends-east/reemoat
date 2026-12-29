import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { standing, moreWords, rowsOf } = await import("../src/team/people/Machines.js");

process.stdout.write("\nthe team page: the machines\n");
{
  const seen = (online: boolean, offlineSince: number | null = null) => ({ online, offlineSince });
  check("a linked machine is online", standing({ own: { enrolled: true, overLimit: false }, seen: seen(true) }), { text: "Online", danger: false });
  check("one the limit switched off says so, in red, even when it is linked", standing({ own: { enrolled: true, overLimit: true }, seen: seen(true) }), { text: "Over your machine limit", danger: true });
  check("one never linked is not set up", standing({ own: { enrolled: false, overLimit: false }, seen: null }), { text: "Not set up yet", danger: false });
  check("an offline one without a date says only that", standing({ own: { enrolled: true, overLimit: false }, seen: seen(false) }), { text: "Offline", danger: false });
  check("another's machine has no setup to speak of", standing({ own: null, seen: seen(false) }).text, "Offline");
  check("an offline one with a date names the day", standing({ own: null, seen: seen(false, Date.UTC(2026, 11, 17, 12)) }).text.startsWith("Offline since Dec 17"), true);
  check("past four, a number; up to four, nothing", [moreWords(2, 4), moreWords(4, 4), moreWords(6, 4), moreWords(5, 3)], [null, null, "+2", "+2"]);
  const team = [
    { id: "a", name: "a", online: true, mine: true, harnesses: [] },
    { id: "b", name: "b", online: true, mine: false, harnesses: [] },
  ];
  const own = [
    { id: "a", name: "a", enrolled: true, overLimit: false },
    { id: "n", name: "n", enrolled: false, overLimit: false },
  ];
  const rows = rowsOf(own, team);
  check("yours are the account's, with what the workspace sees; others are the workspace's", [rows.yours.map((one) => [one.id, one.seen !== null]), rows.others.map((one) => one.id)], [[["a", true], ["n", false]], ["b"]]);
  const source = stripComments(srcFile("team/people/Machines.tsx"));
  check("the list is one Table in two groups, led by a link", [source.includes("<Table"), source.includes("Others in this workspace"), source.includes("href={where}")], [true, true, true]);
  check("destroying is the last line of the menu, red, after a line", source.includes('{ kind: "line" },\n    { kind: "act", label: "Remove…"') && source.includes("danger: true"), true);
  const page = stripComments(srcFile("team/machine/MachinePage.tsx"));
  check("a machine's page leads back to the list and has the same acts", [page.includes("Machines</a>"), page.includes("<MachineMenu")], [true, true]);
  const analytics = stripComments(srcFile("team/usage/AnalyticsPage.tsx"));
  check("analytics has quiet picks and a segmented control for what it shows", [analytics.includes("<QuietPick"), analytics.includes('<Segments label="What to show"'), analytics.includes("<Dropdown")], [true, true, false]);
}

{
  const team = [
    { id: "a", name: "a", online: true, mine: true, harnesses: [] },
    { id: "b", name: "b", online: true, mine: false, harnesses: [] },
  ];
  const rows = rowsOf(null, team);
  check("with the account server silent, the workspace's machines are still drawn, yours among them", [rows.yours.map((one) => one.id), rows.yours.every((one) => one.mine && one.own === null), rows.others.map((one) => one.id)], [["a"], true, ["b"]]);
  const source = stripComments(srcFile("team/people/Machines.tsx"));
  check("the list does not wait on the account server's answer to be drawn", [source.includes("own === null && failed === null"), source.includes("failed === null && <p aria-busy")], [true, false]);
  check("a rename is kept on leaving the field", source.includes("onBlur={() => void save()}"), true);
  check("usage is asked only when drawn and seen, and again at a run's end", [source.includes("!drawn || !seen"), source.includes("state.runTick"), source.includes("setBeat")], [true, true, false]);
  const links = ["views/FirstSteps.tsx", "usage/PlansPanel.tsx", "machine/MachinePage.tsx"].map((file) => stripComments(srcFile(`team/${file}`)));
  check("no link to adding or managing machines leads to the agents list", links.map((one) => one.includes('href.section("team")')), [false, false, false]);
  check("the first step opens the machines page with the dialog", links[0]!.includes("href.addMachine") && stripComments(srcFile("team/usage/RuntimesPage.tsx")).includes('=== "new"'), true);
}

{
  const { programName, withProgramNames } = await import("../src/team/machine/model.js");
  const { dayText } = await import("../src/ui/kit/days.js");
  const { eventWords } = await import("../src/team/talk.js");
  check("a program the page knows by id gets the page's name, an unknown one keeps its machine's", [programName({ id: "claude", name: "Claude (claude-agent-acp)" }), programName({ id: "codex", name: "Codex (codex-acp)" }), programName({ id: "kimi", name: "Kimi Code CLI" }), programName({ id: "qwen", name: "Qwen Code" })], ["Claude Code", "Codex", "Kimi Code", "Qwen Code"]);
  check("every machine's list is named once", withProgramNames([{ harnesses: [{ id: "grok", name: "Grok Build CLI" }] }])[0]!.harnesses[0]!.name, "Grok");
  const store = stripComments(srcFile("team/store.ts"));
  check("the store names programs wherever it takes machines in", store.match(/withProgramNames\(machines\)/g)?.length, 2);
  check("a day is said as everywhere, the year only when another", [dayText("2026-12-28", "2026-12-27"), dayText("2027-01-02", "2026-12-27")], ["Dec 28", "Jan 2, 2027"]);
  const said = eventWords({ kind: "dates", actor: "admin", data: { to: { dueOn: `${new Date().getFullYear()}-12-28`, startOn: `${new Date().getFullYear() + 5}-01-02` } } } as never, {} as never);
  check("an event's dates are said as days", said.includes("due date to Dec 28") && said.includes(`start date to Jan 2, ${new Date().getFullYear() + 5}`) && !said.includes("-12-28"), true);
}
