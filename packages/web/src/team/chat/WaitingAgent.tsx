import { Button, Notice } from "@reemoat/ui";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import type { AgentAvailability } from "../../wire";
import { makeStarter, starterRuntime } from "../agents/new/create";
import { useApp } from "../context";
import { machineDaemon } from "../machine/daemon";
import { MachineDialog } from "../people/Machines";
import { go, href, parseRoute, redirect, type Route } from "../route";
import type { TeamStore } from "../store";
import type { Machine } from "../types";
import { Conversation } from "./Conversation";
import { getDock, setDock, useDock } from "./dock";
import { focusMessage } from "./forChat";
import { draftChat, draftId } from "./fresh";
import { chatErrorText } from "./words";
import { assistantName, carryInput, changeWaiting, dropWaiting, freshWaiting, goesAway, heldWaiting, keepWaiting, makesNow, needNotice, needOf, setWaitingProblem, useWaiting, useWaitingProblem, WAITING, WAITING_MARK, waitingAgent, waitingChatId, waitingMessages, waitingOwner, type Need, type Waiting } from "./waiting";

const LOOK_MS = 2000;
const KNOWN_WAIT_MS = 600;

const locked = async (name: string, work: () => Promise<void>): Promise<void> => {
  if (typeof navigator === "undefined" || navigator.locks === undefined) return work();
  await navigator.locks.request(name, work);
};

const onPage = (): boolean => /\/chat(\/waiting)?$/.test(window.location.hash);
const inDock = (w: string): boolean => parseRoute(window.location.hash).section !== "chat" && getDock(w).open && getDock(w).chat === WAITING;

export function startWaiting(store: TeamStore, w: string, user: string, atFirstWord: boolean): void {
  const owner = waitingOwner(user, w);
  const held = heldWaiting(owner);
  if (held !== null && held.done === undefined) return;
  const had = store.get().agents.map((one) => one.id);
  keepWaiting(owner, { ...freshWaiting(had, Date.now()), atFirstWord });
  void store.client.builder.suggestEmoji(w).then((emoji) => changeWaiting(owner, (one) => ({ ...one, emoji })), () => {});
}

export function useChatAtOnce(): (where: "dock" | "page") => void {
  const { store, state } = useApp();
  return (where) => {
    const w = state.workspace?.id;
    const user = state.me?.id;
    if (w === undefined || user === undefined) return;
    startWaiting(store, w, user, needOf(state.machines).kind === "ready");
    if (where === "dock") setDock(w, { open: true, chat: WAITING });
    else go(href.chat(WAITING));
    window.setTimeout(() => document.querySelector<HTMLElement>(`${where === "dock" ? "" : "main "}[aria-label="Message"]`)?.focus(), 0);
  };
}

async function runtimeOf(store: TeamStore, machine: Machine): Promise<string> {
  const known = !machine.mine ? null : await Promise.race([
    machineDaemon(machine.id, store.client.sessions).client.agents().then((got): AgentAvailability[] => got.agents, () => null),
    new Promise<null>((done) => window.setTimeout(() => done(null), KNOWN_WAIT_MS)),
  ]);
  return starterRuntime(machine.harnesses, known)?.id ?? "";
}

async function make(store: TeamStore, w: string, owner: string, machine: Machine): Promise<void> {
  const here = (): boolean => store.get().workspace?.id === w;
  let loaded = false;
  for (;;) {
    const held = heldWaiting(owner);
    if (held === null || held.done !== undefined || !here()) return;
    if (held.agentId === undefined) {
      const harness = await runtimeOf(store, machine);
      const made = await makeStarter(store, w, machine.id, harness, () => heldWaiting(owner) !== null && here(), held.emoji);
      if (made === null) return;
      if (!("agent" in made)) return setWaitingProblem(owner, "refused" in made ? made.refused : made.nameTaken);
      changeWaiting(owner, (one) => ({ ...one, agentId: made.agent.id }));
      continue;
    }
    const next = held.messages[held.sent];
    if (next !== undefined) {
      const words = { text: next.text, key: next.key };
      const chatId = held.chatId ?? (await store.client.chat.create(w, held.agentId, words)).id;
      if (held.chatId !== undefined) await store.client.chat.send(w, chatId, words);
      changeWaiting(owner, (one) => ({ ...one, chatId, sent: one.sent + 1 }));
      loaded = false;
      continue;
    }
    const target = held.chatId ?? draftId(held.agentId);
    if (!loaded) {
      if (!store.get().agents.some((one) => one.id === held.agentId)) await store.refreshAgents();
      await store.chat.refresh(target);
      if (held.chatId !== undefined) await store.chat.load();
      loaded = true;
      continue;
    }
    const docked = inDock(w);
    const open = !docked && parseRoute(window.location.hash).section === "chat" && onPage();
    if (open || docked) carryInput(owner, target);
    changeWaiting(owner, (one) => ({ ...one, done: target }));
    if (docked) return setDock(w, { chat: target });
    if (!open) return;
    const typing = document.activeElement?.getAttribute("aria-label") === "Message";
    if (typing) window.addEventListener("hashchange", () => window.setTimeout(() => focusMessage(), 0), { once: true });
    redirect(held.chatId === undefined ? href.newChat(held.agentId) : href.chat(held.chatId));
    return;
  }
}

