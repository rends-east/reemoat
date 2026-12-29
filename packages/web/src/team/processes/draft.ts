/** The process being edited, kept while its pages are walked and until it is saved or thrown away. */
import type { TeamProcess } from "@reemoat/protocol";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { parseRoute } from "../route";
import { liveStatuses, type Status } from "../statuses";
import { blankStep, draftOf, ordered, startingSteps, type DraftStep, type NewStatus } from "./model";

export interface Draft {
  w: string;
  /** A process's id, or `new`. */
  id: string;
  base: TeamProcess | null;
  name: string;
  description: string;
  steps: DraftStep[];
  /** What it was before anybody touched it. */
  origin: string;
}

type Start = Pick<Draft, "name" | "description" | "steps">;

const snapshot = (one: Start): string => JSON.stringify([one.name, one.description, one.steps]);
export const dirty = (one: Draft): boolean => snapshot(one) !== one.origin;

let held: Draft | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => (listeners.add(listener), () => void listeners.delete(listener));

export function setDraft(next: Draft | null): void {
  held = next;
  for (const listener of listeners) listener();
}

const made = (w: string, id: string, base: TeamProcess | null, start: Start): Draft => ({ ...start, w, id, base, origin: snapshot(start) });
const startOf = (process: TeamProcess): Start => ({ name: process.name, description: process.description, steps: draftOf(process.steps) });
export const seeded = (w: string, process: TeamProcess): Draft => made(w, process.id, process, startOf(process));
export const startNew = (w: string, start: Start = { name: "", description: "", steps: startingSteps() }): void => setDraft(made(w, "new", null, start));

/** The one held for that process; an untouched one follows the server. */
export function useDraft(w: string, id: string, process: TeamProcess | undefined): Draft | null {
  const now = useSyncExternalStore(subscribe, () => held);
  const mine = now !== null && now.w === w && now.id === id ? now : null;
  useEffect(() => {
    if (id === "new") {
      if (mine === null) startNew(w);
    } else if (process !== undefined && (mine === null || (!dirty(mine) && snapshot(startOf(process)) !== mine.origin))) setDraft(seeded(w, process));
  }, [w, id, process, mine]);
  return mine;
}

/** A changed thing is not left by a link: the address is put back and `ask` is told where it led. */
export function useHeldAddress(unsaved: () => boolean, ask: (to: string) => void, within: (hash: string) => boolean = () => false): void {
  const told = useRef({ unsaved, ask, within });
  told.current = { unsaved, ask, within };
  useEffect(() => {
    let here = window.location.href;
    // `popstate`, not `hashchange`: the route is read again between the two, and these pages would be gone.
    const moved = (event: PopStateEvent): void => {
      const to = window.location.hash;
      if (told.current.within(to) || !told.current.unsaved()) {
        here = window.location.href;
        return;
      }
      event.stopImmediatePropagation();
      window.history.replaceState(window.history.state, "", here);
      told.current.ask(to);
    };
    const closing = (event: BeforeUnloadEvent): void => {
      if (told.current.unsaved()) event.preventDefault();
    };
    window.addEventListener("popstate", moved, { capture: true });
    window.addEventListener("beforeunload", closing);
    return () => {
      window.removeEventListener("popstate", moved, { capture: true });
      window.removeEventListener("beforeunload", closing);
    };
  }, []);
}

/** Leaving its pages with changes asks first. */
export function useLeaveGuard(id: string): { asking: string | null; stay(): void; leave(): void } {
  const [asking, setAsking] = useState<string | null>(null);
  useHeldAddress(
    () => held !== null && held.id === id && dirty(held),
    setAsking,
    (hash) => {
      const route = parseRoute(hash);
      return route.section === "settings" && route.page === "processes" && route.id === id;
    },
  );
  return {
    asking,
    stay: () => setAsking(null),
    leave: () => {
      const to = asking;
      setAsking(null);
      setDraft(null);
      if (to !== null) window.location.hash = to;
    },
  };
}

export type Template = "build" | "write";
export const TEMPLATE_NAME: Record<Template, string> = { build: "Build, review, test", write: "Write, edit, publish" };

/** A live status of that name is taken; else it is made with the process, and only by who may make one. */
export function templateSteps(template: Template, statuses: readonly Status[], makes: boolean): DraftStep[] {
  const extra: NewStatus = template === "build" ? { name: "In testing", category: "started", color: "teal" } : { name: "Publishing", category: "started", color: "purple" };
  const steps = ["todo", "in_progress", "in_review", "done", "cancelled"].map((key) => blankStep(key));
  const found = liveStatuses(statuses).find((one) => one.name.toLowerCase() === extra.name.toLowerCase());
  const added = found !== undefined ? blankStep(found.key) : makes ? blankStep("", extra) : null;
  if (added !== null) steps.splice(3, 0, added);
  return ordered(steps);
}
