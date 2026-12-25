import { ApiError } from "../http";
import type { Extras, TeamClient } from "./api";
import { demoPeople } from "./demoPeople";
import type { FeedListener } from "./feed";
import { AGENTS, chats, COMMENTS, HISTORY, LIVE_SCRIPT, MACHINES, ME, NOTICES, RUNS, seedEvents, tasks as seedTasks } from "./demoData";
import { isActive, type Agent, type Chat, type ChatMessage, type FeedEvent, type Run, type RunEvent, type Task } from "./types";

const STEP_MS = 2500;
const REPLY_MS = 900;

/** The in-memory stand-in behind `?demo=1`: same interface, and nothing leaves the page. */
export function createDemoClient(): TeamClient {
  const agents: Agent[] = AGENTS.map((agent) => ({ ...agent }));
  const tasks: Task[] = seedTasks();
  const runs: Run[] = RUNS.map((run) => ({ ...run }));
  const events = seedEvents();
  for (const run of runs) run.lastEvent = events.get(run.id)?.length ?? 0;

  const listeners = new Set<FeedListener>();
  let seq = 0;
  let serial = 100;
  const id = (prefix: string): string => `${prefix}_demo${(serial += 1)}`;
  type Unnumbered = FeedEvent extends infer One ? (One extends FeedEvent ? Omit<One, "seq"> : never) : never;
  const publish = (event: Unnumbered): void => {
    seq += 1;
    for (const listener of listeners) listener.event({ ...event, seq } as FeedEvent);
  };
  const find = (taskId: string): Task => {
    const task = tasks.find((one) => one.id === taskId);
    if (task === undefined) throw new ApiError(404, "not_found", "No such task");
    return task;
  };
  const touch = (task: Task): Task => {
    task.updatedAt = Date.now();
    task.run = [...runs].reverse().find((run) => run.taskId === task.id) ?? null;
    publish({ kind: "task.changed", data: { ...task } });
    return { ...task };
  };
  const runChanged = (run: Run): void => {
    publish({ kind: "run.changed", data: { ...run } });
    touch(find(run.taskId));
  };

  const queue = (task: Task, agentId: string): void => {
    const agent = agents.find((one) => one.id === agentId);
    if (agent === undefined) return;
    const run: Run = {
      id: id("r"), taskId: task.id, agentId, machineId: agent.machineId, status: "queued", attempt: 1, cancelling: false,
      queuedAt: Date.now(), startedAt: null, finishedAt: null, text: null, error: null, sessionId: null, lastEvent: 0,
    };
    runs.push(run);
    events.set(run.id, []);
    publish({ kind: "run.changed", data: { ...run } });
  };

  // The working agent: one step at a time, round the script.
  let cursor = 3;
  window.setInterval(() => {
    for (const run of runs) {
      if (run.status === "queued" && agents.find((one) => one.id === run.agentId)?.online === true && Date.now() - run.queuedAt > 4000) {
        if (runs.some((other) => other.status === "running" && other.agentId === run.agentId) || run.id === "r_q14") continue;
        run.status = "running";
        run.startedAt = Date.now();
        runChanged(run);
      }
      if (run.status !== "running") continue;
      const list = events.get(run.id) ?? [];
      if (list.length >= 40) continue;
      const scripted = LIVE_SCRIPT[cursor % LIVE_SCRIPT.length]!;
      // Each round's calls and messages are new ones.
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

  const chatList: Chat[] = chats();
  const comments = [...COMMENTS];
  const changed = new Set<() => void>();
  const announce = (): void => {
    for (const listener of changed) listener();
  };
  const replies = new Map<string, number>();
  const chatOf = (chatId: string): Chat => chatList.find((one) => one.id === chatId)!;
  const settle = (chat: Chat, text: string, started: number): void => {
    chat.messages = chat.messages.map((message) =>
      message.role === "agent" && message.working ? { ...message, working: false, text, workedMs: Date.now() - started } : message,
    );
    announce();
  };

  const extras: Extras = {
    me: ME,
    chats: () => chatList,
    notices: () => NOTICES,
    comments: (taskId) => comments.filter((one) => one.taskId === taskId),
    history: (taskId) => {
      const written = HISTORY.filter((one) => one.taskId === taskId);
      return written.length > 0 ? written : [{ id: `h_${taskId}`, at: find(taskId).createdAt, text: `${ME} created the task` }];
    },
    addComment: (taskId, parentId, body) => {
      comments.push({ id: id("c"), taskId, parentId, author: ME, agentId: null, at: Date.now(), body });
      announce();
    },
    newChat: (agentId) => {
      const chat: Chat = { id: id("h"), agentId, title: "New chat", unread: 0, pinned: false, messages: [] };
      chatList.unshift(chat);
      announce();
      return chat.id;
    },
    send: (chatId, text) => {
      const chat = chatOf(chatId);
      const started = Date.now();
      if (chat.messages.length === 0) chat.title = text.slice(0, 60);
      const reply: ChatMessage = { id: id("m"), role: "agent", at: started + 1, text: "", steps: [], working: true, workedMs: 0 };
      chat.messages = [...chat.messages, { id: id("m"), role: "you", at: started, text }, reply];
      announce();
      let count = 0;
      const timer = window.setInterval(() => {
        count += 1;
        if (count > 4) {
          window.clearInterval(timer);
          settle(chat, "Done. I read the files involved and nothing else needs to change for that.", started);
          return;
        }
        const step = LIVE_SCRIPT.filter((one) => one.kind === "tool_call")[count]!.data as { kind: string; title: string };
        chat.messages = chat.messages.map((message) =>
          message.id === reply.id && message.role === "agent"
            ? { ...message, steps: [...message.steps, { id: `${reply.id}-${count}`, verb: step.kind === "execute" ? "run" : (step.kind as "read" | "edit" | "search"), title: step.title, detail: "ok" }] }
            : message,
        );
        announce();
      }, REPLY_MS);
      replies.set(chatId, timer);
    },
    stop: (chatId) => {
      window.clearInterval(replies.get(chatId));
      settle(chatOf(chatId), "Stopped.", Date.now());
    },
    read: (chatId) => {
      const chat = chatOf(chatId);
      if (chat.unread === 0) return;
      chat.unread = 0;
      announce();
    },
    onChange: (listener) => {
      changed.add(listener);
      return () => changed.delete(listener);
    },
  };

  return {
    ...demoPeople(agents, (prefix) => {
      for (const task of tasks) task.key = `${prefix}-${task.number}`;
    }),
    extras,
    me: async () => ({ id: ME, name: ME }),
    signedIn: () => true,
    login: async () => {},
    logout: async () => {},
    forget: () => {},
    machines: async () => MACHINES,
    agents: async () => agents.map((agent) => ({ ...agent })),
    createAgent: async (_w, input) => {
      const agent: Agent = { ...input, instructions: input.instructions ?? "", id: id("g"), online: true, busy: false };
      agents.push(agent);
      publish({ kind: "agent.created", data: agent });
      return agent;
    },
    tasks: async () => ({ tasks: tasks.map((task) => ({ ...task })), seq }),
    task: async (_w, taskId) => ({ ...find(taskId), runs: runs.filter((run) => run.taskId === taskId).reverse().map((run) => ({ ...run })) }),
    createTask: async (_w, input) => {
      const now = Date.now();
      const task: Task = {
        id: id("t"), number: Math.max(...tasks.map((one) => one.number)) + 1, title: input.title, description: input.description ?? "",
        status: input.status ?? "todo", agentId: input.agentId ?? null, createdBy: ME, createdAt: now, updatedAt: now, run: null,
        projectId: input.projectId ?? null, key: "",
        ...(input.parentId !== undefined && { parentId: input.parentId }),
      };
      task.key = `${tasks[0]?.key.split("-")[0] ?? "RMT"}-${task.number}`;
      tasks.push(task);
      if (task.agentId !== null) queue(task, task.agentId);
      publish({ kind: "task.created", data: { ...task } });
      return touch(task);
    },
    patchTask: async (_w, taskId, patch) => {
      const task = find(taskId);
      const before = task.agentId;
      Object.assign(task, patch);
      if (patch.agentId !== undefined && patch.agentId !== null && patch.agentId !== before) queue(task, patch.agentId);
      return touch(task);
    },
    run: async (_w, runId) => ({ ...runs.find((run) => run.id === runId)! }),
    runEvents: async (_w, runId, after) => {
      const list = events.get(runId) ?? [];
      return { events: list.filter((event) => event.seq > after), last: list.length };
    },
    cancelRun: async (_w, runId) => {
      const run = runs.find((one) => one.id === runId)!;
      if (!isActive(run)) throw new ApiError(409, "run_finished", "That run already finished");
      run.status = "cancelled";
      run.finishedAt = Date.now();
      runChanged(run);
      return { ...run };
    },
    workspaceTicket: async () => "demo",
    machineTicket: async () => "demo",
    subscribe: (_w, _after, listener) => {
      listeners.add(listener);
      listener.state(true);
      return () => listeners.delete(listener);
    },
  };
}
