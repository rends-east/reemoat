import { ActionMenu, Confirm, copyText, Dialog, DialogBody, DialogHead, IconButton as KitIconButton, Panel, PanelBody, PanelDetail, PanelRename, PanelRow, PanelScroll, PanelSection, PanelNote, Text, toast, UnreadCount, type MenuItem } from "@reemoat/ui";
import { AlarmClock, Archive, ArchiveRestore, ChevronLeft, Link2, MessageSquarePlus, PanelLeftClose, PanelLeftOpen, Pencil, Pin, PinOff, RefreshCw, SlidersHorizontal, Square, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon, IconButton, Spinner } from "../../ui/bits";
import { RowActions } from "../../ui/kit/RowActions";
import { AgentName } from "../agents/AgentLink";
import { useApp } from "../context";
import { useStored } from "../hooks";
import { MORE_AT } from "../inbox/tone";
import { ChannelMark } from "../messengers/marks";
import { MoreMenu } from "../MoreMenu";
import { AgentAvatar, ago } from "../parts";
import { go, href, parseRoute, redirect, useRoute } from "../route";
import { OpenChatSession } from "../session/OpenSession";
import { PageHeader, useShell } from "../shell/PageHeader";
import { useChats } from "./box";
import { ChatName } from "./ChatName";
import { NoChat } from "./NoChat";
import { StopAsk } from "./stop";
import { ChatWakeups } from "./ChatWakeups";
import { Conversation, type Target } from "./Conversation";
import { titleOf, type Chat, type ChatWakeup, type Feed } from "./model";
import { NewChat } from "./NewChat";
import { draftAgent, draftChat, draftId, preferredAgent, rowState } from "./fresh";
import { NEW_CHAT_HERE } from "./ChatWindow";
import { usePrefs } from "../prefs";

/** The chat an address names: `chat/new/<agent>` is one nothing is sent in yet. */
const addressed = (id: string | null, sub: string | undefined): string | null => (id === "new" && sub !== undefined ? draftId(sub) : id);

type Renaming = { id: string; at: "row" | "head" };

