import { check } from "./webcheck.env.js";
import { srcFile } from "./webcheck.source.js";

const { checkedWords, planGroups, resetWords, windowName, windowView } = await import("../src/team/usage/plans.js");

process.stdout.write("\nthe team page: plan limits\n");
{
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const now = Date.parse("2026-12-26T12:00:00Z");
  const window = (usedPercent: number | null, hoursLeft: number | null, more: Record<string, unknown> = {}) => ({
    kind: "session" as const, model: null, usedPercent, minutes: 300, resetsAt: hoursLeft === null ? null : now + hoursLeft * HOUR, status: null, ...more,
  });
  const view = (used: number | null, hoursLeft: number | null, more: Record<string, unknown> = {}, observed = now) => windowView(window(used, hoursLeft, more), observed, now, "UTC");
  const said = (one: ReturnType<typeof view>) => [one.left, one.tone, one.pace];

  check("a window is named by its kind, length and model", [windowName(window(1, 1)), windowName({ kind: "weekly", model: null, minutes: 10080 }), windowName({ kind: "weekly", model: "Fable", minutes: 10080 }), windowName({ kind: "monthly", model: null, minutes: 43200 })], ["5-hour session", "Week", "Week · Fable", "Month"]);
  check("within a day it counts down, then names the day, then the date", [resetWords(now + 3 * HOUR + 25 * MIN, now, "UTC"), resetWords(now + 25 * MIN, now, "UTC"), resetWords(Date.parse("2026-12-28T07:00:00Z"), now, "UTC"), resetWords(Date.parse("2027-01-12T07:00:00Z"), now, "UTC")], ["Resets in 3h 25m", "Resets in 25m", "Resets Mon 07:00", "Resets Jan 12"]);
  check("what is left is said", [view(79.2, 2.5).left, view(null, 2.5).left, view(140, 2.5).left, view(140, 2.5).reached], [21, null, 0, true]);
  check("ahead of pace warns, and says when it runs out", said(view(75, 2.5)), [25, "warning", "Ahead of pace · runs out in ~50m"]);
  check("from 90% it is danger", [view(92, 2.5).tone, view(92, 2.5).pace?.startsWith("Ahead of pace")], ["danger", true]);
  check("much used with the time nearly gone is no warning", [said(view(92, 0.4)), said(view(74, 1.5))], [[8, null, null], [26, null, null]]);
  check("under 70% nothing is coloured, however fast", said(view(69, 4)), [31, null, null]);
  check("no pace in the first 3% of a window", said(view(80, 4.9)), [20, null, null]);
  check("pace is taken as of when it was read, the countdown as of now", [view(75, 1.5, {}, now - HOUR).pace, view(75, 1.5, {}, now - HOUR).timeLeft], ["Ahead of pace · runs out in ~1m", 0.3]);
  check("where the time is unknown the vendor's word decides", [said(view(50, null, { status: "warning" })), said(view(95, null)), said(view(50, 2, { minutes: null, status: "warning" }))], [[50, "warning", null], [5, null, null], [50, "warning", null]]);
  check("refused is a limit reached", [view(20, 2, { status: "rejected" }).reached, view(20, 2, { status: "rejected" }).tone], [true, "danger"]);
  check("after its reset the old number is gone", [view(100, -1).reset, view(100, -1).reached, view(100, -1).left, view(100, -1).resets], [true, false, 100, null]);
  check("when it was read is said", [checkedWords(now - 10_000, now), checkedWords(now - 4 * MIN, now), checkedWords(now - 3 * HOUR, now), checkedWords(now - 50 * HOUR, now)], ["Checked just now", "Checked 4 min ago", "Checked 3 h ago", "Checked 2 d ago"]);

  const machine = (id: string, mine: boolean, online: boolean) => ({ id, name: id, mine, online, harnesses: [{ id: "claude", name: "Claude Code" }] });
  const snapshot = (machineId: string, used: number) => ({ machineId, harness: "claude", observedAt: now, plan: null, windows: [window(used, 2)], credits: null });
  const groups = planGroups([snapshot("a", 10), snapshot("b", 90), snapshot("off", 5), snapshot("hers", 1), snapshot("gone", 1), { ...snapshot("a", 1), harness: "codex", windows: [] }], [machine("a", true, true), machine("b", true, true), machine("off", true, false), machine("hers", false, true)], now);
  check("mine online, mine offline and shared, the tightest first", [groups.mine, groups.offline, groups.shared].map((cards) => cards.map((card) => card.machine.id)), [["b", "a"], ["off"], ["hers"]]);

  const rail = srcFile("team/shell/Rail.tsx");
  check("the rail opens the plans and only when there is one", [rail.includes("plans === null || plans.length === 0) return null"), rail.includes('aria-label="Plan limits"'), rail.includes('item("Limits"')], [true, true, false]);
  const windows = srcFile("team/usage/PlansWindows.tsx");
  const panel = srcFile("team/usage/PlansPanel.tsx");
  check("a bar is a meter and whose machines is a segmented control", [windows.includes('role="meter"'), panel.includes('<Segments label="Whose machines"'), panel.includes("useDismissible(")], [true, true, true]);
  check("the machine's page shows them and the feed tells of them", [srcFile("team/machine/Runtimes.tsx").includes("<PlanWindows"), srcFile("team/store.ts").includes('event.kind === "plan.changed"')], [true, true]);
}
