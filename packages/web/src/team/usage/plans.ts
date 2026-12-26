import type { TeamPlan, TeamPlanWindow } from "@reemoat/protocol";
import { zoneOf } from "../prefs.js";

export type PlanSnapshot = TeamPlan & { machineId: string };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function windowName({ kind, model, minutes }: Pick<TeamPlanWindow, "kind" | "model" | "minutes">): string {
  const name = kind === "session" ? (minutes !== null && minutes >= 60 ? `${Math.round(minutes / 60)}-hour session` : "Session") : kind === "weekly" ? "Week" : kind === "monthly" ? "Month" : "Limit";
  return model === null ? name : `${name} · ${model}`;
}

export function spanWords(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return minutes % 60 === 0 ? `${minutes / 60}h` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  const hours = Math.round(minutes / 60);
  return hours % 24 === 0 ? `${hours / 24}d` : `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

export function resetWords(resetsAt: number, now: number, zone?: string): string {
  const away = resetsAt - now;
  if (away < DAY) return `Resets in ${spanWords(away)}`;
  const format = (options: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat("en-GB", { ...options, timeZone: zone ?? zoneOf() }).format(resetsAt);
  // A week away or more, the day's name would be this week's.
  return away < 7 * DAY ? `Resets ${format({ weekday: "short" })} ${format({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}` : `Resets ${format({ day: "numeric", month: "short" })}`;
}

export function checkedWords(at: number, now: number): string {
  const ago = now - at;
  if (ago < MINUTE) return "Checked just now";
  if (ago < HOUR) return `Checked ${Math.floor(ago / MINUTE)} min ago`;
  return ago < DAY ? `Checked ${Math.floor(ago / HOUR)} h ago` : `Checked ${Math.floor(ago / DAY)} d ago`;
}

export type PlanTone = "warning" | "danger" | null;

export interface WindowView {
  name: string;
  /** Percent left, 0..100; null where it is not told. */
  left: number | null;
  reached: boolean;
  /** Its time has passed since it was read: the old number says nothing. */
  reset: boolean;
  resets: string | null;
  /** The share of the window's time still to come, 0..1. */
  timeLeft: number | null;
  tone: PlanTone;
  pace: string | null;
}

export function windowView(window: TeamPlanWindow, observedAt: number, now: number, zone?: string): WindowView {
  const name = windowName(window);
  const { usedPercent: used, resetsAt, minutes, status } = window;
  if (resetsAt !== null && resetsAt <= now) return { name, left: 100, reached: false, reset: true, resets: null, timeLeft: null, tone: null, pace: null };
  const span = minutes === null || minutes <= 0 ? null : minutes * MINUTE;
  const share = (at: number): number | null => (span === null || resetsAt === null ? null : Math.min(1, Math.max(0, (resetsAt - at) / span)));
  const reached = status === "rejected" || (used !== null && used >= 100);
  const view: WindowView = {
    name,
    left: reached ? 0 : used === null ? null : Math.min(100, Math.max(0, Math.round(100 - used))),
    reached,
    reset: false,
    resets: resetsAt === null ? null : resetWords(resetsAt, now, zone),
    timeLeft: share(now),
    tone: reached ? "danger" : null,
    pace: null,
  };
  if (reached) return view;
  const then = share(observedAt);
  if (then === null) return status === "warning" ? { ...view, tone: "warning" } : view;
  const gone = 1 - then;
  if (used === null || gone < 0.03 || used < 70 || used - gone * 100 < 5) return view;
  const lasts = ((100 - used) * gone * span!) / used;
  return { ...view, tone: used >= 90 ? "danger" : "warning", pace: `Ahead of pace · runs out in ~${spanWords(observedAt + lasts - now)}` };
}

/** The least left in any window: what a card is sorted by. */
export function tightest(snapshot: TeamPlan, now: number): number {
  return Math.min(100, ...snapshot.windows.map((window) => windowView(window, snapshot.observedAt, now).left ?? 100));
}

export interface PlanMachine {
  id: string;
  name: string;
  mine: boolean;
  online: boolean;
  harnesses: { id: string; name: string }[];
}

export interface PlanCard {
  key: string;
  snapshot: PlanSnapshot;
  machine: PlanMachine;
  program: string;
}

export interface PlanGroups {
  mine: PlanCard[];
  offline: PlanCard[];
  shared: PlanCard[];
}

const PROGRAMS: Record<string, string> = { claude: "Claude Code", codex: "Codex" };

export function planGroups(plans: readonly PlanSnapshot[], machines: readonly PlanMachine[], now: number): PlanGroups {
  const cards = plans.flatMap((snapshot): PlanCard[] => {
    const machine = machines.find((one) => one.id === snapshot.machineId);
    if (machine === undefined || snapshot.windows.length === 0) return [];
    const program = PROGRAMS[snapshot.harness] ?? machine.harnesses.find((one) => one.id === snapshot.harness)?.name ?? snapshot.harness;
    return [{ key: `${snapshot.machineId} ${snapshot.harness}`, snapshot, machine, program }];
  });
  const sorted = cards.sort((a, b) => tightest(a.snapshot, now) - tightest(b.snapshot, now) || a.machine.name.localeCompare(b.machine.name) || a.program.localeCompare(b.program));
  return {
    mine: sorted.filter((card) => card.machine.mine && card.machine.online),
    offline: sorted.filter((card) => card.machine.mine && !card.machine.online),
    shared: sorted.filter((card) => !card.machine.mine),
  };
}
