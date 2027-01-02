import { peopleOf } from "@reemoat/protocol";
import { ApiError } from "../http";
import { demoAgents } from "./agents/demo";
import { demoBuilder } from "./agents/builderDemo";
import type { TaskPatch, TeamClient } from "./api";
import { getPrefs } from "./prefs";
import { demoAutomation } from "./automation/demo";
import { demoBatch } from "./demoBatch";
import { demoBoard } from "./demoBoard";
import { demoDocs } from "./demoDocs";
import { demoFiles } from "./demoFiles";
import { demoGit } from "./git/demo";
import { demoInbox } from "./demoInbox";
import { demoMachines } from "./demoMachines";
import { demoMore } from "./demoMore";
import { demoPeople } from "./demoPeople";
import { demoProjects } from "./demoProjects";
import { demoProperties } from "./demoProperties";
import { demoProcesses } from "./processes/demo";
import { demoCheckins } from "./checkins/demo";
import { demoStatuses } from "./demoStatuses";
import { demoSessions } from "./demoSession";
import { demoHistory, demoTalk } from "./demoTalk";
import { demoViews } from "./views/demo";
import type { ViewsApi } from "./views/api";
import { demoBulk } from "./views/demoBulk";
import { demoSquads } from "./squads/demo";
import { demoSkills } from "./skills/demo";
import { demoTools } from "./tools/demo";
import { demoApps } from "./apps/demo";
import { demoUsage } from "./usage/demo";
import { demoMessengers } from "./messengers/demo";
import { withoutComputer } from "./demoNoComputer";
import { emptied } from "./demoEmpty";
import { demoConnections } from "./connections/demo";
import { demoPolicy } from "./machine/policy";
import type { FeedListener } from "./feed";
import { filledTask, marking, circles } from "./ties";
import { demoChat } from "./chat/demo";
import { AGENTS, HISTORY, LIVE_SCRIPT, DEMO_FOLDERS, DEMO_PROJECTS, ME, RUNS, seedEvents, taskId as taskIdOf, tasks as seedTasks } from "./demoData";
import { isActive, type AgentDetail, type FeedEvent, type Project, type Run, type RunEvent, type Task } from "./types";

const STEP_MS = 2500;
const REPLY_MS = 900;

function followedViews(views: ViewsApi, chosen: () => ReadonlyMap<string, boolean>): ViewsApi {
  return {
    ...views,
    subscribed: async (w) => {
      const held = new Set(await views.subscribed(w));
      for (const [id, on] of chosen()) if (on) held.add(id);
      else held.delete(id);
      return [...held];
    },
  };
}