export function WaitingMaker({ route, w, user }: { route: Route; w: string; user: string }): null {
  const { store, state } = useApp();
  const owner = waitingOwner(user, w);
  const held = useWaiting(owner);
  const problem = useWaitingProblem(owner);
  const running = useRef(false);
  const dock = useDock(w);
  const open = route.section === "chat" ? route.id === WAITING || route.id === null : dock.open && dock.chat === WAITING;
  const need = needOf(state.machines);
  const live = held !== null && held.done === undefined;
  const away = held !== null && goesAway(held, state.agents, user);
  const due = held !== null && problem === null && makesNow(held, need, open);

  const spent = held?.done !== undefined && !open && held.messages.length > 0;
  useEffect(() => {
    if (spent) changeWaiting(owner, (one) => ({ ...one, messages: [], sent: 0 }));
  }, [owner, spent]);

  useEffect(() => {
    if (!open || !live || need.kind === "ready") return;
    const timer = window.setInterval(() => void store.refreshMachines(), LOOK_MS);
    return () => window.clearInterval(timer);
  }, [store, open, live, need.kind]);

  useEffect(() => {
    if (!away) return;
    void locked(`reemoat.waiting.${owner}`, async () => {
      const now = heldWaiting(owner);
      if (now !== null && goesAway(now, store.get().agents, user)) {
        dropWaiting(owner);
        if (onPage()) go(href.section("chat"));
        if (getDock(w).chat === WAITING) setDock(w, { chat: null });
      }
    });
  }, [store, owner, user, away]);

  useEffect(() => {
    if (!due || away || running.current || need.kind !== "ready") return;
    running.current = true;
    void locked(`reemoat.waiting.${owner}`, () => make(store, w, owner, need.machine))
      .catch((cause) => {
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        else setWaitingProblem(owner, chatErrorText(cause));
      })
      .finally(() => {
        running.current = false;
      });
  }, [store, w, owner, due, away, held?.messages.length]);

  return null;
}

export function WaitingChat({ owner, held }: { owner: string; held: Waiting }): ReactNode {
  const { store, state } = useApp();
  const problem = useWaitingProblem(owner);
  const id = waitingChatId(owner);
  const name = assistantName(state.agents);
  const need = needOf(state.machines);
  useLayoutEffect(() => {
    store.chat.show(id, waitingMessages(held, id));
  }, [store, id, held]);
  return (
    <Conversation
      key={id}
      chat={{ ...draftChat(WAITING, state.me?.id), id }}
      agent={waitingAgent(held, name)}
      target={null}
      onJump={() => {}}
      held={{ mark: need.kind === "ready" && problem === null ? "Queued" : WAITING_MARK, notice: <WaitingNotice owner={owner} agent={name} need={need} count={held.messages.length} /> }}
    />
  );
}

function WaitingNotice({ owner, agent, need, count }: { owner: string; agent: string; need: Need; count: number }): ReactNode {
  const problem = useWaitingProblem(owner);
  const [adding, setAdding] = useState(false);
  const before = useRef(count);
  useEffect(() => {
    if (before.current === 0 && count === 1 && need.kind === "none") setAdding(true);
    before.current = count;
  }, [count]);
  useEffect(() => {
    if (need.kind === "ready") setAdding(false);
  }, [need.kind]);
  const told = needNotice(need, agent);
  const act = need.kind === "bare" ? () => go(href.machine(need.id)) : () => setAdding(true);
  return (
    <>
      {problem !== null ? (
        <Notice tone="warn" action={<Button size="sm" flush="start" onClick={() => setWaitingProblem(owner, null)}>Try again</Button>}>{problem}</Notice>
      ) : told !== null ? (
        <Notice action={told.act === null ? undefined : <Button size="sm" flush="start" onClick={act}>{told.act}</Button>}>{told.text}</Notice>
      ) : null}
      {adding && <MachineDialog onClose={() => setAdding(false)} onAgent={() => setAdding(false)} />}
    </>
  );
}
