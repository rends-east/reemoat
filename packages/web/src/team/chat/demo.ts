import { TROUBLE } from "../demoTrouble";
import { asked, demoAnswer, demoDismiss, item } from "../questions/demo";
import { ApiError } from "../../http";
import type { Run, RunEvent, TeamFile } from "../types";
import type { ChatApi } from "./api";
import { demoExtra } from "./demoExtra";
import { quotable, quoteOf, type Chat, type ChatDraft, type ChatMessage } from "./model";

export interface DemoChatDeps {
  me: string;
  now: number;
  events: Map<string, RunEvent[]>;
  script: readonly { kind: string; data: unknown }[];
  file(id: string): Promise<TeamFile>;
  changed(chatId: string): void;
  deleted(chatId: string): void;
  ran(runId: string, last: number): void;
  stepMs: number;
  agentName?(id: string): string | undefined;
  /** Whether the agent's machine is away: its run then stays queued. */
  offline?(agentId: string): boolean;
  /** The agent that leads a project, and the project's name. */
  lead?(projectId: string): { agentId: string; title: string } | null;
  comment?(taskId: string, text: string): Promise<void>;
}

interface Held {
  chat: Chat;
  messages: ChatMessage[];
  head: { run: Run; message: ChatMessage } | null;
  waiting: { message: ChatMessage; run: Run }[];
  keys: Map<string, { content: string; answer: { message: ChatMessage; run: Run; waiting: boolean; passed?: boolean } }>;
  timer?: ReturnType<typeof setInterval>;
  /** A builder's chat: in no list, answered by its own script. */
  talk?: (text: string, done: (kind: "message" | "stopped", text: string) => void) => () => void;
  quiet?: () => void;
}

export interface HiddenChats {
  open(talk: NonNullable<Held["talk"]>, seeded: [string, string][]): string;
  drop(chatId: string): void;
}