export function createDemoClient(bulk = 0): TeamClient {
  const agents: AgentDetail[] = AGENTS.map((agent) => ({ ...agent }));
  const tasks: Task[] = seedTasks();
  tasks.push(...demoBulk(tasks, bulk));
  const runs: Run[] = RUNS.map((run) => ({ ...run }));
  const events = seedEvents();
  for (const run of runs) run.lastEvent = events.get(run.id)?.length ?? 0;

  const listeners = new Set<FeedListener>();
  const self = { id: ME, name: ME, isAdmin: true };
  let seq = 0;
  let serial = 100;
  const id = (prefix: string): string => `${prefix}_demo${(serial += 1)}`;
  type Unnumbered = FeedEvent extends infer One ? (One extends FeedEvent ? Omit<One, "seq"> : never) : never;
  const publish = (event: Unnumbered): void => {
    seq += 1;
    for (const listener of listeners) listener.event({ ...event, seq } as FeedEvent);
    if (event.kind.startsWith("task.")) recount();
    if (event.kind === "task.changed" || event.kind === "task.created") history?.changed(event.data);
  };
  let history: ReturnType<typeof demoHistory> | undefined;
  let recount = (): void => {};
  const find = (taskId: string): Task => {
    const task = tasks.find((one) => one.id === taskId);
    if (task === undefined) throw new ApiError(404, "not_found", "No such task");
    return task;
  };
  const touch = (task: Task): Task => {
    task.updatedAt = Date.now();
    task.run = [...runs].reverse().find((run) => run.taskId === task.id) ?? null;
    publish({ kind: "task.changed", data: board.shown(task) });
    board.settle(task.id);
    return board.shown(task);
  };
  const runChanged = (run: Run): void => {
    publish({ kind: "run.changed", data: { ...run } });
    touch(find(run.taskId));
  };

  const statuses = demoStatuses(tasks, () => publish({ kind: "status.changed", data: {} }), () => processes.all());
  const own = demoProperties({ tasks, publish, changed: (task) => publish({ kind: "task.changed", data: board.shown(task) }), members: async () => people.members("") });
  const board = demoBoard({ living: own.living, statuses: statuses.list, tasks, find, touch: (task) => touch(task), changed: (task) => publish({ kind: "task.changed", data: task }), publish });

  const queue = (task: Task, agentId: string): void => {
    const agent = agents.find((one) => one.id === agentId);
    if (agent === undefined) return;
    const run: Run = {
      id: id("r"), taskId: task.id, agentId, machineId: agent.machineId, status: "queued", attempt: 1, cancelling: false,
      queuedAt: Date.now(), startedAt: null, finishedAt: null, text: null, error: null, sessionId: null, lastEvent: 0, step: task.status,
    };
    runs.push(run);
    events.set(run.id, []);
    publish({ kind: "run.changed", data: { ...run } });
  };

  let cursor = 3;
  window.setInterval(() => {
    for (const run of runs) {
      const holder = agents.find((one) => one.id === run.agentId);
      if (run.status === "queued" && holder?.online === true && holder.held == null && Date.now() - run.queuedAt > 4000) {
        if (runs.some((other) => other.status === "running" && other.agentId === run.agentId) || run.id === "r_q14") continue;
        run.status = "running";
        run.startedAt = Date.now();
        runChanged(run);
      }
      if (run.status !== "running" || holder?.online === false) continue;
      const list = events.get(run.id) ?? [];
      if (list.length >= 40) continue;
      const scripted = LIVE_SCRIPT[cursor % LIVE_SCRIPT.length]!;
      const round = Math.floor(cursor / LIVE_SCRIPT.length);
      const data = scripted.data as { toolCallId?: string; messageId?: string };
      const step = {
        kind: scripted.kind,
        data: { ...data, ...(data.toolCallId !== undefined && { toolCallId: `${data.toolCallId}-${round}` }), ...(data.messageId !== undefined && { messageId: `${data.messageId}-${round}` }) },
      };
      cursor += 1;
      list.push({ seq: list.length + 1, at: Date.now(), ...step } satisfies RunEvent);
      events.set(run.id, list);
      run.lastEvent = list.length;
      publish({ kind: "run.events", data: { run: run.id, last: run.lastEvent } });
    }
  }, STEP_MS);

  const projects: Project[] = DEMO_PROJECTS.map((one) => ({ ...one }));
  const people = demoPeople((prefix) => {
    for (const task of tasks) task.key = `${prefix}-${task.number}`;
  }, projects);
  const shelves = demoProjects({
    people, projects, folders: DEMO_FOLDERS.map((one) => ({ ...one })), tasks, publish,
    changed: (task) => publish({ kind: "task.changed", data: board.shown(task) }),
    erase: (taskId) => board.calls.deleteTask("", taskId),
    addResource: (projectId, body) => git.addResource("", projectId, body),
    choose: (projectId, processId) => processes.api.choose("", projectId, processId),
  });
  recount = shelves.recount;

  const git = demoGit({ me: ME, tasks, workspaces: people.workspaces, publish });
  const squads = demoSquads({
    me: ME, agents, tasks, runs, publish, changed: (task) => publish({ kind: "task.changed", data: board.shown(task) }),
    importTask: (input) => client.createTask("", { ...input, allowDuplicate: true }),
  });
  const processes = demoProcesses({
    me: ME, statuses: statuses.list, make: (input) => statuses.calls.createStatus("", input), projects, tasks, runs, publish,
    agentName: (agentId) => agents.find((one) => one.id === agentId)?.name ?? "Agent", leader: squads.leader,
    changed: (task) => publish({ kind: "task.changed", data: board.shown(task) }),
  });
  const crew = tasks.find((task) => task.agentId === "g_builder" && task.status === "in_progress");
  if (crew !== undefined) {
    crew.squadId = "sq_release";
    const at = Date.now() - 600_000;
    const by = { type: "agent" as const, id: "g_builder" };
    HISTORY.push(
      { type: "event", id: "h_squad1", taskId: crew.id, at, kind: "squad", actor: { type: "person", id: ME }, data: { from: null, to: "sq_release" } },
      { type: "event", id: "h_squad2", taskId: crew.id, at: at + 60_000, kind: "squad_handoff", actor: by, data: { to: "g_reviewer", round: 1 } },
      { type: "event", id: "h_squad3", taskId: crew.id, at: at + 61_000, kind: "squad_decision", actor: by, data: { squadId: "sq_release", action: "action", note: "Reviewer reads the change first." } },
    );
  }

  const files = demoFiles({ find, touch: (taskId) => void touch(find(taskId)) });

  const docs = demoDocs({ me: ME, agents, publish, upload: (file, name) => files.calls.uploadFile("", file, name, () => {}, new AbortController().signal) });

  let meddled = false;
  const patchTask = async (taskId: string, patch: TaskPatch): Promise<Task> => {
    const task = find(taskId);
    const words = (patch.title !== undefined && patch.title !== task.title) || (patch.description !== undefined && patch.description !== task.description);
    if (words && patch.textRevision !== undefined) {
      if (!meddled && taskId === taskIdOf(14)) {
        meddled = true;
        Object.assign(task, { title: `${task.title} (measured first)`, description: "Mira: measure it on a phone before cutting anything.", textRevision: (task.textRevision ?? 1) + 1 });
        touch(task);
      }
      if (patch.textRevision !== task.textRevision) {
        throw new ApiError(409, "text_conflict", "the title or the description has changed since it was read", { title: task.title, description: task.description, textRevision: task.textRevision });
      }
    }
    const before = task.agentId;
    const crewed = task.squadId ?? null;
    const was = { status: task.status, priority: task.priority, people: peopleOf(task).join(), projectId: task.projectId, dates: `${task.startOn} ${task.dueOn}`, labels: task.labelIds.join() };
    if (patch.projectId !== undefined && patch.projectId !== task.projectId) shelves.requireOpen(patch.projectId);
    if (patch.parentId !== undefined && patch.parentId !== task.parentId) task.subPosition = null;
    if (patch.parentId !== undefined || patch.blockedBy !== undefined || patch.stage !== undefined) {
      const linked = { ...task, ...(patch.parentId !== undefined && { parentId: patch.parentId }), ...(patch.blockedBy !== undefined && { blockedBy: patch.blockedBy }), ...(patch.stage !== undefined && { stage: patch.stage }) };
      if (patch.parentId === taskId || circles(tasks.map((one) => (one.id === taskId ? linked : one)), taskId)) throw new ApiError(400, "task_cycle", "that would make tasks wait on or contain themselves");
    }
    const original = patch.duplicateOf;
    if (original !== undefined) {
      if (original === taskId) throw new ApiError(400, "bad_request", "a task is no duplicate of itself");
      if (find(original).duplicateOf !== null) throw new ApiError(409, "duplicate_target_is_duplicate", "that task is itself a duplicate");
      if (tasks.some((one) => one.duplicateOf === taskId)) throw new ApiError(409, "task_has_duplicates", "other tasks are duplicates of this one");
    }
    const { start: _start, enterStep, stopPrevious, textRevision: _read, properties: wanted, ...fields } = marking(patch);
    const properties = wanted === undefined ? undefined : await own.read(task.properties, wanted);
    if (words) task.textRevision = (task.textRevision ?? 1) + 1;
    if (fields.status !== undefined && fields.status !== task.status) processes.allows(patch.projectId ?? task.projectId, fields.status);
    const people = patch.personIds ?? (patch.personId === undefined ? undefined : patch.personId === null ? [] : [patch.personId]);
    if (people !== undefined) Object.assign(fields, { personIds: people, personId: people[0] ?? null });
    const named = patch.agentId !== undefined || patch.squadId !== undefined || people !== undefined;
    const entering = !named && (enterStep === true || (fields.status !== undefined && fields.status !== task.status));
    if (stopPrevious === true) for (const run of runs.filter((one) => one.taskId === taskId && isActive(one))) Object.assign(run, { status: "cancelled", finishedAt: Date.now() });
    const handed = entering ? processes.handOff(task, fields.status ?? task.status) : null;
    if (fields.status !== undefined && fields.status !== task.status) task.position = board.top(fields.status);
    if (patch.agentId) Object.assign(task, { personId: null, personIds: [] });
    if (people !== undefined && people.length > 0) task.agentId = null;
    Object.assign(task, fields, properties === undefined ? {} : { properties });
    if (patch.squadId !== undefined) Object.assign(task, { agentId: squads.leader(patch.squadId), personId: null, personIds: [] });
    else if (patch.agentId !== undefined || (people?.length ?? 0) > 0) task.squadId = null;
    if (patch.start !== false && patch.squadId !== undefined && patch.squadId !== crewed) queue(task, squads.leader(patch.squadId));
    if (patch.start !== false && patch.agentId !== undefined && patch.agentId !== null && patch.agentId !== before) queue(task, patch.agentId);
    if (handed !== null) {
      Object.assign(task, handed);
      if (patch.start !== false && handed.agentId !== null) queue(task, handed.agentId);
    }
    const moved = was.status !== task.status;
    inbox.acted(taskId, ([
      ["completed", moved && (task.status === "done" || task.status === "cancelled")],
      ["on_status", moved && task.status === "in_progress"],
      ["on_assignee", was.people !== peopleOf(task).join() || before !== task.agentId],
      ["on_priority", was.priority !== task.priority],
      ["on_project", was.projectId !== task.projectId],
      ["on_dates", was.dates !== `${task.startOn} ${task.dueOn}`],
      ["on_labels", was.labels !== task.labelIds.join()],
      ["on_agent_trigger", patch.start !== false && patch.agentId != null && patch.agentId !== before],
    ] as const).filter(([, did]) => did).map(([act]) => `auto_archive_${act}`));
    return touch(task);
  };

  const cancelRun = async (runId: string): Promise<Run> => {
    const run = runs.find((one) => one.id === runId);
    if (run === undefined) return docs.cancel(runId);
    if (!isActive(run)) throw new ApiError(409, "run_finished", "That run already finished");
    run.status = "cancelled";
    run.finishedAt = Date.now();
    history?.record(run.taskId, "run_cancelled", { runId });
    runChanged(run);
    return { ...run };
  };

  const chat = demoChat({
    me: ME, now: Date.now(), events, script: LIVE_SCRIPT, stepMs: REPLY_MS,
    file: (fileId) => files.calls.file("", fileId),
    changed: (chatId) => publish({ kind: "chat.changed", data: { chatId } }),
    deleted: (chatId) => publish({ kind: "chat.deleted", data: { chatId } }),
    ran: (run, last) => publish({ kind: "run.events", data: { run, last } }),
    lead: (projectId) => {
      const found = projects.find((one) => one.id === projectId);
      return found?.leadType === "agent" && found.leadId !== null ? { agentId: found.leadId, title: found.name } : null;
    },
    comment: async (taskId, text) => void (await client.comment("", taskId, { text }, `quick${Date.now()}`)),
    agentName: (id) => agents.find((one) => one.id === id)?.name,
    offline: (id) => agents.find((one) => one.id === id)?.online === false,
  });
  const builder = demoBuilder({
    machines: () => client.machines(""),
    skills: () => client.skills.list(""),
    taken: () => agents.map((one) => one.name),
    emojis: () => agents.flatMap((one) => (one.avatar != null && "emoji" in one.avatar ? [one.avatar.emoji] : [])),
    open: chat.hidden.open,
    drop: chat.hidden.drop,
    tell: (told) => publish({ kind: "agent_builder.draft", data: told }),
    id,
    stepMs: REPLY_MS,
  });
  const staff = demoAgents({ me: ME, agents, runs, tasks, publish, cancel: cancelRun, id });
  const checkins = demoCheckins({
    projects,
    chat: async (_agentId, _title, projectId) => (await chat.openLeadChat("", projectId)).id,
    changed: (projectId) => publish({ kind: "checkin.changed", data: { projectId } }),
  });

  const apps = demoApps({
    me: ME,
    owns: (agentId) => agents.find((one) => one.id === agentId)?.owner?.id === ME,
    changed: (serverId) => publish({ kind: "account.changed", data: { serverId } }),
    inbox: () => publish({ kind: "inbox.changed", data: { taskId: null } }),
  });
  const inbox = demoInbox(
    tasks,
    (taskId) => publish({ kind: "inbox.changed", data: { taskId } }),
    (taskId) => publish({ kind: "subscribers.changed", data: { taskId } }),
  );

  const { filed: _filed, question: _question, ...inboxCalls } = inbox;

  const keyed = new Map<string, string>();
  let about = "";
  const mine = { timeZone: null as string | null, gitName: null as string | null, gitEmail: null as string | null };
  const client: TeamClient = {
    aboutMe: async () => about,
    setAboutMe: async (next) => void (about = next),
    mySettings: async () => ({ ...mine, timeZone: mine.timeZone ?? getPrefs().timeZone }),
    saveMySettings: async (change) => {
      if (change.gitName != null && /[<>\r\n]/.test(change.gitName)) throw new ApiError(400, "bad_request", "A commit name may hold no <, > or line break");
      if (change.gitEmail != null && change.gitEmail !== "" && !/^[^\s<>@]+@[^\s<>@]+$/.test(change.gitEmail)) throw new ApiError(400, "bad_request", "That is not an email address");
      Object.assign(mine, change, "gitName" in change && { gitName: change.gitName?.trim() || null }, "gitEmail" in change && { gitEmail: change.gitEmail?.trim() || null });
      return { ...mine };
    },
    soleOwned: async () => {
      const own = (await client.workspaces()).filter((one) => one.role === "owner");
      const alone = await Promise.all(own.map(async (one) => ((await client.members(one.id)).filter((member) => member.role === "owner").length === 1 ? { id: one.id, name: one.name } : null)));
      return alone.flatMap((one) => one ?? []);
    },
    ...board.calls,
    ...own.calls,
    ...statuses.calls,
    processes: processes.api,
    moveTask: async (w, taskId, move) => {
      const task = find(taskId);
      const moves = move.status !== undefined && move.status !== task.status;
      if (moves) processes.allows(task.projectId, move.status!);
      const answer = await board.calls.moveTask(w, taskId, move);
      const { above: _above, below: _below, status: _status, ...whom } = move;
      if (whom.agentId !== undefined || whom.squadId !== undefined || whom.personId !== undefined || whom.personIds !== undefined) await patchTask(taskId, whom);
      const handed = moves && move.agentId === undefined && move.personId === undefined && move.personIds === undefined && move.squadId === undefined ? processes.handOff(task, move.status!) : null;
      if (handed === null) return answer;
      Object.assign(task, handed);
      if (move.start !== false && handed.agentId !== null) queue(task, handed.agentId);
      return touch(task);
    },
    ...demoBatch({ read: own.read, leader: squads.leader, statuses: statuses.list, tasks, agents, patch: patchTask, remove: (taskId) => board.calls.deleteTask("", taskId) }),
    ...files.calls,
    ...people,
    ...shelves.calls,
    removeMember: async (w, userId) => {
      await people.removeMember(w, userId);
      own.dropPerson(userId);
    },
    createProject: async (w, name, access, fields) => {
      const { openLead, ...rest } = fields ?? {};
      const made = await shelves.calls.createProject(w, name, access, rest);
      if (openLead === true) await checkins.greet(made.id);
      return made;
    },
    patchProject: async (w, projectId, patch) => {
      const { openLead, ...rest } = patch;
      const made = await shelves.calls.patchProject(w, projectId, rest);
      if (openLead === true) await checkins.greet(projectId);
      return made;
    },
    checkins: checkins.api,
    ...demoTalk({
      statuses: statuses.list, leader: squads.leader, agents, runs, files, find, queue, publish: (comment) => publish({ kind: "comment.changed", data: comment }), runChanged,
      me: ME, closed: (commentId, how) => inbox.question(commentId, how), make: (input) => client.createTask("", input), marked: (task) => void touch(task), record: (taskId, kind, data) => history?.record(taskId, kind, data),
    }),
    ...inboxCalls,
    inbox: async (w) => [...apps.rows(), ...(await inbox.inbox(w))],
    inboxRow: async (w, t, action) => {
      if (!apps.rows().some((row) => row.taskId === t)) await inbox.inboxRow(w, t, action);
    },
    apps: apps.api,
    extras: { me: ME },
    views: followedViews(demoViews(ME, tasks, publish, () => statuses.list().map((one) => one.key)), inbox.chosen),
    sessions: demoSessions(),
    docs,
    squads: squads.api,
    skills: demoSkills({ me: ME, owns: (agentId) => agents.find((one) => one.id === agentId)?.owner?.id === ME, publish }),
    tools: demoTools({ owns: (agentId) => agents.find((one) => one.id === agentId)?.owner?.id === ME, publish }),
    git,
    usage: demoUsage({ agents, tasks, runs, publish }),
    connections: demoConnections({ me: ME, workspaces: () => people.workspaces() }),
    policy: demoPolicy(),
    messengers: demoMessengers({
      me: ME,
      linked: (botId) => publish({ kind: "messenger.linked", data: { botId } }),
      changed: (botId, agentId) => publish({ kind: "messenger.changed", data: { botId, agentId } }),
    }),
    automation: demoAutomation({ me: ME, agents, tasks, runs, publish }),
    chat,
    me: async () => self,
    signedIn: () => true,
    login: async () => {},
    changePassword: async () => {},
    logout: async () => {},
    forget: () => {},
    ...demoMachines(),
    ...staff,
    builder,
    createAgent: async (w, input) => {
      const { skills, builder: session, squadId, ...rest } = input;
      if (squadId !== undefined) squads.join(squadId);
      const known = await client.skills.list(w);
      const unseen = (skills ?? []).filter((one) => !known.some((each) => each.id === one));
      if (unseen.length > 0) throw new ApiError(400, "bad_request", `there is no such skill: ${unseen.join(", ")}`);
      const made = await staff.createAgent(w, rest);
      if (skills !== undefined && skills.length > 0) await client.skills.give(w, made.id, skills);
      if (session !== undefined) await builder.remove(w, session);
      if (squadId !== undefined) squads.join(squadId, made.id);
      return made;
    },
    tasks: async () => ({ tasks: board.all(), seq }),
    task: async (_w, taskId) => ({ ...board.shown(find(taskId)), runs: runs.filter((run) => run.taskId === taskId).reverse().map((run) => ({ ...run })) }),
    createTask: async (_w, input, key) => {
      const held = tasks.find((one) => one.id === keyed.get(key ?? ""));
      if (held !== undefined) return { ...board.shown(held), replayed: true as const };
      const folded = (title: string): string => title.trim().replace(/\s+/g, " ").toLowerCase();
      const parentId = input.parentId ?? null;
      const twin = tasks.find((one) => folded(one.title) === folded(input.title) && one.createdBy === ME && one.parentId === parentId && one.projectId === (input.projectId ?? (parentId === null ? null : find(parentId).projectId)) && !["done", "cancelled"].includes(one.status));
      if (twin !== undefined && input.allowDuplicate !== true) throw new ApiError(409, "active_duplicate", "an open task of this title stands", { task: { id: twin.id, key: twin.key, title: twin.title } });
      const now = Date.now();
      const attach = files.take(input.fileIds ?? []);
      const parent = input.parentId === undefined ? undefined : find(input.parentId);
      shelves.requireOpen(input.projectId ?? parent?.projectId ?? null);
      const properties = await own.read({}, input.properties ?? {});
      const task: Task = filledTask({
        properties,
        id: id("t"), number: Math.max(...tasks.map((one) => one.number)) + 1, title: input.title, description: input.description ?? "",
        status: input.status ?? "todo", agentId: input.squadId === undefined ? (input.agentId ?? null) : squads.leader(input.squadId), personId: input.personIds?.[0] ?? input.personId ?? null, personIds: input.personIds ?? (input.personId === undefined ? [] : [input.personId]), squadId: input.squadId ?? null, createdBy: ME, createdAt: now, updatedAt: now, run: null,
        projectId: input.projectId ?? parent?.projectId ?? null, key: "", parentId: input.parentId ?? null, stage: input.stage ?? null,
        position: board.top(input.status ?? "todo"),
        priority: input.priority ?? "none", startOn: input.startOn ?? null, dueOn: input.dueOn ?? null, labelIds: input.labelIds ?? [], textRevision: 1, reactions: [],
      });
      task.key = `${tasks[0]?.key.split("-")[0] ?? "RMT"}-${task.number}`;
      tasks.push(task);
      if (key !== undefined) keyed.set(key, task.id);
      attach(task.id);
      if (task.agentId !== null && input.start !== false) queue(task, task.agentId);
      publish({ kind: "task.created", data: board.shown(task) });
      return touch(task);
    },
    patchTask: (_w, taskId, patch) => patchTask(taskId, patch),
    ...demoMore({ me: ME, agents, tasks, runs, events, projects, find, queue, touch, runChanged, createTask: (input) => client.createTask("", input), filed: (task, agentId) => inbox.filed(task, agentId) }),
    run: async (_w, runId) => ({ ...runs.find((run) => run.id === runId)! }),
    runEvents: async (_w, runId, after) => {
      const list = events.get(runId) ?? [];
      return { events: list.filter((event) => event.seq > after), last: list.length };
    },
    cancelRun: (_w, runId) => cancelRun(runId),
    health: async () => ({ version: "demo" }),
    workspaceTicket: async () => "demo",
    machineTicket: async () => "demo",
    subscribe: (_w, _after, listener) => {
      listeners.add(listener);
      listener.state(true);
      return () => listeners.delete(listener);
    },
  };
  history = demoHistory(tasks, (taskId, entry) => publish({ kind: "history.added", data: { taskId, entry } }), own.changes);
  return withoutComputer(typeof window !== "undefined" && new URLSearchParams(window.location.search).has("empty") ? emptied(client) : client);
}
