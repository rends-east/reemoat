import { useSyncExternalStore } from "react";
import { ApiError } from "../../http";
import { chatErrorText } from "./words";
import type { FeedEvent } from "../types";
import type { ChatApi } from "./api";
import { draftAgent, draftChat } from "./fresh";
import { addOlder, mergeNewest, sortChats, type Chat, type ChatDraft, type Feed, type Queue } from "./model";

export interface ChatState {
  chats: Chat[] | null;
  feeds: ReadonlyMap<string, Feed>;
  queues: ReadonlyMap<string, Queue>;
  drafts: ChatDraft[];
  /** Chats read by id that stand in no list: an agent builder's. */
  aside: ReadonlyMap<string, Chat>;
  /** The project picked for a chat that is not made yet, by its draft id. */
  picked: ReadonlyMap<string, string>;
}

export interface ChatBoxDeps {
  api: ChatApi;
  workspace(): string | null;
  refused(text: string): void;
  signedOut(): void;
}

const EMPTY: ChatState = { chats: null, feeds: new Map(), queues: new Map(), drafts: [], aside: new Map(), picked: new Map() };

export class ChatBox {
  private state: ChatState = EMPTY;
  private readonly listeners = new Set<() => void>();
  private readonly turns = new Map<string, number>();
  /** Drafts already in an input, which a read answered before their removal must not bring back. */
  private readonly taken = new Set<string>();
  private readonly unlisted = new Set<string>();
  private generation = 0;
  private listTurn = 0;
  private readonly sends = new Map<string, Promise<unknown>>();
  private readonly madeListeners = new Set<(draft: string, chatId: string) => void>();

  private constructor(private readonly deps: ChatBoxDeps) {}

  static create(deps: ChatBoxDeps): ChatBox {
    return new ChatBox(deps);
  }

  get = (): ChatState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Told when a first message has made the chat of a draft. */
  onMade = (listener: (draft: string, chatId: string) => void): (() => void) => {
    this.madeListeners.add(listener);
    return () => this.madeListeners.delete(listener);
  };