export function demoChat(deps: DemoChatDeps): ChatApi & { hidden: HiddenChats } {
  const held = new Map<string, Held>();
  const drafts = new Map<string, ChatDraft>();
  const made = new Map<string, { content: string; chat: string }>();
  let n = 0;
  const id = (prefix: string): string => `${prefix}_demo${(n += 1)}`;
  const find = (c: string): Held => {
    const one = held.get(c);
    if (one === undefined) throw new ApiError(404, "not_found", "There is no such chat");
    return one;
  };
  const message = (chatId: string, by: ChatMessage["by"], text: string, at: number, rest: Partial<ChatMessage> = {}): ChatMessage => ({
    id: id("m"), chatId, by, kind: "message", text, files: [], runId: null, at, editedAt: null, ...rest,
  });
  const add = (one: Held, said: ChatMessage): void => {
    one.messages.push(said);
    one.chat.lastAt = said.at;
    one.chat.last = { by: said.by, kind: said.kind, excerpt: said.text.slice(0, 120) };
  };
  const seed = (chatId: string, agentId: string, title: string, unread: number, turns: [string, string][], owner: string): void => {
    const chat: Chat = { id: chatId, agentId, title, status: "active", createdAt: deps.now - 7 * 3_600_000, lastAt: 0, last: null, unread, run: null, machineOwner: owner };
    const one: Held = { chat, messages: [], head: null, waiting: [], keys: new Map() };
    turns.forEach(([asked, answer], index) => {
      const at = deps.now - (turns.length - index) * 25 * 60_000;
      add(one, message(chatId, "person", asked, at));
      add(one, message(chatId, "agent", answer, at + 60_000));
    });
    held.set(chatId, one);
  };
  seed("h_release", "g_builder", "What is left before the release?", 0, [
    ["What is left before we can cut the release?", "Three things are open.\n\n1. **RMT-3**, resuming an interrupted turn, is in progress.\n2. **RMT-7**, the sign-in rate limit, waits for your review.\n3. **RMT-10**, the dark palette pass, also waits for review.\n\nNothing else blocks `v0.16`."],
    ["Draft the release notes from those commits.", "Here is a draft.\n\n### Added\n- A board of tasks across your machines\n- Live steps while an agent works\n\n### Fixed\n- The composer stays above the Android keyboard"],
  ], deps.me);
  seed("h_relay", "g_reviewer", "Idle channels on the relay", 1, [
    ["Where would an idle channel be closed?", "Most likely the proxy in front of the relay: its read timeout is one hour and no ping is sent in between."],
  ], "u_other");

  const channel = (chatId: string, group: boolean, asked: [string, string][], delivery?: "failed" | "unknown"): void => {
    const one = held.get(chatId)!;
    one.chat.channel = { kind: "telegram", botId: "b_demo_telegram", group, current: true };
    let turn = 0;
    for (const said of one.messages) {
      if (said.by !== "person") continue;
      const [userId, name] = asked[turn++ % asked.length]!;
      Object.assign(said, { sender: { id: userId, name }, via: "telegram" });
    }
    if (delivery !== undefined) one.messages.at(-1)!.delivery = delivery;
  };
  seed("h_ops", "g_builder", "Is the nightly build green?", 0, [
    ["Is the nightly build green?", "Yes. All checks passed at 03:10."],
    ["And the one before it?", "It failed once on a flaky browser test and passed when run again."],
  ], deps.me);
  channel("h_ops", true, [[deps.me, "Rin"], ["u_other", "Sam"]], "failed");
  seed("h_phone", "g_builder", "Anything waiting for me?", 0, [["Anything waiting for me?", "Two tasks wait for your review."]], deps.me);
  channel("h_phone", false, [[deps.me, "Rin"]], "unknown");

  add(held.get("h_release")!, message("h_release", "agent", "Should the notes go out today?", deps.now - 60_000, {
    question: asked("g_builder", [item("q1", "Should the notes go out today?", [["Yes, today", "Everything that is merged goes in them.", true], "Wait for RMT-7"]), item("q2", "Where should they go?", ["The changelog alone", "The changelog and a letter"])]),
  }));

  const start = (one: Held, said: ChatMessage, run: Run): void => {
    add(one, said);
    run.status = "running";
    run.startedAt = Date.now();
    one.head = { run, message: said };
    one.chat.run = run;
    const steps: RunEvent[] = [];
    deps.events.set(run.id, steps);
    if (deps.offline?.(one.chat.agentId) === true) {
      run.status = "queued";
      run.startedAt = null;
      return;
    }
    if (one.talk !== undefined) {
      one.quiet = one.talk(said.text, (kind, text) => finish(one, kind, text));
      return;
    }
    one.timer = setInterval(() => {
      const next = deps.script[steps.length];
      if (next !== undefined && steps.length < 6) {
        steps.push({ seq: steps.length + 1, at: Date.now(), ...next } as RunEvent);
        run.lastEvent = steps.length;
        return deps.ran(run.id, run.lastEvent);
      }
      finish(one, "message", "Done. I read the files involved and nothing else needs to change for that.");
    }, deps.stepMs);
  };
  const finish = (one: Held, kind: ChatMessage["kind"] | null, text: string): void => {
    clearInterval(one.timer);
    one.quiet?.();
    const head = one.head;
    if (head === null) return;
    head.run.status = kind === "stopped" || kind === null ? "cancelled" : "succeeded";
    head.run.finishedAt = Date.now();
    if (kind !== null) {
      const tools = (deps.events.get(head.run.id) ?? []).filter((each) => each.kind === "tool_call").length;
      const answered = message(one.chat.id, "agent", text, Date.now(), { kind, runId: head.run.id, took: head.run.finishedAt - (head.run.startedAt ?? head.run.finishedAt), steps: tools });
      add(one, answered);
    }
    one.head = null;
    one.chat.run = null;
    const next = one.waiting.shift();
    if (next !== undefined) start(one, { ...next.message, at: Date.now() }, next.run);
    deps.changed(one.chat.id);
  };
  const waitingAt = (one: Held, m: string): number => {
    const index = one.waiting.findIndex((each) => each.message.id === m);
    if (index < 0) throw new ApiError(409, "not_waiting", "That message is no longer waiting");
    return index;
  };
  const toDraft = (said: ChatMessage): void => {
    const draft = { id: id("d"), chatId: said.chatId, text: said.text, files: said.files };
    drafts.set(draft.id, draft);
  };
  const copy = <T>(value: T): T => structuredClone(value);
  const newRun = (c: string, one: Held): Run => ({
    id: id("r"), taskId: c, agentId: one.chat.agentId, machineId: "", status: "queued", attempt: 1, cancelling: false,
    queuedAt: Date.now(), startedAt: null, finishedAt: null, text: null, error: null, sessionId: null, lastEvent: 0,
  });
  const notice = (one: Held, text: string): void => add(one, message(one.chat.id, "agent", text, Date.now(), { kind: "project_notice" }));
  const front = (one: Held, m: string): number => {
    const [each] = one.waiting.splice(waitingAt(one, m), 1);
    return one.waiting.unshift(each!);
  };
  /** Into the running turn, or that turn is stopped where its words would not reach it. */
  const sayNow = (one: Held, m: string): boolean => {
    front(one, m);
    const head = one.head;
    if (head === null) return false;
    const said = one.waiting[0]!.message;
    if (said.text.includes("mention://skill/")) {
      finish(one, "stopped", "");
      return false;
    }
    said.sending = true;
    setTimeout(() => {
      const at = one.waiting.findIndex((each) => each.message === said);
      if (at < 0) return;
      delete said.sending;
      if (one.head === head) {
        one.waiting.splice(at, 1);
        add(one, { ...said, into: head.run.id });
      }
      deps.changed(one.chat.id);
    }, Math.min(deps.stepMs, 2_500));
    return true;
  };

  if (deps.lead !== undefined) {
    seed("h_lead", "g_builder", "Daemon", 0, [["How does the project stand?", "Two tasks wait for your review; the reconnect fix is in progress."]], deps.me);
    Object.assign(held.get("h_lead")!.chat, { lead: "p_daemon", projectId: "p_daemon" });
    notice(held.get("h_lead")!, "The history was compacted.");
  }
  seed("h_scout", "g_scout", "Read the mail notes", 0, [], deps.me);
  {
    const scout = held.get("h_scout")!;
    const asked = message("h_scout", "person", "Read the notes from Monday and say what is owed.", deps.now - 5 * 3_600_000, { runId: "r_demo_scout" });
    add(scout, asked);
    const run: Run = { id: "r_demo_scout", taskId: "h_scout", agentId: "g_scout", machineId: "m_attic", status: "queued", attempt: 1, cancelling: false, queuedAt: asked.at, startedAt: null, finishedAt: null, text: null, error: null, sessionId: null, lastEvent: 0 };
    scout.head = { run, message: asked };
    scout.chat.run = run;
  }
  seed("h_stopped", "g_reviewer", "Sum up the open reviews", 0, [["Sum up the open reviews.", "Two are open."]], deps.me);
  add(held.get("h_stopped")!, message("h_stopped", "agent", "", deps.now - 6 * 3_600_000, { kind: "stopped" }));
  if (TROUBLE) add(held.get("h_stopped")!, message("h_stopped", "agent", "", deps.now - 5 * 3_600_000, { kind: "stopped", error: { code: "machine_removed", message: "" } }));
  seed("h_old", "g_builder", "Last week's notes", 0, [["Keep these notes.", "Kept."]], deps.me);
  held.get("h_old")!.chat.status = "archived";
  held.get("h_old")!.chat.lastAt = deps.now - 6 * 86_400_000;
  // Older than the rest, so it stays at the foot of the list.
  seed("h_flaky", "g_builder", "Why is the browser test flaky?", 0, [], deps.me);
  {
    const flaky = held.get("h_flaky")!;
    const asked = message("h_flaky", "person", "Why does the browser test fail now and then?", deps.now - 9 * 3_600_000, { runId: "r_demo_flaky" });
    add(flaky, asked);
    add(flaky, message("h_flaky", "agent", "", asked.at + 30_000, { kind: "error", runId: "r_demo_flaky", error: { code: "agent_failed", message: "The agent's program stopped unexpectedly", help: "retry" } }));
    const release = held.get("h_release")!;
    const [question, answer, followUp] = release.messages;
    followUp!.quote = quoteOf(answer!);
    answer!.pinnedAt = deps.now - 3_600_000;
    question!.pinnedAt = deps.now - 7_200_000;
    release.chat.pinnedAt = deps.now - 3_600_000;
    release.chat.projectId = "p_web";
    release.messages.splice(-1, 0, message("h_release", "person", "", deps.now - 120_000, { kind: "wakeup", wakeup: { id: "k_ci", title: "Watch the nightly build" } }));
  }

  {
    const relay = held.get("h_relay")!;
    const answered = relay.messages.at(-1)!;
    const steps = deps.script.slice(0, 6).map((each, at) => ({ seq: at + 1, at: deps.now - 3_600_000 + at * 2_000, ...each }) as RunEvent);
    deps.events.set("r_demo_relay", steps);
    Object.assign(answered, { runId: "r_demo_relay", took: 12_000, steps: steps.filter((each) => each.kind === "tool_call").length });
    const scout = held.get("h_scout")!;
    for (const text of ["And who tests it?", "Put it in the release notes too."]) {
      const run: Run = { ...newRun("h_scout", scout), queuedAt: deps.now - 60_000 };
      scout.waiting.push({ message: message("h_scout", "person", text, deps.now - 60_000, { runId: run.id }), run });
    }
    const failed = (chatId: string, title: string, asked: string, ago: number, error: NonNullable<ChatMessage["error"]>): void => {
      seed(chatId, "g_builder", title, 0, [], deps.me);
      const one = held.get(chatId)!;
      const runId = `r_demo_${chatId}`;
      add(one, message(chatId, "person", asked, deps.now - ago, { runId }));
      add(one, message(chatId, "agent", "", deps.now - ago + 30_000, { kind: "error", runId, error, took: 30_000, steps: 0 }));
    };
    const log = Array.from({ length: 24 }, (_, at) => `03:1${at % 10} relay  channel ${at + 1} closed after 3600 s without a frame`).join("\n");
    failed("h_full", "Read the whole relay log", `Read this log and say what is odd about it.\n\n${log}`, 10 * 3_600_000, { code: "context_overflow", message: "prompt is too long: 214000 tokens > 200000 maximum", help: "new_chat" });
    failed("h_signin", "Check the nightly run", "Did the nightly run pass?", 11 * 3_600_000, { code: "provider_auth", message: "401 authentication_error: invalid x-api-key", help: "settings" });
  }

  const hidden: HiddenChats = {
    open: (talk, seeded) => {
      const chatId = id("h");
      seed(chatId, "g_hidden", "", 0, seeded, deps.me);
      held.get(chatId)!.talk = talk;
      return chatId;
    },
    drop: (chatId) => {
      held.get(chatId)?.quiet?.();
      held.delete(chatId);
    },
  };
  const listed = (): Held[] => [...held.values()].filter((one) => one.talk === undefined);

  const extra = demoExtra({
    me: deps.me,
    now: deps.now,
    chats: listed,
    find,
    changed: deps.changed,
    id,
    ...(deps.comment !== undefined && { comment: deps.comment }),
    ...(deps.agentName !== undefined && { agentName: deps.agentName }),
    send: (c, text) => api.send("", c, { text, key: id("key") }),
  });
  const woken = async (chat: Chat): Promise<Chat> => {
    const live = (await extra.wakeups("", chat.id)).filter((one) => one.state === "active");
    const times = live.flatMap((one) => (one.kind === "condition" || one.nextAt === null ? [] : [one.nextAt]));
    return { ...chat, wakeAt: times.length === 0 ? null : Math.min(...times), wakes: live.length };
  };

  const api: ChatApi & { hidden: HiddenChats } = {
    hidden,
    ...extra,
    frontWaiting: async (_w, c, m) => {
      front(find(c), m);
      deps.changed(c);
    },
    sayNow: async (_w, c, m) => {
      const passed = sayNow(find(c), m);
      deps.changed(c);
      return { passed };
    },
    reorder: async (_w, c, ids) => {
      const one = find(c);
      const places = ids.map((each) => waitingAt(one, each)).sort((a, b) => a - b);
      const named = ids.map((each) => one.waiting[waitingAt(one, each)]!);
      places.forEach((at, index) => (one.waiting[at] = named[index]!));
      deps.changed(c);
    },
    clearQueue: async (_w, c) => {
      find(c).waiting = [];
      deps.changed(c);
    },
    retry: async (_w, c, m) => {
      const one = find(c);
      const failed = one.messages.at(-1);
      const asked = one.messages.find((each) => each.by === "person" && each.runId === failed?.runId);
      if (failed?.id !== m || failed.kind !== "error" || asked === undefined || one.head !== null) throw new ApiError(409, "not_retryable", "only the newest failed turn is run again");
      const run = newRun(c, one);
      run.status = "running";
      run.startedAt = Date.now();
      asked.runId = run.id;
      one.head = { run, message: asked };
      one.chat.run = run;
      deps.events.set(run.id, []);
      one.timer = setInterval(() => finish(one, "message", "It waits for a fixed time instead of for the list to draw."), deps.stepMs);
      deps.changed(c);
    },
    leadChat: async (_w, projectId) => {
      const found = [...held.values()].find((one) => one.chat.lead === projectId);
      return copy({ agentId: deps.lead?.(projectId)?.agentId ?? null, ownerId: found === undefined ? null : deps.me, chat: found?.chat ?? null });
    },
    openLeadChat: async (_w, projectId) => {
      const lead = deps.lead?.(projectId) ?? null;
      if (lead === null) throw new ApiError(400, "bad_request", "this project has no lead agent");
      const found = [...held.values()].find((one) => one.chat.lead === projectId);
      if (found !== undefined) {
        found.chat.status = "active";
        deps.changed(found.chat.id);
        return copy(found.chat);
      }
      const chatId = id("h");
      const chat: Chat = { id: chatId, agentId: lead.agentId, title: lead.title, status: "active", createdAt: Date.now(), lastAt: Date.now(), last: null, unread: 0, run: null, machineOwner: deps.me, lead: projectId, projectId };
      held.set(chatId, { chat, messages: [], head: null, waiting: [], keys: new Map() });
      deps.changed(chatId);
      return copy(chat);
    },
    compact: async (_w, projectId) => {
      const one = [...held.values()].find((each) => each.chat.lead === projectId);
      if (one === undefined) throw new ApiError(403, "chat_forbidden", "not yours");
      if (one.head !== null) throw new ApiError(409, "chat_busy", "the agent is busy in this chat");
      if (one.messages.at(-1)?.kind === "project_notice") return { compacted: false };
      notice(one, "The history was compacted.");
      deps.changed(one.chat.id);
      return { compacted: true };
    },
    answer: async (_w, c, m, body) => {
      const said = find(c).messages.find((one) => one.id === m);
      const { question, reply } = demoAnswer(said?.question, body, deps.me);
      const sent = await api.send("", c, { text: reply, key: id("key") });
      said!.question = { ...question, answer: { ...question.answer!, messageId: sent.message.id } };
      deps.changed(c);
    },
    dismiss: async (_w, c, m) => {
      const said = find(c).messages.find((one) => one.id === m);
      said!.question = demoDismiss(said?.question, deps.me);
      deps.changed(c);
    },
    list: async () => copy(await Promise.all(listed().map(async (one) => ({ ...(await woken(one.chat)), waiting: one.waiting.length })))),
    create: async (_w, agentId, first) => {
      const before = first?.key === undefined ? undefined : made.get(first.key);
      const content = JSON.stringify([agentId, first?.text ?? "", first?.fileIds ?? [], first?.quoteId ?? ""]);
      if (before !== undefined) {
        if (before.content !== content) throw new ApiError(409, "key_reused", "That message was already sent with other content");
        const kept = find(before.chat);
        const said = kept.keys.get(first!.key!);
        return copy({ ...kept.chat, ...(said !== undefined && { sent: said.answer }) });
      }
      const chatId = id("h");
      const chat: Chat = { id: chatId, agentId, title: "", status: "active", createdAt: Date.now(), lastAt: Date.now(), last: null, unread: 0, run: null, machineOwner: deps.me, ...(first?.projectId !== undefined && { projectId: first.projectId }) };
      held.set(chatId, { chat, messages: [], head: null, waiting: [], keys: new Map() });
      if (first?.key !== undefined) made.set(first.key, { content, chat: chatId });
      const said = first !== undefined && (first.text !== undefined || first.fileIds !== undefined);
      if (!said) return copy(chat);
      const sent = await api.send("", chatId, { text: first.text ?? "", key: first.key ?? id("key"), ...(first.fileIds !== undefined && { fileIds: first.fileIds }), ...(first.quoteId !== undefined && { quoteId: first.quoteId }) });
      return copy({ ...find(chatId).chat, sent });
    },
    get: async (_w, c) => copy(await woken(find(c).chat)),
    patch: async (_w, c, patch) => {
      const { chat } = find(c);
      if (patch.projectId !== undefined && chat.lead != null) throw new ApiError(409, "lead_chat", "a project's lead chat stays with its project");
      const { pinned, ...rest } = patch;
      Object.assign(chat, rest);
      if (pinned !== undefined) chat.pinnedAt = pinned ? (chat.pinnedAt ?? Date.now()) : null;
      if (patch.status === "archived") chat.unread = 0;
      deps.changed(c);
      return copy(await woken(chat));
    },
    remove: async (_w, c) => {
      if (find(c).chat.status !== "archived") throw new ApiError(409, "chat_active", "archive the chat first");
      clearInterval(find(c).timer);
      held.delete(c);
      for (const draft of drafts.values()) if (draft.chatId === c) drafts.delete(draft.id);
      deps.deleted(c);
    },
    messages: async (_w, c, before) => {
      const all = find(c).messages;
      const end = before === null ? all.length : all.findIndex((one) => one.id === before);
      const from = Math.max(0, end - 50);
      return copy({ messages: all.slice(from, end).reverse(), next: from > 0 ? all[from]!.id : null });
    },
    send: async (_w, c, input) => {
      const one = find(c);
      if (one.chat.channel?.group === true) throw new ApiError(409, "channel_chat", "this chat is written to from its messenger");
      if (one.chat.status === "archived") throw new ApiError(409, "chat_archived", "This chat is archived");
      const content = JSON.stringify([input.text, input.fileIds ?? [], ...(input.quoteId === undefined ? [] : [input.quoteId])]);
      const before = one.keys.get(input.key);
      if (before !== undefined) {
        if (before.content !== content) throw new ApiError(409, "key_reused", "That message was already sent with other content");
        return copy(before.answer);
      }
      const files = await Promise.all((input.fileIds ?? []).map(deps.file));
      const quoted = input.quoteId === undefined ? undefined : one.messages.find((each) => each.id === input.quoteId && quotable(each));
      if (input.quoteId !== undefined && quoted === undefined) throw new ApiError(409, "quoted_message_unavailable", "that message cannot be quoted");
      const run = newRun(c, one);
      const said = message(c, "person", input.text, Date.now(), { files, runId: run.id, ...(quoted !== undefined && { quote: quoteOf(quoted) }) });
      const waiting = one.head !== null;
      const answer = { message: said, run, waiting };
      one.keys.set(input.key, { content, answer });
      if (waiting) one.waiting.push({ message: said, run });
      else start(one, said, run);
      const passed = input.now === true && waiting ? sayNow(one, said.id) : undefined;
      deps.changed(c);
      return copy({ ...answer, ...(passed !== undefined && { passed }) });
    },
    queue: async (_w, c) => {
      const { head, waiting } = find(c);
      return copy({ head, waiting });
    },
    editWaiting: async (_w, c, m, text) => {
      const one = find(c);
      const each = one.waiting[waitingAt(one, m)]!;
      each.message = { ...each.message, text, editedAt: Date.now() };
      deps.changed(c);
      return copy(each.message);
    },
    dropWaiting: async (_w, c, m, keep) => {
      const one = find(c);
      const [gone] = one.waiting.splice(waitingAt(one, m), 1);
      if (keep) toDraft(gone!.message);
      deps.changed(c);
    },
    stop: async (_w, c) => {
      const one = find(c);
      const head = one.head;
      if (head === null) throw new ApiError(409, "nothing_running", "Nothing is running");
      const silent = (deps.events.get(head.run.id) ?? []).length === 0;
      if (silent) {
        one.messages = one.messages.filter((said) => said.id !== head.message.id);
        toDraft(head.message);
      }
      finish(one, silent ? null : "stopped", "");
      return copy(head.run);
    },
    drafts: async () => copy([...drafts.values()]),
    dropDraft: async (_w, d) => void drafts.delete(d),
    read: async (_w, c) => void (find(c).chat.unread = 0),
  };
  return api;
}
