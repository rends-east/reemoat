import { useEffect, useState, type ReactNode } from "react";
import { windowView, type PlanSnapshot, type WindowView } from "./plans";

/** The time, moved once a minute, for countdowns. */
export function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

// No orange text: the label inks do not reach 4.5:1 on the surface, so a warning is its bar.
const INK = { warning: "text-fg", danger: "text-danger" } as const;
const FILL = { warning: "bg-label-orange", danger: "bg-danger" } as const;

function Window({ view, small }: { view: WindowView; small: boolean }): ReactNode {
  const figure = view.reset || view.used === null ? null : `${view.used}%`;
  const state = view.reset ? "Reset" : view.reached ? "Limit reached" : null;
  const tone = view.tone === null ? "text-fg" : INK[view.tone];
  const fill = view.tone === null ? "bg-brand" : FILL[view.tone];
  const shown = view.reset ? 0 : (view.used ?? 0);
  return (
    <li className={small ? "mt-1.5" : "mt-2.5"}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="min-w-0 truncate">{view.name}</span>
        <span className="shrink-0 text-right text-muted tabular-nums">
          {state !== null && <span className={`font-medium ${tone}`}>{state}</span>}
          {state !== null && view.resets !== null && " · "}
          {view.resets}{"\u2002"}
          {figure !== null && state === null && <span className={`font-medium ${tone}`}>{figure}</span>}
        </span>
      </div>
      <div
        role="meter"
        aria-label={`${view.name}, used`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={view.reset ? 0 : (view.used ?? undefined)}
        aria-valuetext={[state ?? (figure === null ? "Not told" : `${figure} used`), view.resets, view.pace].filter(Boolean).join(", ")}
        className={`relative mt-1 rounded-full bg-raised ${small ? "h-1" : "h-1.5"}`}
      >
        {shown > 0 && <div className={`h-full min-w-0.5 rounded-full ${fill}`} style={{ width: `${shown}%` }} />}
        {view.timeLeft !== null && <span aria-hidden title="Time gone in this window" className="absolute -top-0.5 -bottom-0.5 w-px bg-fg" style={{ left: `${(1 - view.timeLeft) * 100}%` }} />}
      </div>
      {view.pace !== null && view.tone !== null && <p className={`mt-1 text-xs ${INK[view.tone]}`}>{view.pace}</p>}
    </li>
  );
}

export function PlanWindows({ snapshot, now, small = false }: { snapshot: PlanSnapshot; now: number; small?: boolean }): ReactNode {
  return (
    <ul>
      {snapshot.windows.map((window, at) => (
        <Window key={at} view={windowView(window, snapshot.observedAt, now)} small={small} />
      ))}
      {snapshot.credits !== null && (
        <li className="mt-1.5 text-xs text-muted">{snapshot.credits.unlimited ? "Credits: unlimited" : `Credits: ${snapshot.credits.balance ?? "some"}`}</li>
      )}
    </ul>
  );
}
