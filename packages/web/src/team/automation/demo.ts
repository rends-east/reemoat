import { ApiError } from "../../http";
import type { Agent, FeedEvent, Run, Task } from "../types";
import type { AutoApi, WakeQuery, AutopilotBody, WakeRun } from "./api";
import type { Autopilot, Delivery, Firing, ListedAutopilot, Trigger, Wakeup } from "./types";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

interface Deps {
  me: string;
  agents: Agent[];
  tasks: Task[];
  runs: Run[];
  publish(event: DemoEvent): void;
}

type DemoEvent =
  | { kind: "autopilot.changed" | "autopilot.deleted"; data: { id: string } }
  | { kind: "autopilot.firing"; data: Extract<FeedEvent, { kind: "autopilot.firing" }>["data"] }
  | { kind: "wakeups.changed"; data: { taskId: string } };

/** Enough of cron for the stand-in; the real times are the server's. */
function nextTimes(line: string, count: number, from = Date.now()): number[] {
  const fields = line.trim().split(/\s+/);
  if (fields.length !== 5) throw new ApiError(400, "invalid_cron", "cron takes five fields");
  const bounds = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 6]] as const;
  const sets = fields.map((field, at) => {
    const [low, high] = bounds[at]!;
    const found = new Set<number>();
    for (const part of field.split(",")) {
      const match = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
      if (match === null) throw new ApiError(400, "invalid_cron", `bad field "${field}"`);
      const [a, b] = match[1] === "*" ? [low, high] : match[1]!.split("-").map(Number);
      for (let value = a!; value <= (b ?? (match[2] === undefined ? a! : high)); value += Number(match[2] ?? 1)) found.add(at === 4 ? value % 7 : value);
    }
    return found;
  });
  const times: number[] = [];
  const at = new Date(from);
  at.setSeconds(0, 0);
  for (let step = 0; step < 366 * 1_440 && times.length < count; step += 1) {
    at.setTime(at.getTime() + 60_000);
    const values = [at.getMinutes(), at.getHours(), at.getDate(), at.getMonth() + 1, at.getDay()];
    if (values.every((value, index) => sets[index]!.has(value))) times.push(at.getTime());
  }
  return times;
}

