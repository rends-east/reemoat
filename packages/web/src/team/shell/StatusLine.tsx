import { Dot } from "@reemoat/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../../ui/bits";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import type { Agent, Machine, Task } from "../types.js";

export const DOWN_AFTER = 3000;

export interface Line {
  down: boolean;
  runs: string | null;
}

/** A break shorter than this says nothing: the feed redials by itself. */
export const downLong = (since: number | null, now: number): boolean => since !== null && now - since > DOWN_AFTER;

/** The sentence about runs that wait for a machine that is offline; its name when they all wait for one. */
export function waitingText(tasks: Task[], agents: Agent[], machines: Machine[]): string | null {
  const stuck = tasks.flatMap((task) => {
    if (task.run?.status !== "queued") return [];
    const agent = agents.find((one) => one.id === task.run?.agentId);
    return agent !== undefined && !agent.online ? [agent.machineId] : [];
  });
  if (stuck.length === 0) return null;
  const names = [...new Set(stuck)].map((id) => machines.find((one) => one.id === id)?.name ?? "");
  const where = names.length === 1 && names[0] !== "" ? `for ${names[0]}` : "for machines that are offline";
  return `${stuck.length} ${stuck.length === 1 ? "run waits" : "runs wait"} ${where}`;
}

/** What the line says, the connection first; null is no line at all. */
export const lineFor = (long: boolean, runs: string | null): Line | null => (long || runs !== null ? { down: long, runs } : null);

/** The text a screen reader is given: one sentence per change, never the buttons. */
export const spoken = (line: Line | null): string => (line === null ? "" : [line.down ? "Not connected. What you see may be old." : "", line.runs ?? ""].filter((one) => one !== "").join(" "));

function useLong(live: boolean): boolean {
  const since = useRef<number | null>(live ? null : Date.now());
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (live) {
      since.current = null;
      setLong(false);
      return;
    }
    since.current ??= Date.now();
    const left = DOWN_AFTER + 1 - (Date.now() - since.current);
    const timer = window.setTimeout(() => setLong(downLong(since.current, Date.now())), Math.max(0, left));
    return () => window.clearTimeout(timer);
  }, [live]);
  return long;
}

/** The strip under the page: the gap while all is well, and the gap grown to hold a sentence when it is not. */
export function StatusLine({ phone, coarse, end }: { phone: boolean; coarse: boolean; /** What stands at the line's right, which then is always there. */ end?: ReactNode }): ReactNode {
  const { store, state } = useApp();
  const long = useLong(state.live) && state.phase === "ready";
  const line = lineFor(long, state.phase === "ready" && !phone ? waitingText(state.tasks, state.agents, state.machines) : null);
  const kept = useRef<Line | null>(null);
  const [, redraw] = useState(0);
  if (line !== null) kept.current = line;
  useEffect(() => {
    if (line !== null || kept.current === null) return;
    const timer = window.setTimeout(() => {
      kept.current = null;
      redraw((n) => n + 1);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [line]);
  const shown = line ?? kept.current;
  const tall = coarse ? 44 : 36;
  const rest = phone ? 0 : 8;
  return (
    <div style={{ height: line === null && end === undefined ? rest : tall }} className="relative shrink-0 overflow-hidden transition-[height] duration-200 ease-out motion-reduce:transition-none">
      <div role="status" className="sr-only">
        {spoken(line)}
      </div>
      {shown !== null && (
        <div aria-hidden={line === null} style={{ height: tall }} className={`flex gap-3 px-3 text-xs items-center ${phone ? "border-t border-edge bg-ink" : ""}`}>
          {shown.down && (
            <span className={`flex min-w-0 items-center gap-2 text-danger ${phone ? "flex-1 justify-between" : ""}`}>
              <span className="min-w-0 flex-1 leading-tight">Not connected. What you see may be old.</span>
              <Button size="sm" tone="ghost" className="shrink-0" onClick={() => store.reconnect()}>
                Reconnect
              </Button>
            </span>
          )}
          {shown.runs !== null && !rightsOf(state.workspace?.role).write && (
            <span className="flex min-w-0 items-center px-2 text-muted">
              <span className="truncate">{shown.runs}</span>
              <span className="ml-1.5 inline-flex shrink-0"><Dot tone="mark" size={6} /></span>
            </span>
          )}
          {shown.runs !== null && rightsOf(state.workspace?.role).write && (
            <Button size="sm" tone="ghost" onClick={() => go(href.page("team", "runtimes"))} className="min-w-0 !justify-start">
              <span className="truncate">{shown.runs}</span>
              <span className="ml-1.5 inline-flex shrink-0"><Dot tone="mark" size={6} /></span>
            </Button>
          )}
        </div>
      )}
      {end !== undefined && <div className="absolute inset-y-0 right-2 flex items-center">{end}</div>}
    </div>
  );
}
