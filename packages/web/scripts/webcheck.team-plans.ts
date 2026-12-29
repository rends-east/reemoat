import { check } from "./webcheck.env.js";
import { srcFile } from "./webcheck.source.js";

const { usedOf, checkedWords, planGroups, resetWords, windowName, windowView } = await import("../src/team/usage/plans.js");

process.stdout.write("\nthe team page: plan limits\n");
{
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const now = Date.parse("2026-12-26T12:00:00Z");
  const window = (usedPercent: number | null, hoursLeft: number | null, more: Record<string, unknown> = {}) => ({
    kind: "session" as const, model: null, usedPercent, minutes: 300, resetsAt: hoursLeft === null ? null : now + hoursLeft * HOUR, status: null, ...more,
  });
  const view = (used: number | null, hoursLeft: number | null, more: Record<string, unknown> = {}, observed = now) => windowView(window(used, hoursLeft, more), observed, now, "UTC");
  const said = (one: ReturnType<typeof view>) => [one.used, one.tone, one.pace];

  check("a window is named by its kind, length and model", [windowName(window(1, 1)), windowName({ kind: "weekly", model: null, minutes: 10080 }), windowName({ kind: "weekly", model: "Fable", minutes: 10080 }), windowName({ kind: "monthly", model: null, minutes: 43200 })], ["5-hour session", "Week", "Week · Fable", "Month"]);
  const at = (iso: string, zone = "UTC") => resetWords(Date.parse(iso), Date.parse("2026-12-28T12:00:00Z"), zone);
  check("a reset says its day and clock, never a bare weekday or a countdown", [
    at("2026-12-28T15:40:00Z"), at("2026-12-29T07:00:00Z"), at("2027-01-04T07:00:00Z"), at("2026-12-28T00:10:00Z"), at("2026-12-29T00:10:00Z"), at("2026-12-28T15:40:00Z", "Asia/Tokyo"), at("2026-12-28T20:00:00Z", "Asia/Tokyo"), at("2026-12-28T20:00:00Z", "America/Los_Angeles"),
  ], ["Resets at 15:40", "Resets tomorrow at 07:00", "Resets Jan 4 at 07:00", "Resets at 00:10", "Resets tomorrow at 00:10", "Resets tomorrow at 00:40", "Resets tomorrow at 05:00", "Resets at 12:00"]);
  check("a limit is said as used: any use is 1, never 100 before the end", [0, 0.2, 0.5, 4.5, 99.8, 100].map(usedOf), [0, 1, 1, 5, 99, 100]);
  check("what is used is said", [view(79.2, 2.5).used, view(null, 2.5).used, view(140, 2.5).used, view(140, 2.5).reached], [79, null, 100, true]);
  check("ahead of pace warns, and says when it runs out", said(view(75, 2.5)), [75, "warning", "Ahead of pace · runs out in ~50m"]);
  check("from 90% it is danger", [view(92, 2.5).tone, view(92, 2.5).pace?.startsWith("Ahead of pace")], ["danger", true]);
  check("much used with the time nearly gone is no warning", [said(view(92, 0.4)), said(view(74, 1.5))], [[92, null, null], [74, null, null]]);
  check("under 70% nothing is coloured, however fast", said(view(69, 4)), [69, null, null]);
  check("no pace in the first 3% of a window", said(view(80, 4.9)), [80, null, null]);
  check("pace is taken as of when it was read, the countdown as of now", [view(75, 1.5, {}, now - HOUR).pace, view(75, 1.5, {}, now - HOUR).timeLeft], ["Ahead of pace · runs out in ~1m", 0.3]);
  check("where the time is unknown the vendor's word decides", [said(view(50, null, { status: "warning" })), said(view(95, null)), said(view(50, 2, { minutes: null, status: "warning" }))], [[50, "warning", null], [95, null, null], [50, "warning", null]]);
  check("refused is a limit reached", [view(20, 2, { status: "rejected" }).reached, view(20, 2, { status: "rejected" }).tone], [true, "danger"]);
  check("after its reset the old number is gone", [view(100, -1).reset, view(100, -1).reached, view(100, -1).used, view(100, -1).resets], [true, false, 0, null]);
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