export function ChatPage({ id }: { id: string | null }): ReactNode {
  const { store, state } = useApp();
  const phone = useShell().phone;
  const [folded, setFolded] = useStored("reemoat.team.chatsFolded", "0");
  const [renaming, setRenaming] = useState<Renaming | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [stopping, setStopping] = useState<string | null>(null);
  const [waking, setWaking] = useState(false);
  const [rules, setRules] = useState<{ chat: string; rules: ChatWakeup[] } | null>(null);
  const [target, setTarget] = useState<(Target & { chat: string }) | null>(null);
  const route = useRoute();
  const { chats, feeds, picked } = useChats(store.chat);
  const wanted = addressed(id, route.sub);
  const drafted = wanted === null ? null : draftAgent(wanted);
  const chat =
    drafted !== null
      ? state.agents.some((one) => one.id === drafted)
        ? draftChat(drafted, state.me?.id, picked.get(wanted!))
        : undefined
      : (chats?.find((one) => one.id === wanted) ?? (phone || wanted !== null ? undefined : chats?.find((one) => one.status === "active")));
  const w = state.workspace?.id ?? "";

  useEffect(() => {
    if (chat !== undefined && chat.unread > 0) void store.chat.read(chat.id);
  }, [store, chat?.id, chat?.unread]);
  useEffect(
    () =>
      store.chat.onMade((draft, made) => {
        const at = parseRoute(window.location.hash);
        if (at.section === "chat" && addressed(at.id, at.sub) === draft) redirect(href.chat(made));
      }),
    [store],
  );

  const jump = (messageId: string, of: string): void => setTarget((held) => ({ chat: of, id: messageId, n: (held?.n ?? 0) + 1 }));
  useEffect(() => {
    if (route.sub !== undefined && route.id !== null && route.id !== "new") jump(route.sub, route.id);
    else setTarget(null);
  }, [route.id, route.sub]);

  // Read again with every word of the chat: the menu offers them only where there are any.
  const read = chat === undefined ? undefined : feeds.get(chat.id);
  useEffect(() => {
    if (chat === undefined || drafted !== null) return;
    let live = true;
    void store.client.chat.wakeups(w, chat.id).then((found) => live && setRules({ chat: chat.id, rules: found }), () => {});
    return () => {
      live = false;
    };
  }, [store, w, chat?.id, read]);
  const held = rules !== null && rules.chat === chat?.id ? rules.rules : [];

  const patch = (of: Chat, patched: { title?: string; status?: Chat["status"]; pinned?: boolean }): void => void store.chat.change(of.id, (w, api) => api.patch(w, of.id, patched));
  const rename = (of: Chat, next: string | null): void => {
    setRenaming(null);
    const title = next?.trim() ?? "";
    if (title !== "" && title !== titleOf(of, feeds.get(of.id))) patch(of, { title });
  };
  const copyLink = (of: Chat): void => void copyText(new URL(href.chat(of.id), window.location.href).href).then((done) => toast(done ? "ok" : "error", done ? "Link copied" : "Copying failed"));
  const entries = (of: Chat, at: Renaming["at"]): MenuItem[] => {
    const settings = state.agents.find((one) => one.id === of.agentId);
    const run = of.run;
    const archived = of.status === "archived";
    const head = at === "head";
    const pinned = of.pinnedAt != null;
    return [
      ...(archived ? [] : [{ kind: "act" as const, label: pinned ? "Unpin" : "Pin", icon: pinned ? PinOff : Pin, onPick: () => patch(of, { pinned: !pinned }) }]),
      ...(run === null || archived ? [] : [{ kind: "act" as const, label: "Stop", icon: Square, onPick: () => setStopping(of.id) }]),
      ...(archived ? [] : [{ kind: "line" as const }]),
      // After the menu has given the focus back, which would end the typing at once.
      { kind: "act", label: "Rename", icon: Pencil, onPick: () => window.setTimeout(() => setRenaming({ id: of.id, at }), 0) },
      { kind: "act", label: "Copy link", icon: Link2, onPick: () => copyLink(of) },
      ...(!head || settings === undefined ? [] : [{ kind: "act" as const, label: "Agent settings", icon: SlidersHorizontal, onPick: () => go(href.agent(settings.id)) }]),
      ...(!head || held.length === 0 ? [] : [{ kind: "act" as const, label: "Wake-ups", icon: AlarmClock, onPick: () => setWaking(true) }]),
      ...(!head || of.lead == null || archived
        ? []
        : [{ kind: "act" as const, label: "Start afresh", icon: RefreshCw, onPick: () => void store.chat.change(of.id, async (workspace, api) => {
            const done = await api.compact(workspace, of.lead!);
            toast("ok", done.compacted ? "The agent starts afresh with the next message." : "There is nothing to leave behind yet.");
          }) }]),
      ...(archived
        ? [
            { kind: "act" as const, label: "Restore", icon: ArchiveRestore, onPick: () => patch(of, { status: "active" }) },
            { kind: "act" as const, label: "Delete", icon: Trash2, danger: true, onPick: () => setDeleting(of.id) },
          ]
        : [{ kind: "act" as const, label: "Archive", icon: Archive, onPick: () => patch(of, { status: "archived" }) }]),
    ];
  };

  const start = (agentId: string): void => go(href.newChat(agentId));
  const agent = state.agents.find((one) => one.id === chat?.agentId);
  const title = chat === undefined ? "" : drafted !== null ? "New chat" : titleOf(chat, feeds.get(chat.id));
  const lastRun = chat === undefined ? undefined : (chat.run?.id ?? [...(feeds.get(chat.id)?.messages ?? [])].reverse().find((one) => one.runId !== null)?.runId);
  const halting = chats?.find((one) => one.id === stopping);
  const gone = chats?.find((one) => one.id === deleting);
  const list = (
    <ChatList
      chats={chats}
      feeds={feeds}
      open={chat?.id ?? null}
      renaming={renaming?.at === "row" ? renaming.id : null}
      menuOf={(of) => entries(of, "row")}
      onRename={rename}
      onPin={(of) => patch(of, { pinned: of.pinnedAt == null })}
      onStop={(of) => setStopping(of.id)}
      onRestore={(of) => patch(of, { status: "active" })}
      onDelete={(of) => setDeleting(of.id)}
      onNew={start}
      onFold={phone ? undefined : () => setFolded("1")}
    />
  );

  return (
    <>
      {phone && chat === undefined && wanted === null ? (
        list
      ) : (
        <div className="flex min-h-0 flex-1">
          {!phone && folded !== "1" && <div className="flex w-72 shrink-0 flex-col border-r border-edge">{list}</div>}
          <div className="flex min-w-0 flex-1 flex-col">
            <PageHeader
              back={phone ? <IconButton icon={ChevronLeft} label="All chats" size="bar" onClick={() => go(href.section("chat"))} /> : undefined}
              title={
                <>
                  {!phone && folded === "1" && <KitIconButton icon={PanelLeftOpen} label="Show chats" size="sm" onClick={() => setFolded("0")} />}
                  {chat !== undefined && (
                    <>
                      <AgentAvatar agent={agent} size={24} />
                      <AgentName agent={agent} className="shrink-0 truncate" />
                      {drafted !== null ? (
                        <Text tone="muted" truncate>{title}</Text>
                      ) : (
                        <ChatName key={chat.id} title={title} items={() => entries(chat, "head")} renaming={renaming?.at === "head" && renaming.id === chat.id} onRename={() => setRenaming({ id: chat.id, at: "head" })} onDone={(next) => rename(chat, next)} />
                      )}
                      {chat.channel != null && <ChannelMark channel={chat.channel} short={phone} />}
                    </>
                  )}
                </>
              }
            >
              {lastRun != null && <OpenChatSession key={lastRun} runId={lastRun} />}
              {chat !== undefined && drafted === null && <MoreMenu label="Chat actions" items={() => entries(chat, "head")} />}
            </PageHeader>
            {chats === null && drafted === null ? (
              <Spinner />
            ) : chat === undefined ? (
              <NoChat chats={chats ?? []} missing={wanted !== null} onNew={start} />
            ) : (
              <Conversation key={chat.id} chat={chat} agent={agent} target={target?.chat === chat.id ? target : null} onJump={(messageId) => jump(messageId, chat.id)} />
            )}
          </div>
        </div>
      )}
      {waking && chat !== undefined && (
        <Dialog title="Wake-ups" onClose={() => setWaking(false)}>
          <DialogHead />
          <DialogBody>
            <ChatWakeups chat={chat} rules={held} titled={false} />
          </DialogBody>
        </Dialog>
      )}
      {halting !== undefined && <StopAsk chat={halting} title={titleOf(halting, feeds.get(halting.id))} onClose={() => setStopping(null)} />}
      {gone !== undefined && (
        <Confirm
          title="Delete chat"
          confirm="Delete"
          danger
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            setDeleting(null);
            void store.chat.remove(gone.id).then((done) => done && gone.id === chat?.id && go(href.section("chat")));
          }}
        >
          <Text>Delete “{titleOf(gone, feeds.get(gone.id))}” with its messages and files? This cannot be undone.</Text>
        </Confirm>
      )}
    </>
  );
}

