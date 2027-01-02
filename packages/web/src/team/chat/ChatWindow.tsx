import { ActionMenu, Button, Dot, Empty, FloatWindow, Grow, Icon, IconButton, Inline, currentLayers, keysFree, type MenuItem } from "@reemoat/ui";
import { ChevronDown, History, Maximize2, MessageSquare, MessageSquarePlus, Minimize2, Minus, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "../context";
import { AgentAvatar } from "../parts";
import { usePrefs } from "../prefs";
import { rightsOf } from "../roles";
import { go, href, parseRoute, type Route } from "../route";
import { matches } from "../shortcuts";
import { useChats } from "./box";
import { Conversation, type Target } from "./Conversation";
import { FirstAgent } from "./FirstAgent";
import { getDock, setDock, useDock } from "./dock";
import { titleOf, type Chat } from "./model";
import { askForAgent } from "./NeedAgent";
import { useChatAtOnce, WaitingChat } from "./WaitingAgent";
import { useWaiting, WAITING, waitingOwner, waitingTitle } from "./waiting";
import { NewChat } from "./NewChat";
import { StopAsk } from "./stop";
import { WindowList } from "./WindowList";
import { draftAgent, draftChat, draftId, preferredAgent, usable } from "./fresh";

export const NEW_CHAT_HERE = "reemoat:new-chat";

const TYPED = "textarea, [contenteditable=true]";

export function useDockable(route: Route, phone: boolean): boolean {
  const { state } = useApp();
  const { chatWindow } = usePrefs();
  const making = route.section === "team" && route.page === "agents" && route.id === "new";
  return !phone && route.section !== "chat" && !making && chatWindow && state.workspace !== null && state.workspace !== undefined && rightsOf(state.workspace.role).chat;
}

const RECENT = 5;

function useChatItems(): (count: number, open: (chatId: string) => void) => MenuItem[] {
  const { store, state } = useApp();
  const { chats, feeds } = useChats(store.chat);
  return (count, open) => {
    const recent = (chats ?? []).filter((one) => one.status === "active").sort((a, b) => b.lastAt - a.lastAt).slice(0, count);
    return [
      ...recent.map((one): MenuItem => ({ kind: "act", label: titleOf(one, feeds.get(one.id)), mark: <AgentAvatar agent={state.agents.find((agent) => agent.id === one.agentId)} size={16} />, onPick: () => open(one.id) })),
      ...(recent.length === 0 ? [] : [{ kind: "line" as const }]),
      { kind: "act", label: "All chats", onPick: () => go(href.section("chat")) },
    ];
  };
}

export function DockButtons(): ReactNode {
  const { store, state } = useApp();
  const { chats } = useChats(store.chat);
  const w = state.workspace?.id ?? "";
  const dock = useDock(w);
  const items = useChatItems();
  const atOnce = useChatAtOnce();
  const clock = useRef<HTMLButtonElement | null>(null);
  const [recent, setRecent] = useState<MenuItem[] | null>(null);
  const unread = (chats ?? []).some((one) => one.status === "active" && one.unread > 0);
  return (
    <Inline gap="2xs" controls="sm">
      <Button size="sm" kind="quiet" shortcut="askAgent" icon={MessageSquare} expanded={dock.open} onClick={() => (!dock.open && rightsOf(state.workspace?.role).write && !state.agents.some(usable) ? atOnce("dock") : setDock(w, { open: !dock.open }))}>
        Ask an agent
      </Button>
      {unread && !dock.open && (
        <span title="Unread answer">
          <span className="sr-only">Unread answer</span>
          <Dot />
        </span>
      )}
      <IconButton ref={clock} size="sm" icon={History} label="Recent chats" haspopup="menu" expanded={recent !== null} onClick={() => setRecent(recent === null ? items(RECENT, (chat) => setDock(w, { open: true, chat })) : null)} />
      {recent !== null && <ActionMenu anchor={clock} label="Recent chats" items={recent} onClose={() => setRecent(null)} />}
    </Inline>
  );
}

export function ChatKeys({ dockable }: { dockable: boolean }): null {
  const { store, state } = useApp();
  const prefs = usePrefs();
  const atOnce = useChatAtOnce();
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const toggle = matches("askAgent", event);
      if ((!toggle && !matches("newChat", event)) || event.defaultPrevented || !keysFree(currentLayers())) return;
      const w = state.workspace?.id;
      if (w === undefined || !rightsOf(state.workspace?.role).chat) return;
      if (rightsOf(state.workspace?.role).write && !state.agents.some(usable) && !(toggle && dockable && getDock(w).open)) {
        event.preventDefault();
        return parseRoute(window.location.hash).section === "chat" ? askForAgent() : atOnce(dockable ? "dock" : "page");
      }
      if (dockable) {
        event.preventDefault();
        if (toggle) return setDock(w, { open: !getDock(w).open });
        const agent = preferredAgent(state.agents, store.chat.get().chats ?? [], prefs.chatAgent[w], state.me?.id);
        setDock(w, { open: true, ...(agent !== undefined && { chat: draftId(agent.id) }) });
      } else if (!toggle) {
        event.preventDefault();
        window.dispatchEvent(new Event(NEW_CHAT_HERE));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return null;
}

export function ChatDock(): ReactNode {
  const { store, state } = useApp();
  const prefs = usePrefs();
  const w = state.workspace?.id ?? "";
  const dock = useDock(w);
  const { chats, feeds, picked } = useChats(store.chat);
  const box = useRef<HTMLDivElement | null>(null);
  const plus = useRef<HTMLButtonElement | null>(null);
  const name = useRef<HTMLButtonElement | null>(null);
  const [adding, setAdding] = useState(false);
  const [list, setList] = useState(false);
  const [stopping, setStopping] = useState<string | null>(null);
  const [target, setTarget] = useState<(Target & { chat: string }) | null>(null);

  const atOnce = useChatAtOnce();
  const owner = waitingOwner(state.me?.id ?? "", w);
  const stored = useWaiting(owner);
  const waiting = dock.chat === WAITING ? stored : null;
  const drafted = dock.chat === null ? null : draftAgent(dock.chat);
  const found = chats?.find((one) => one.id === dock.chat);
  const kept = drafted !== null && state.agents.some((one) => one.id === drafted && usable(one));
  const fallback = waiting === null && found === undefined && !kept && chats !== null ? preferredAgent(state.agents, chats, prefs.chatAgent[w], state.me?.id) : undefined;
  const chat: Chat | undefined = found ?? (kept ? draftChat(drafted!, state.me?.id, picked.get(dock.chat!)) : fallback !== undefined ? draftChat(fallback.id, state.me?.id) : undefined);
  const agent = state.agents.find((one) => one.id === chat?.agentId);

  useEffect(() => store.chat.onMade((draft, made) => getDock(w).chat === draft && setDock(w, { chat: made })), [store, w]);
  useEffect(() => {
    if (dock.chat === WAITING && stored?.done !== undefined) setDock(w, { chat: stored.done });
  }, [w, dock.chat, stored?.done]);
  useEffect(() => {
    if (dock.open && chat !== undefined && chat.id !== dock.chat) setDock(w, { chat: chat.id });
  }, [w, dock.open, dock.chat, chat?.id]);
  useEffect(() => {
    if (dock.open && chat !== undefined && chat.unread > 0) void store.chat.read(chat.id);
  }, [store, dock.open, chat?.id, chat?.unread]);
  const was = useRef({ open: dock.open, chat: dock.chat });
  useEffect(() => {
    const before = was.current;
    was.current = { open: dock.open, chat: dock.chat };
    if (dock.open && (!before.open || before.chat !== dock.chat)) box.current?.querySelector<HTMLElement>(TYPED)?.focus();
  }, [dock.open, dock.chat]);

  if (!dock.open) return null;
  const halting = chats?.find((one) => one.id === stopping);
  const start = (agentId: string): void => setDock(w, { chat: draftId(agentId) });
  const title = waiting !== null ? waitingTitle(waiting) : chat === undefined ? "Chat" : draftAgent(chat.id) !== null ? "New chat" : titleOf(chat, feeds.get(chat.id));
  return (
    <>
      {halting !== undefined && <StopAsk chat={halting} title={titleOf(halting, feeds.get(halting.id))} onClose={() => setStopping(null)} />}
      <FloatWindow
        ref={box}
        label="Chat window"
        width={dock.width}
        height={dock.height}
        wide={dock.wide}
        onResize={(width, height) => setDock(w, { width, height })}
        onEscape={(inside) => {
          const box = inside.querySelector(TYPED);
          if (((box instanceof HTMLTextAreaElement ? box.value : box?.textContent) ?? "") === "" && keysFree(currentLayers())) setDock(w, { open: false });
        }}
        head={
          <>
            <IconButton ref={plus} icon={MessageSquarePlus} label="New chat" shortcut="newChat" expanded={adding} haspopup="dialog" onClick={() => (rightsOf(state.workspace?.role).write && !state.agents.some(usable) ? atOnce("dock") : setAdding(!adding))} />
            <Button ref={name} size="sm" kind="quiet" haspopup="menu" expanded={list} title={title} onClick={() => setList(!list)}>
              <Inline gap="2xs">
                <span className="min-w-0 truncate">{title}</span>
                <Icon as={ChevronDown} size={14} />
              </Inline>
            </Button>
            <Grow />
            <IconButton icon={dock.wide ? Minimize2 : Maximize2} label={dock.wide ? "Smaller" : "Expand"} onClick={() => setDock(w, { wide: !dock.wide })} />
            <IconButton icon={Minus} label="Minimize" onClick={() => setDock(w, { open: false })} />
            <IconButton icon={X} label="Close" onClick={() => setDock(w, { open: false, chat: null })} />
            {adding && <NewChat anchor={plus} onPick={start} onClose={() => setAdding(false)} />}
            {list && <WindowList anchor={name} open={dock.chat} onPick={(id) => setDock(w, { chat: id })} onStop={(of) => setStopping(of.id)} onClose={() => setList(false)} />}
          </>
        }
      >
        {waiting !== null ? (
          <WaitingChat owner={owner} held={waiting} />
        ) : chat === undefined ? (
          chats === null ? null : rightsOf(state.workspace?.role).write && !state.agents.some((one) => one.archived !== true) ? (
            <FirstAgent onPress={() => atOnce("dock")} />
          ) : (
            <Empty page inset act={rightsOf(state.workspace?.role).write ? { icon: MessageSquarePlus, label: "Start a chat", onPress: () => atOnce("dock") } : undefined}>There is no agent to talk to yet</Empty>
          )
        ) : (
          <Conversation key={chat.id} chat={chat} agent={agent} target={target?.chat === chat.id ? target : null} onJump={(id) => setTarget((held) => ({ chat: chat.id, id, n: (held?.n ?? 0) + 1 }))} />
        )}
      </FloatWindow>
    </>
  );
}
