import { localDay } from "../ties";
import { applyView, type Applied, type ViewContext, type ViewDefinition, type ViewPlace } from "@reemoat/protocol";
import { createContext, useContext, useMemo, useRef } from "react";
import { useApp } from "../context";
import type { Squad } from "../squads/types";
import { liveKeys, SYSTEM, type Status } from "../statuses";
import type { Agent, Label, Member, Project, Task, TeamProperty } from "../types";
import { useViews } from "./box";
import { currentZone } from "../prefs";

/** The one pass over the tasks, made again only when something it reads changes. */
export function useApplied(definition: ViewDefinition, place: ViewPlace): { applied: Applied<Task>; ctx: ViewContext } {
  const { store, state } = useApp();
  const { subscribed } = useViews(store.views);
  const myAgents = useMemo(() => {
    const own = new Set(state.machines.filter((one) => one.mine).map((one) => one.id));
    return state.agents.filter((agent) => own.has(agent.machineId)).map((agent) => agent.id);
  }, [state.agents, state.machines]);
  const me = state.me?.id ?? "";
  const today = localDay(Date.now());
  const tz = currentZone();
  const statuses = useMemo(() => liveKeys(state.statuses), [state.statuses]);
  const ctx = useMemo<ViewContext>(
    () => ({ me, statuses, myAgents, projects: state.projects, subscribed, unread: state.marks, today, tz, properties: state.properties, place: { scope: place.scope, projectId: place.projectId, qualifier: place.qualifier } }),
    [me, statuses, myAgents, state.projects, state.properties, subscribed, state.marks, today, tz, place.scope, place.projectId, place.qualifier],
  );
  const applied = useMemo(() => applyView(state.tasks, definition, ctx), [state.tasks, definition.filter, definition.sort, definition.group, definition.layout, definition.hidden, ctx]);
  return { applied, ctx };
}

/** What a card or a row needs besides its task, so that none of them listens to the whole store. */
export interface Looks {
  agents: ReadonlyMap<string, Agent>;
  agentList: readonly Agent[];
  members: ReadonlyMap<string, Member>;
  memberList: readonly Member[];
  projects: ReadonlyMap<string, Project>;
  labels: readonly Label[];
  /** Living and archived. */
  properties: readonly TeamProperty[];
  /** The ones the view shows on its cards. */
  cardFields: readonly TeamProperty[];
  squads: ReadonlyMap<string, Squad>;
  squadList: readonly Squad[];
  statuses: readonly Status[];
  /** The project whose name a card leaves out, since the page or the column says it; true for all of them. */
  unnamed?: string | true | undefined;
}

export const LooksContext = createContext<Looks>({ agents: new Map(), agentList: [], members: new Map(), memberList: [], projects: new Map(), labels: [], properties: [], cardFields: [], squads: new Map(), squadList: [], statuses: SYSTEM });
export const useLooks = (): Looks => useContext(LooksContext);

export function useLooksValue(): Looks {
  const { state } = useApp();
  return useMemo(
    () => ({
      agents: new Map(state.agents.map((one) => [one.id, one])),
      agentList: state.agents,
      members: new Map(state.members.map((one) => [one.userId, one])),
      memberList: state.members,
      projects: new Map(state.projects.map((one) => [one.id, one])),
      labels: state.labels,
      properties: state.properties,
      cardFields: [],
      squads: new Map(state.squads.map((one) => [one.id, one])),
      squadList: state.squads,
      statuses: state.statuses,
    }),
    [state.agents, state.members, state.projects, state.labels, state.properties, state.squads, state.statuses],
  );
}

export const nameOf = (member: Member | undefined): string => member?.name || member?.email || "Somebody";

/** One object for the life of the component, calling whatever was passed last: memoised rows stay as they are. */
export function useStable<T extends object>(handlers: T): T {
  const latest = useRef(handlers);
  latest.current = handlers;
  const stable = useRef<T | null>(null);
  stable.current ??= Object.fromEntries(Object.keys(handlers).map((key) => [key, (...args: unknown[]) => (latest.current as Record<string, (...all: unknown[]) => unknown>)[key]!(...args)])) as T;
  return stable.current;
}