interface ListProps {
  chats: Chat[] | null;
  feeds: ReadonlyMap<string, Feed>;
  open: string | null;
  renaming: string | null;
  menuOf: (of: Chat) => MenuItem[];
  onRename: (of: Chat, next: string | null) => void;
  onPin: (of: Chat) => void;
  onStop: (of: Chat) => void;
  onRestore: (of: Chat) => void;
  onDelete: (of: Chat) => void;
  onNew: (agentId: string) => void;
  onFold?: () => void;
}

function ChatList({ chats, feeds, open, renaming, menuOf, onRename, onPin, onStop, onRestore, onDelete, onNew, onFold }: ListProps): ReactNode {
  const { state } = useApp();
  const shell = useShell();
  const prefs = usePrefs();
  const [archived, setArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const [pointed, setPointed] = useState<{ id: string; x: number; y: number } | null>(null);
  const plus = useRef<HTMLButtonElement | null>(null);
  const shown = (chats ?? []).filter((chat) => (chat.status === "archived") === archived);
  const kept = (chats ?? []).filter((chat) => chat.status === "archived").length;
  const under = chats?.find((one) => one.id === pointed?.id);
  // ⌘⇧J here opens no window: it starts with the chosen agent.
  useEffect(() => {
    const ask = (): void => {
      const agent = preferredAgent(state.agents, chats ?? [], prefs.chatAgent[state.workspace?.id ?? ""], state.me?.id);
      if (agent !== undefined) onNew(agent.id);
    };
    window.addEventListener(NEW_CHAT_HERE, ask);
    return () => window.removeEventListener(NEW_CHAT_HERE, ask);
  });
  const head = (
    <>
      <KitIconButton ref={plus} icon={MessageSquarePlus} label="New chat" expanded={adding} haspopup="dialog" onClick={() => setAdding(!adding)} />
      {onFold !== undefined && <KitIconButton icon={PanelLeftClose} label="Hide chats" onClick={onFold} />}
    </>
  );
  const row = (chat: Chat): ReactNode => {
    const agent = state.agents.find((one) => one.id === chat.agentId);
    const title = titleOf(chat, feeds.get(chat.id));
    const machine = agent?.online === false ? (state.machines.find((one) => one.id === agent.machineId)?.name ?? "") : null;
    const said = rowState(chat, machine);
    const pinned = chat.pinnedAt != null;
    return (
      <PanelRow
        key={chat.id}
        to={href.chat(chat.id)}
        active={chat.id === open}
        face={<AgentAvatar agent={agent} size={32} />}
        label={<>{title}{chat.lead != null && <> <Text role="small" tone="faint" weight={400}>lead</Text></>}</>}
        title={title}
        strong={chat.unread > 0}
        detail={<PanelDetail>{`${agent?.name ?? "Unknown agent"} · ${said}`}</PanelDetail>}
        note={
          <>
            {pinned && <span title="Pinned"><span className="sr-only">Pinned</span><Icon as={Pin} size={14} /></span>}
            {chat.channel != null && <ChannelMark channel={chat.channel} short />}
            <span>{ago(chat.lastAt)}</span>
          </>
        }
        mark={chat.unread > 0 ? <UnreadCount>{chat.unread}</UnreadCount> : undefined}
        act={
          archived
            ? { icon: ArchiveRestore, label: "Restore", onPress: () => onRestore(chat), touch: false }
            : { icon: pinned ? PinOff : Pin, label: pinned ? "Unpin" : "Pin", onPress: () => onPin(chat), touch: false }
        }
        also={archived ? { icon: Trash2, label: "Delete", onPress: () => onDelete(chat) } : chat.run !== null ? { icon: Square, label: "Stop", onPress: () => onStop(chat) } : undefined}
        actions={<RowActions label={`Actions for ${title}`} items={() => menuOf(chat)} className={MORE_AT} />}
        edit={renaming === chat.id ? <PanelRename value={title} label="Chat title" max={200} onDone={(next) => onRename(chat, next)} onCancel={() => onRename(chat, null)} /> : undefined}
        drag={{
          onContextMenu: (event) => {
            event.preventDefault();
            setPointed({ id: chat.id, x: event.clientX, y: event.clientY });
          },
        }}
      />
    );
  };
  const body = (
    <>
      {archived && (
        <PanelSection label="Back">
          <PanelRow icon={ChevronLeft} label="Archived" note={kept} onPress={() => setArchived(false)} labelAria="Back to chats" />
        </PanelSection>
      )}
      <PanelSection label={archived ? "Archived chats" : "Chats"}>{shown.map(row)}</PanelSection>
      {chats !== null && shown.length === 0 && <PanelNote>{archived ? "No archived chats." : "No chats yet."}</PanelNote>}
      {!archived && kept > 0 && (
        <PanelSection label="Archive">
          <PanelRow icon={Archive} label="Archived" note={kept} onPress={() => setArchived(true)} />
        </PanelSection>
      )}
      {pointed !== null && under !== undefined && <ActionMenu at={pointed} label="Chat actions" items={menuOf(under)} onClose={() => setPointed(null)} />}
      {adding && <NewChat anchor={plus} onPick={onNew} onClose={() => setAdding(false)} />}
    </>
  );
  if (!shell.phone) return <Panel title="Chat" action={head}>{body}</Panel>;
  return (
    <>
      <PageHeader title="Chat">{head}</PageHeader>
      <PanelScroll>
        <PanelBody>{body}</PanelBody>
      </PanelScroll>
    </>
  );
}