export function demoAutomation({ me, agents, tasks, runs, publish }: Deps): AutoApi {
  const now = Date.now();
  let serial = 0;
  const id = (prefix: string): string => `${prefix}_demo${(serial += 1)}`;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const missing = (): ApiError => new ApiError(404, "not_found", "not found");

  const autopilot = (one: Partial<Autopilot> & Pick<Autopilot, "id" | "title" | "prompt">): Autopilot => ({
    projectId: null, assignee: { type: "agent", id: agents[0]!.id }, mode: "create_task", status: "active", pauseReason: null, quiet: null,
    taskTitle: null, subscribers: [], collaborators: [], createdBy: me, lastRunAt: null, revision: 1, may: { change: true, collaborate: true }, ...one,
  });
  const trigger = (one: Partial<Trigger> & Pick<Trigger, "id" | "kind">): Trigger => ({
    label: "", enabled: true, createdBy: me, cron: null, timezone: null, nextRunAt: null, source: null, filters: null, path: null, signed: false, secretLast4: null, ...one,
  });

  const autopilots: Autopilot[] = [
    autopilot({ id: "ap_triage", title: "Morning triage", prompt: "Read what came in overnight and sort it by what cannot wait.", taskTitle: "Triage {{date}}", subscribers: ["u_mira"], lastRunAt: now - 5 * HOUR }),
    autopilot({ id: "ap_alerts", title: "Look into alerts", prompt: "An alert came in. Find the cause and say what to do.", mode: "run_only", assignee: { type: "agent", id: agents[1]!.id }, lastRunAt: now - HOUR }),
    autopilot({ id: "ap_checks", title: "Release checks", prompt: "See that the release is ready.", assignee: { type: "squad", id: "sq_release" }, status: "paused", pauseReason: "failures" }),
    autopilot({ id: "ap_digest", title: "Weekly digest", prompt: "Summarise the week.", status: "paused", pauseReason: "project_archived" }),
  ];
  const triggers = new Map<string, Trigger[]>([
    ["ap_triage", [trigger({ id: "trg_daily", kind: "schedule", cron: "0 9 * * 1-5", timezone: zone })]],
    ["ap_alerts", [trigger({ id: "trg_hook", kind: "webhook", source: "generic", path: "/team/v1/hooks/whk_demo", filters: [{ event: "alert", conditions: [{ path: "level", op: "in", values: ["high", "critical"] }] }] })]],
    ["ap_digest", [trigger({ id: "trg_weekly", kind: "schedule", cron: "0 17 * * 5", timezone: zone })]],
  ]);
  const firing = (autopilotId: string, one: Partial<Firing>): Firing => ({
    id: id("fire"), autopilotId, source: "manual", triggerId: null, status: "completed", taskId: null, runId: null, plannedAt: null,
    startedAt: Date.now(), finishedAt: null, code: null, reason: null, result: null, payload: null, ...one,
  });
  const firings: Firing[] = [
    firing("ap_triage", { source: "schedule", triggerId: "trg_daily", taskId: tasks[0]?.id ?? null, startedAt: now - 5 * HOUR, finishedAt: now - 4 * HOUR }),
    firing("ap_triage", { source: "schedule", triggerId: "trg_daily", status: "skipped", code: "already_active", startedAt: now - DAY }),
    firing("ap_alerts", { source: "webhook", triggerId: "trg_hook", startedAt: now - HOUR, result: "A full disk on the build host. Old artefacts can go.", payload: { event: "alert", data: { level: "high" } } }),
  ];
  const deliveries: (Delivery & { autopilotId: string })[] = [
    { id: "dlv_1", autopilotId: "ap_alerts", triggerId: "trg_hook", status: "dispatched", code: null, event: "alert", at: now - HOUR, fireId: firings[2]!.id, replayOf: null, headers: { "content-type": "application/json" }, body: { event: "alert", level: "high" } },
    { id: "dlv_2", autopilotId: "ap_alerts", triggerId: "trg_hook", status: "ignored", code: "payload_filtered", event: "alert", at: now - 2 * HOUR, fireId: null, replayOf: null, headers: { "content-type": "application/json" }, body: { event: "alert", level: "low" } },
  ];

  const rule = (one: Partial<Wakeup> & Pick<Wakeup, "id" | "taskId" | "kind" | "instruction">): Wakeup => ({
    agentId: agents[0]!.id, at: null, seconds: null, cron: null, timezone: null, events: null, filter: null, condition: null, repeat: false, deadline: null,
    onDeadline: null, maxFires: null, fires: 0, threadId: null, createdBy: me, byRun: null, enabled: true, pausedReason: null, disabledAt: null, disabledBy: null,
    disabledReason: null, expiredAt: null, nextAt: null, problem: null, revision: 1, may: { change: true }, ...one,
  });
  let wakeups: Wakeup[] = tasks
    .filter((task) => task.status === "in_progress")
    .slice(0, 1)
    .flatMap((task) => [
      rule({ id: "wk_1", taskId: task.id, kind: "every", seconds: 3_600 * 4, repeat: true, nextAt: now + 2 * HOUR, instruction: "See whether the checks still pass." }),
      rule({ id: "wk_2", taskId: task.id, kind: "event", events: ["run.failed"], repeat: true, maxFires: 20, fires: 20, enabled: false, pausedReason: "max_fires", instruction: "Say why the run failed." }),
    ]);

  const mark = (taskId: string): void => {
    const task = tasks.find((one) => one.id === taskId);
    const own = wakeups.filter((one) => one.taskId === taskId);
    if (task !== undefined) task.wakeup = own.some((one) => one.enabled) ? "planned" : own.some((one) => one.pausedReason !== null) ? "paused" : null;
  };
  for (const one of wakeups) mark(one.taskId);
  const found = (query: WakeQuery): { wakeups: Wakeup[]; total: number } => {
    const all = wakeups.filter(
      (one) =>
        (query.state === "" || (query.state === "active" ? one.enabled : query.state === "paused" ? one.pausedReason !== null : query.state === "disabled" ? one.disabledAt !== null : !one.enabled && one.pausedReason === null && one.disabledAt === null)) &&
        (query.kind === "" || (query.kind === "recurring" ? one.kind === "every" || one.kind === "cron" : one.kind === query.kind)) &&
        (query.source === "" || (query.source === "agent") === (one.byRun !== null)) &&
        (query.agentId === "" || one.agentId === query.agentId) &&
        one.instruction.toLowerCase().includes(query.q.toLowerCase()),
    );
    return { wakeups: all.slice(query.offset, query.offset + query.limit), total: all.length };
  };
  const held = (a: string): Autopilot => {
    const one = autopilots.find((each) => each.id === a);
    if (one === undefined) throw missing();
    return one;
  };
  const own = (a: string): Trigger[] => triggers.get(a) ?? [];
  const shown = (one: Trigger): Trigger => ({ ...one, nextRunAt: one.kind === "schedule" && one.enabled ? (nextTimes(one.cron!, 1)[0] ?? null) : null });
  const changed = (a: string): void => publish({ kind: "autopilot.changed", data: { id: a } });
  const fired = (made: Firing): void => {
    firings.unshift(made);
    held(made.autopilotId).lastRunAt = made.startedAt;
    publish({ kind: "autopilot.firing", data: { autopilotId: made.autopilotId, fireId: made.id, status: made.status } });
  };
  const fields = (one: Autopilot, body: AutopilotBody): void => {
    const { revision: _revision, status, ...rest } = body as AutopilotBody & { status?: Autopilot["status"] };
    Object.assign(one, rest);
    if (status !== undefined) Object.assign(one, { status, pauseReason: null });
    one.revision += 1;
  };
  const triggerOf = (a: string, g: string): Trigger => {
    const one = own(a).find((each) => each.id === g);
    if (one === undefined) throw missing();
    return one;
  };
  const wake = (k: string): Wakeup => {
    const one = wakeups.find((each) => each.id === k);
    if (one === undefined) throw missing();
    return one;
  };
  const woke = (one: Wakeup, patch: Partial<Wakeup>): Wakeup => {
    Object.assign(one, patch, { revision: one.revision + 1 });
    mark(one.taskId);
    publish({ kind: "wakeups.changed", data: { taskId: one.taskId } });
    return { ...one };
  };
  const written = (body: AutopilotBody): Partial<Wakeup> => {
    const b = body as Partial<Wakeup> & { inSeconds?: number; everySeconds?: number; deadline?: { at?: number; seconds?: number } };
    const kind = b.at !== undefined || b.inSeconds !== undefined ? "at" : b.everySeconds !== undefined ? "every" : b.cron !== undefined ? "cron" : "event";
    const at = b.at ?? (b.inSeconds === undefined ? null : Date.now() + b.inSeconds * 1_000);
    const seconds = b.everySeconds ?? null;
    return {
      agentId: b.agentId!, instruction: b.instruction!, kind, at, seconds, cron: b.cron ?? null, timezone: b.timezone ?? null, events: b.events ?? null, filter: b.filter ?? null,
      condition: b.condition ?? null, repeat: b.repeat ?? (kind === "every" || kind === "cron"), maxFires: b.maxFires ?? (kind === "event" ? 20 : null), onDeadline: b.onDeadline ?? null,
      deadlineSeconds: b.deadline?.seconds ?? null,
      deadline: b.deadline === undefined ? null : (b.deadline.at ?? Date.now() + b.deadline.seconds! * 1_000),
      nextAt: kind === "at" ? at : kind === "every" ? Date.now() + seconds! * 1_000 : kind === "cron" ? (nextTimes(b.cron!, 1)[0] ?? null) : null,
    };
  };
  const copy = <T>(value: T): T => structuredClone(value);
  const page = <T>(list: T[], { limit, offset }: { limit: number; offset: number }): T[] => copy(list.slice(offset, offset + limit));

  return {
    list: async () =>
      autopilots
        .filter((one) => one.status !== "archived")
        .map((one): ListedAutopilot => {
          const times = one.status === "active" ? own(one.id).map(shown).flatMap((each) => each.nextRunAt ?? []) : [];
          return {
            ...copy(one),
            triggerKinds: [...new Set(own(one.id).map((each) => each.kind))],
            schedules: own(one.id).flatMap((each) => (each.kind === "schedule" && each.cron !== null ? [{ cron: each.cron, timezone: each.timezone, enabled: each.enabled }] : [])),
            nextRunAt: times.length === 0 ? null : Math.min(...times),
            lastStatus: firings.find((each) => each.autopilotId === one.id)?.status ?? null,
          };
        }),
    get: async (_w, a) => ({ autopilot: copy(held(a)), triggers: own(a).map(shown) }),
    create: async (_w, body) => {
      const made = autopilot({ id: id("ap"), title: "", prompt: "" });
      fields(made, body);
      autopilots.push(made);
      changed(made.id);
      return copy(made);
    },
    patch: async (_w, a, body) => {
      const one = held(a);
      if (typeof body["revision"] === "number" && body["revision"] !== one.revision) throw new ApiError(409, "autopilot_update_conflict", "the autopilot has changed since it was read");
      fields(one, body);
      changed(a);
      return copy(one);
    },
    archive: async (_w, a) => {
      held(a).status = "archived";
      publish({ kind: "autopilot.deleted", data: { id: a } });
    },
    addHelper: async (_w, a, userId) => {
      const one = held(a);
      if (!one.collaborators.some((each) => each.userId === userId)) one.collaborators = [...one.collaborators, { userId, addedBy: me }];
      changed(a);
    },
    removeHelper: async (_w, a, userId) => {
      const one = held(a);
      one.collaborators = one.collaborators.filter((each) => each.userId !== userId);
      changed(a);
    },
    cronPreview: async (_w, cron) => nextTimes(cron, 3),
    createTrigger: async (_w, a, body) => {
      held(a);
      const kind = body["kind"] as Trigger["kind"];
      if (kind === "schedule") nextTimes(body["cron"] as string, 1);
      const made = trigger({ id: id("trg"), ...(body as Partial<Trigger>), kind, ...(kind === "webhook" && { path: `/team/v1/hooks/whk_${id("key")}` }) });
      if (made.filters?.length === 0) made.filters = null;
      triggers.set(a, [...own(a), made]);
      changed(a);
      return shown(made);
    },
    patchTrigger: async (_w, a, g, body) => {
      const one = triggerOf(a, g);
      if (typeof body["cron"] === "string") nextTimes(body["cron"], 1);
      Object.assign(one, body);
      if (one.filters?.length === 0) one.filters = null;
      changed(a);
      return shown(one);
    },
    deleteTrigger: async (_w, a, g) => {
      triggers.set(a, own(a).filter((one) => one.id !== g));
      changed(a);
    },
    rotateKey: async (_w, a, g) => {
      const one = triggerOf(a, g);
      one.path = `/team/v1/hooks/whk_${id("key")}`;
      changed(a);
      return shown(one);
    },
    setSecret: async (_w, a, g, secret) => {
      const one = triggerOf(a, g);
      Object.assign(one, { signed: secret !== "", secretLast4: secret === "" ? null : secret.slice(-4) });
      changed(a);
      return shown(one);
    },
    run: async (_w, a) => {
      if (held(a).status !== "active") throw new ApiError(400, "bad_request", "this autopilot is not active");
      const made = firing(a, { status: "running" });
      fired(made);
      return copy(made);
    },
    firings: async (_w, a, asked) => {
      const all = firings.filter((one) => one.autopilotId === a);
      return { firings: page(all, asked), total: all.length };
    },
    firing: async (_w, _a, f) => copy(firings.find((one) => one.id === f)!),
    deliveries: async (_w, a, asked) => {
      const all = deliveries.filter((one) => one.autopilotId === a);
      return { deliveries: page(all, asked), total: all.length };
    },
    delivery: async (_w, _a, d) => copy(deliveries.find((one) => one.id === d)!),
    replay: async (_w, a, d) => {
      const source = deliveries.find((one) => one.id === d)!;
      const made = firing(a, { source: "webhook", triggerId: source.triggerId, status: "running" });
      const sent = { ...source, id: id("dlv"), status: "dispatched" as const, code: null, at: Date.now(), fireId: made.id, replayOf: source.id };
      deliveries.unshift(sent);
      fired(made);
      return copy(sent);
    },
    allWakeups: async (_w, query) => found(query),
    wakeups: async (_w, taskId) => copy(wakeups.filter((one) => one.taskId === taskId)),
    createWakeup: async (_w, taskId, body) => {
      const made = rule({ id: id("wk"), taskId, kind: "at", instruction: "" });
      wakeups.push(made);
      return woke(made, written(body));
    },
    replaceWakeup: async (_w, k, body) => woke(wake(k), { ...written(body), enabled: true, fires: 0, pausedReason: null, disabledAt: null, disabledBy: null, disabledReason: null, expiredAt: null }),
    disableWakeup: async (_w, k) => woke(wake(k), { enabled: false, disabledAt: Date.now(), disabledBy: me, disabledReason: "user", nextAt: null }),
    restoreWakeup: async (_w, k) => {
      const one = wake(k);
      return woke(one, { enabled: one.pausedReason === null, disabledAt: null, disabledBy: null, disabledReason: null });
    },
    enableWakeup: async (_w, k) => woke(wake(k), { enabled: true, fires: 0, pausedReason: null, disabledAt: null, disabledBy: null, disabledReason: null, expiredAt: null }),
    wakeNow: async (_w, k) => {
      const one = wake(k);
      woke(one, { fires: one.fires + 1 });
    },
    deleteWakeup: async (_w, k) => {
      const one = wake(k);
      wakeups = wakeups.filter((each) => each.id !== k);
      mark(one.taskId);
      publish({ kind: "wakeups.changed", data: { taskId: one.taskId } });
    },
    wakeRuns: async (_w, k): Promise<WakeRun[]> => runs.filter((run) => run.taskId === wake(k).taskId).slice(-3).reverse().map((run) => ({ ...run, note: null, commented: false })),
  };
}
