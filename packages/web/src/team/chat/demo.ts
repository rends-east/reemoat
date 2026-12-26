import { ApiError } from "../../http";
import type { Run, RunEvent, TeamFile } from "../types";
import type { ChatApi } from "./api";
import type { Chat, ChatDraft, ChatMessage } from "./model";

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
}

interface Held {
  chat: Chat;
  messages: ChatMessage[];
  head: { run: Run; message: ChatMessage } | null;
  waiting: { message: ChatMessage; run: Run }[];
  keys: Map<string, { content: string; answer: { message: ChatMessage; run: Run; waiting: boolean } }>;
  timer?: ReturnType<typeof setInterval>;
}

export function demoChat(deps: DemoChatDeps): ChatApi {
  const held = new Map<string, Held>();
  const drafts = new Map<string, ChatDraft>();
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
    question: { question: "Should the notes go out today?", options: ["Yes, today", "Wait for RMT-7"], multiple: false, note: null, agentId: "g_builder", answer: null },
  }));

  const start = (one: Held, said: ChatMessage, run: Run): void => {
    add(one, said);
    run.status = "running";
    run.startedAt = Date.now();
    one.head = { run, message: said };
    one.chat.run = run;
    const steps: RunEvent[] = [];
    deps.events.set(run.id, steps);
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
    const head = one.head;
    if (head === null) return;
    head.run.status = kind === "stopped" || kind === null ? "cancelled" : "succeeded";
    head.run.finishedAt = Date.now();
    if (kind !== null) add(one, message(one.chat.id, "agent", text, Date.now(), { kind, runId: head.run.id }));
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

  return {
    answer: async (_w, c, m, choices) => {
      const said = find(c).messages.find((one) => one.id === m);
      if (said?.question === undefined) throw new ApiError(404, "not_found", "There is no such message");
      if (said.question.answer !== null) throw new ApiError(409, "already_answered", "That question was already answered.");
      said.question = { ...said.question, answer: { by: deps.me, choices, at: Date.now() } };
      deps.changed(c);
    },
    list: async () => copy([...held.values()].map((one) => one.chat)),
    create: async (_w, agentId) => {
      const chatId = id("h");
      const chat: Chat = { id: chatId, agentId, title: "", status: "active", createdAt: Date.now(), lastAt: Date.now(), last: null, unread: 0, run: null, machineOwner: deps.me };
      held.set(chatId, { chat, messages: [], head: null, waiting: [], keys: new Map() });
      return copy(chat);
    },
    get: async (_w, c) => copy(find(c).chat),
    patch: async (_w, c, patch) => {
      const { chat } = find(c);
      Object.assign(chat, patch);
      if (patch.status === "archived") chat.unread = 0;
      deps.changed(c);
      return copy(chat);
    },
    remove: async (_w, c) => {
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
      const content = JSON.stringify([input.text, input.fileIds ?? []]);
      const before = one.keys.get(input.key);
      if (before !== undefined) {
        if (before.content !== content) throw new ApiError(409, "key_reused", "That message was already sent with other content");
        return copy(before.answer);
      }
      const files = await Promise.all((input.fileIds ?? []).map(deps.file));
      const run: Run = {
        id: id("r"), taskId: c, agentId: one.chat.agentId, machineId: "", status: "queued", attempt: 1, cancelling: false,
        queuedAt: Date.now(), startedAt: null, finishedAt: null, text: null, error: null, sessionId: null, lastEvent: 0,
      };
      const said = message(c, "person", input.text, Date.now(), { files, runId: run.id });
      const waiting = one.head !== null;
      const answer = { message: said, run, waiting };
      one.keys.set(input.key, { content, answer });
      if (waiting) one.waiting.push({ message: said, run });
      else start(one, said, run);
      deps.changed(c);
      return copy(answer);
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
}