  private set(patch: Partial<ChatState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  reset(): void {
    this.generation += 1;
    this.turns.clear();
    this.taken.clear();
    this.unlisted.clear();
    this.set(EMPTY);
  }

  private failed(cause: unknown): void {
    if (ApiError.isApiError(cause) && cause.status === 401) this.deps.signedOut();
    else this.deps.refused(chatErrorText(cause));
  }

  /** One action; a refusal is said in words and answers false. */
  async act(work: (w: string) => Promise<unknown>): Promise<boolean> {
    const w = this.deps.workspace();
    if (w === null) return false;
    try {
      await work(w);
      return true;
    } catch (cause) {
      this.failed(cause);
      return false;
    }
  }

  async load(): Promise<void> {
    const w = this.deps.workspace();
    const generation = this.generation;
    const turn = (this.listTurn += 1);
    if (w === null) return;
    try {
      const [chats, drafts] = await Promise.all([this.deps.api.list(w), this.deps.api.drafts(w)]);
      if (generation !== this.generation || turn !== this.listTurn) return;
      this.set({ chats: sortChats(chats), drafts: drafts.filter((one) => !this.taken.has(one.id)) });
    } catch (cause) {
      // A server without chats yet has an empty list.
      if (generation === this.generation && this.state.chats === null) this.set({ chats: [] });
      if (ApiError.isApiError(cause) && cause.status === 401) this.deps.signedOut();
    }
  }

  keepOut(c: string): void {
    this.unlisted.add(c);
  }

  /** The newest page and the queue of one chat. */
  async refresh(c: string): Promise<void> {
    const w = this.deps.workspace();
    const generation = this.generation;
    const turn = (this.turns.get(c) ?? 0) + 1;
    this.turns.set(c, turn);
    if (draftAgent(c) !== null) {
      if (!this.state.feeds.has(c)) this.set({ feeds: new Map(this.state.feeds).set(c, { messages: [], next: null }) });
      return;
    }
    if (w === null) return;
    try {
      const [chat, page, queue] = await Promise.all([this.deps.api.get(w, c), this.deps.api.messages(w, c, null), this.deps.api.queue(w, c)]);
      if (generation !== this.generation || turn !== this.turns.get(c)) return;
      const chats = this.state.chats ?? [];
      const out = this.unlisted.has(c);
      this.set({
        ...(out ? { aside: new Map(this.state.aside).set(c, chat) } : { chats: chats.some((one) => one.id === c) ? chats.map((one) => (one.id === c ? chat : one)) : [chat, ...chats] }),
        feeds: new Map(this.state.feeds).set(c, mergeNewest(this.state.feeds.get(c), page)),
        queues: new Map(this.state.queues).set(c, queue),
      });
    } catch (cause) {
      if (generation === this.generation && turn === this.turns.get(c)) this.failed(cause);
    }
  }

  async older(c: string): Promise<void> {
    const before = this.state.feeds.get(c)?.next;
    const generation = this.generation;
    if (before === undefined || before === null) return;
    await this.act(async (w) => {
      const page = await this.deps.api.messages(w, c, before);
      const held = this.state.feeds.get(c);
      if (generation === this.generation && held !== undefined && held.next === before) this.set({ feeds: new Map(this.state.feeds).set(c, addOlder(held, page)) });
    });
  }

  /** Refusals are thrown, so the input can keep what was written and say why. Sends of one chat go one at a time. */
  async send(c: string, input: { text: string; fileIds?: string[]; key: string; quoteId?: string; now?: boolean }): Promise<{ passed?: boolean; waiting: boolean } | null> {
    const next = (this.sends.get(c) ?? Promise.resolve()).catch(() => null).then(() => this.sendOne(c, input));
    this.sends.set(c, next);
    return next;
  }

  private async sendOne(c: string, input: { text: string; fileIds?: string[]; key: string; quoteId?: string; now?: boolean }): Promise<{ passed?: boolean; waiting: boolean } | null> {
    const w = this.deps.workspace();
    if (w === null) return null;
    const agentId = draftAgent(c);
    if (agentId !== null) return this.make(w, c, agentId, input);
    const answer = await this.deps.api.send(w, c, input);
    await this.refresh(c);
    return answer;
  }

  private async make(w: string, draft: string, agentId: string, input: { text: string; fileIds?: string[]; key: string; quoteId?: string }): Promise<{ waiting: boolean }> {
    const { text, fileIds, key, quoteId } = input;
    const projectId = this.state.picked.get(draft);
    const generation = this.generation;
    const chat = await this.deps.api.create(w, agentId, { text, key, ...(fileIds !== undefined && { fileIds }), ...(quoteId !== undefined && { quoteId }), ...(projectId !== undefined && { projectId }) });
    if (generation !== this.generation) return { waiting: false };
    this.set({ chats: sortChats([chat, ...(this.state.chats ?? []).filter((one) => one.id !== chat.id)]) });
    await this.refresh(chat.id);
    const picked = new Map(this.state.picked);
    picked.delete(draft);
    this.set({ picked });
    for (const listener of this.madeListeners) listener(draft, chat.id);
    return { waiting: false };
  }

  async change(c: string, work: (w: string, api: ChatApi) => Promise<unknown>): Promise<boolean> {
    const agentId = draftAgent(c);
    if (agentId !== null) {
      // Nothing is on the server yet, so only the project is kept, for the first message to take.
      const patch: ChatApi["patch"] = async (_w, _c, { projectId }) => {
        const picked = new Map(this.state.picked);
        if (projectId != null) picked.set(c, projectId);
        else picked.delete(c);
        this.set({ picked });
        return draftChat(agentId, undefined, projectId ?? null);
      };
      return this.act((w) => work(w, { ...this.deps.api, patch }));
    }
    const done = await this.act((w) => work(w, this.deps.api));
    await Promise.all([this.refresh(c), this.load()]);
    return done;
  }

  async remove(c: string): Promise<boolean> {
    const done = await this.act((w) => this.deps.api.remove(w, c));
    if (done) this.gone(c);
    return done;
  }

  async dropDraft(id: string): Promise<void> {
    if (this.taken.has(id)) return;
    this.taken.add(id);
    this.set({ drafts: this.state.drafts.filter((one) => one.id !== id) });
    await this.act(async (w) => {
      try {
        await this.deps.api.dropDraft(w, id);
      } catch (cause) {
        if (ApiError.isApiError(cause) && cause.status === 404) return;
        this.taken.delete(id);
        throw cause;
      }
    });
  }

  async read(c: string): Promise<void> {
    this.set({ chats: this.state.chats?.map((one) => (one.id === c ? { ...one, unread: 0 } : one)) ?? null });
    await this.act((w) => this.deps.api.read(w, c));
  }

  private gone(c: string): void {
    this.turns.set(c, (this.turns.get(c) ?? 0) + 1);
    const feeds = new Map(this.state.feeds);
    const queues = new Map(this.state.queues);
    feeds.delete(c);
    queues.delete(c);
    this.set({ chats: this.state.chats?.filter((one) => one.id !== c) ?? null, feeds, queues, drafts: this.state.drafts.filter((one) => one.chatId !== c) });
  }

  heard(event: FeedEvent): void {
    if (event.kind === "chat.deleted") return this.gone(event.data.chatId);
    if (event.kind === "chat.changed") {
      void this.load();
      // Also one still being read for the first time, whose answer may predate this.
      if (this.turns.has(event.data.chatId)) void this.refresh(event.data.chatId);
      return;
    }
    if (event.kind !== "run.changed") return;
    for (const [c, queue] of this.state.queues) if (queue.head?.run.id === event.data.id) void this.refresh(c);
  }
}

export function useChats(box: ChatBox): ChatState {
  return useSyncExternalStore(box.subscribe, box.get);
}
