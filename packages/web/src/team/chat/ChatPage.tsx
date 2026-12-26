import { Archive, ChevronLeft, PanelLeftClose, PanelLeftOpen, PanelRight, Pin, PinOff, Plus, SquarePen, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button, DangerButton, Empty, FIELD, Icon, IconButton, menuRow, Spinner } from "../../ui/bits";
import { MoreMenu } from "../MoreMenu";
import { LAYER } from "../../ui/overlay";
import { toast } from "../../ui/Toast";
import { AgentName } from "../agents/AgentLink";
import { mayStart } from "../agents/model";
import { useApp } from "../context";
import { useStored } from "../hooks";
import { RowActions } from "../../ui/kit/RowActions";
import type { MenuItem } from "../../ui/kit/menuModel";
import { FINGER_ROOM, MORE_AT, TIME_YIELDS } from "../inbox/tone";
import { ChatPanel } from "./ChatPanel";
import { SearchField, SearchHits } from "./ChatSearch";
import { ChannelMark } from "../messengers/marks";
import { AgentAvatar, ago, Modal, SMALL_HEADING } from "../parts";
import { go, href, useRoute } from "../route";
import { OpenChatSession } from "../session/OpenSession";
import { PageHeader, useShell } from "../shell/PageHeader";
import { useChats } from "./box";
import { Conversation, type Target } from "./Conversation";
import { chatErrorText, quietLine } from "./words";
import { decomposed } from "../talk";
import { titleOf, type Chat, type Feed } from "./model";

export function ChatPage({ id }: { id: string | null }): ReactNode {
  const { store, state, ui } = useApp();
  const phone = useShell().phone;
  const [folded, setFolded] = useStored("reemoat.team.chatsFolded", "0");
  const [choosing, setChoosing] = useState(false);
  const [asking, setAsking] = useState<{ what: "rename" | "delete"; id: string } | null>(null);
  const [needle, setNeedle] = useState("");
  const [name, setName] = useState("");
  const [panel, setPanel] = useStored("reemoat.team.chatPanel", "0");
  const [target, setTarget] = useState<(Target & { chat: string }) | null>(null);
  const [pins, setPins] = useState<string[]>([]);
  const [refusal, setRefusal] = useState<string | null>(null);
  const route = useRoute();
  const { chats, feeds } = useChats(store.chat);
  const chat = chats?.find((one) => one.id === id) ?? (phone || id !== null ? undefined : chats?.find((one) => one.status === "active"));

  useEffect(() => {
    if (chat !== undefined && chat.unread > 0) void store.chat.read(chat.id);
  }, [store, chat?.id, chat?.unread]);

  const jump = (messageId: string, of: string): void => setTarget((held) => ({ chat: of, id: messageId, n: (held?.n ?? 0) + 1 }));
  useEffect(() => {
    if (route.sub !== undefined && route.id !== null) jump(route.sub, route.id);
    else setTarget(null);
  }, [route.id, route.sub]);
  const w = state.workspace?.id ?? "";
  useEffect(() => {
    if (!choosing) return;
    setRefusal(null);
    store.client.chat.pinnedAgents(w).then(setPins, () => setPins([]));
  }, [store, w, choosing]);
  const pinAgent = (agentId: string, on: boolean): void => {
    setRefusal(null);
    store.client.chat.pinAgent(w, agentId, on).then(setPins, (cause) => setRefusal(chatErrorText(cause)));
  };

  const start = async (agentId: string): Promise<void> => {
    setChoosing(false);
    const made = await store.chat.create(agentId);
    if (made !== null) go(href.chat(made));
  };
  const agent = state.agents.find((one) => one.id === chat?.agentId);
  const title = chat === undefined ? "" : titleOf(chat, feeds.get(chat.id));
  const lastRun = chat === undefined ? undefined : (chat.run?.id ?? [...(feeds.get(chat.id)?.messages ?? [])].reverse().find((one) => one.runId !== null)?.runId);
  const asked = chats?.find((one) => one.id === asking?.id);
  const patch = (of: Chat, patched: { title?: string; status?: Chat["status"]; pinned?: boolean }): void => void store.chat.change(of.id, (w, api) => api.patch(w, of.id, patched));
  const entries = (of: Chat): { label: string; act: () => void; danger?: true }[] => {
    const settings = state.agents.find((one) => one.id === of.agentId);
    const run = of.run;
    return [
      ...(settings === undefined ? [] : [{ label: "Agent settings", act: () => go(href.agent(settings.id)) }]),
      { label: of.pinnedAt != null ? "Unpin" : "Pin", act: () => patch(of, { pinned: of.pinnedAt == null }) },
      ...(of.lead == null || of.status === "archived"
        ? []
        : [{ label: "Start afresh", act: () => void store.chat.change(of.id, async (workspace, api) => {
            const done = await api.compact(workspace, of.lead!);
            toast("ok", done.compacted ? "The agent starts afresh with the next message." : "There is nothing to leave behind yet.");
          }) }]),
      ...(run === null ? [] : [{ label: "Stop", act: () => void store.cancelRun(run.id).then(() => store.chat.refresh(of.id)) }]),
      { label: "Rename", act: () => {
        setName(of.title);
        setAsking({ what: "rename", id: of.id });
      } },
      of.status === "archived" ? { label: "Restore", act: () => patch(of, { status: "active" }) } : { label: "Archive", act: () => patch(of, { status: "archived" }) },
      { label: "Delete", act: () => setAsking({ what: "delete", id: of.id }), danger: true },
    ];
  };
  /** The open chat's header menu. */
  /** The same acts for a row of the list, with the destroying one last, after a line. */
  const menuOf = (of: Chat): MenuItem[] => entries(of).flatMap((one): MenuItem[] => [...(one.danger === true ? [{ kind: "line" as const }] : []), { kind: "act", label: one.label, onPick: one.act, ...(one.danger === true && { danger: true }) }]);
  const pickable = state.agents.filter((one) => !one.archived && one.name.toLowerCase().includes(needle.trim().toLowerCase()));
  const pinned = pins.flatMap((id) => pickable.filter((one) => one.id === id));
  const rest = pickable.filter((one) => !pins.includes(one.id));
  const picks = [["Pinned", pinned], ["Mine", rest.filter((one) => one.owner?.id === state.me?.id)], ["Others", rest.filter((one) => one.owner?.id !== state.me?.id)]] as const;
  const list = (
    <ChatList menuOf={menuOf} chats={chats} feeds={feeds} open={chat?.id ?? null} onNew={() => setChoosing(true)} onFold={phone ? undefined : () => setFolded("1")} />
  );

  return (
    <>
      {phone && chat === undefined ? (
        list
      ) : (
        <div className="flex min-h-0 flex-1">
          {!phone && folded !== "1" && <div className="flex w-72 shrink-0 flex-col border-r border-edge">{list}</div>}
          <div className="flex min-w-0 flex-1 flex-col">
            <PageHeader
              back={phone ? <IconButton icon={ChevronLeft} label="All chats" size="bar" onClick={() => go(href.section("chat"))} /> : undefined}
              title={
                <>
                  {!phone && folded === "1" && <IconButton icon={PanelLeftOpen} label="Show chats" size="nav" onClick={() => setFolded("0")} />}
                  {chat !== undefined && (
                    <>
                      <AgentAvatar agent={agent} size={24} />
                      <span className="truncate">{title}</span>
                      {chat.channel != null && <ChannelMark channel={chat.channel} short={phone} />}
                      <AgentName agent={agent} className="truncate text-xs font-normal text-muted" />
                    </>
                  )}
                </>
              }
            >
              {lastRun != null && <OpenChatSession key={lastRun} runId={lastRun} />}
              {chat !== undefined && <IconButton icon={PanelRight} label="Chat details" size="nav" expanded={panel === "1"} onClick={() => setPanel(panel === "1" ? "0" : "1")} />}
              {chat !== undefined && (
<MoreMenu label="Chat actions" items={() => menuOf(chat)} />
              )}
            </PageHeader>
            {chats === null ? (
              <Spinner />
            ) : chat === undefined ? (
              <Empty action={<Button size="sm" onClick={() => setChoosing(true)}>New chat</Button>}>{id === null ? "Pick a chat or start a new one." : "There is no such chat."}</Empty>
            ) : (
              <Conversation key={chat.id} chat={chat} agent={agent} target={target?.chat === chat.id ? target : null} onJump={(messageId) => jump(messageId, chat.id)} />
            )}
          </div>
          {chat !== undefined && panel === "1" && !phone && (
            <aside aria-label="Chat details" className="w-72 shrink-0 overflow-y-auto border-l border-edge p-4">
              <ChatPanel key={chat.id} chat={chat} onJump={(messageId) => jump(messageId, chat.id)} onClose={() => setPanel("0")} />
            </aside>
          )}
          {chat !== undefined && panel === "1" && phone && (
            <div className={`fixed inset-0 ${LAYER.overlay} flex justify-end`}>
              <button type="button" aria-label="Close chat details" onClick={() => setPanel("0")} className="animate-scrim flex-1 bg-scrim" />
              <aside aria-label="Chat details" className="animate-rise pt-safe pb-safe w-[min(20rem,88vw)] overflow-y-auto border-l border-edge bg-surface p-4 shadow-2xl">
                <ChatPanel
                  key={chat.id}
                  chat={chat}
                  onJump={(id) => {
                    setPanel("0");
                    jump(id, chat.id);
                  }}
                  onClose={() => setPanel("0")}
                />
              </aside>
            </div>
          )}
        </div>
      )}
      {asking?.what === "rename" && asked !== undefined && (
        <Modal title="Rename chat" onClose={() => setAsking(null)}>
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setAsking(null);
              patch(asked, { title: name.trim() });
            }}
          >
            <input autoFocus aria-label="Chat title" maxLength={200} value={name} onChange={(event) => setName(event.target.value)} className="min-w-0 flex-1 rounded-md border border-edge-strong bg-surface px-2 py-1 text-sm" />
            <Button size="sm" type="submit">Save</Button>
          </form>
        </Modal>
      )}
      {asking?.what === "delete" && asked !== undefined && (
        <Modal title="Delete chat" onClose={() => setAsking(null)}>
          <p className="mb-3 text-sm">Delete “{titleOf(asked, feeds.get(asked.id))}” with its messages and files? This cannot be undone.</p>
          <div className="flex justify-end gap-2">
            <Button size="sm" tone="ghost" onClick={() => setAsking(null)}>Cancel</Button>
            <DangerButton
              icon={Trash2}
              size="sm"
              onClick={() => {
                setAsking(null);
                void store.chat.remove(asked.id).then((done) => done && asked.id === chat?.id && go(href.section("chat")));
              }}
            >
              Delete
            </DangerButton>
          </div>
        </Modal>
      )}
      {choosing && (
        <Modal title="Chat with" onClose={() => setChoosing(false)}>
          {state.agents.every((one) => one.archived) ? (
            <Empty action={<Button size="sm" onClick={ui.newAgent}>Create an agent</Button>}>There is no agent to talk to yet.</Empty>
          ) : (
            <>
              <input autoFocus aria-label="Find an agent" placeholder="Find an agent" value={needle} onChange={(event) => setNeedle(event.target.value)} className={`mb-2 w-full ${FIELD}`} />
              {picks.map(([heading, list]) =>
                list.length === 0 ? null : (
                  <div key={heading} role="group" aria-label={heading}>
                    <p className={`${SMALL_HEADING} px-2.5 py-1.5`}>{heading}</p>
                    {list.map((one) => (
                      <div key={one.id} className="flex items-center gap-1">
                      <button type="button" disabled={!mayStart(one)} onClick={() => void start(one.id)} className={`${menuRow("center")} min-w-0 flex-1 hover:bg-raised disabled:text-muted`}>
                        <AgentAvatar agent={one} size={28} />
                        <span className="min-w-0 flex-1 truncate">{one.name}</span>
                        {!mayStart(one) ? <span className="text-2xs text-faint">you may not start it</span> : !one.online && <span className="text-2xs text-faint">offline</span>}
                      </button>
                      <IconButton icon={pins.includes(one.id) ? PinOff : Pin} label={`${pins.includes(one.id) ? "Unpin" : "Pin"} ${one.name}`} size="sm" onClick={() => pinAgent(one.id, !pins.includes(one.id))} />
                      </div>
                    ))}
                  </div>
                ),
              )}
              {refusal !== null && <p role="alert" className="px-2 py-1 text-xs text-danger">{refusal}</p>}
              {pickable.length === 0 && <p className="px-2 py-1 text-sm text-muted">No agent is called that.</p>}
            </>
          )}
        </Modal>
      )}
    </>
  );
}

function preview(chat: Chat): string {
  if (chat.run !== null) return chat.waiting ? `Working… · ${chat.waiting} waiting` : "Working…";
  const last = chat.last;
  if (last === null) return "No messages yet";
  if (last.kind === "no_response") return "No reply";
  if (last.kind === "error") return "Could not answer";
  if (last.kind === "stopped") return "Stopped";
  if (last.kind === "wakeup") return "Woken by a wake-up";
  if (last.kind === "project_notice") return quietLine({ kind: last.kind, text: last.excerpt }) ?? "";
  return `${last.by === "person" ? "You: " : ""}${decomposed(last.excerpt).text.replace(/[#*`]/g, "").replace(/\s+/g, " ")}`;
}

function ChatList({ menuOf, chats, feeds, open, onNew, onFold }: { menuOf: (of: Chat) => MenuItem[]; chats: Chat[] | null; feeds: ReadonlyMap<string, Feed>; open: string | null; onNew: () => void; onFold?: () => void }): ReactNode {
  const { state } = useApp();
  const shell = useShell();
  const [archived, setArchived] = useState(false);
  const [query, setQuery] = useState("");
  const shown = (chats ?? []).filter((chat) => (chat.status === "archived") === archived);
  const head = (
    <>
      <IconButton icon={SquarePen} label="New chat" size={shell.phone ? "bar" : "nav"} onClick={onNew} />
      {onFold !== undefined && <IconButton icon={PanelLeftClose} label="Hide chats" size="nav" onClick={onFold} />}
    </>
  );
  return (
    <>
      <PageHeader title="Chat">{head}</PageHeader>
      <SearchField value={query} onChange={setQuery} />
      <div className="relative min-h-0 flex-1 overflow-y-auto p-2">
        {query.trim() !== "" ? <SearchHits query={query.trim()} /> : <>
        {shown.map((chat) => {
          const title = titleOf(chat, feeds.get(chat.id));
          return (
            <div key={chat.id} className={`group/row relative rounded-lg ${chat.id === open ? "bg-raised" : "hover:bg-raised/50"}`}>
              <button type="button" onClick={() => go(href.chat(chat.id))} aria-current={chat.id === open ? "page" : undefined} className={`tap flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-2 text-left ${FINGER_ROOM}`}>
                <AgentAvatar agent={state.agents.find((one) => one.id === chat.agentId)} size={32} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span data-title className={`min-w-0 truncate text-sm ${chat.unread > 0 ? "font-semibold" : "font-medium"}`}>{title}</span>
                    {chat.pinnedAt != null && <span title="Pinned" className="shrink-0 text-faint"><span className="sr-only">Pinned</span><Icon as={Pin} size={11} /></span>}
                    {chat.channel != null && <ChannelMark channel={chat.channel} short />}
                    {chat.lead != null && <span className="shrink-0 text-2xs text-faint">lead</span>}
                    <span className={`ml-auto shrink-0 pl-1 text-2xs text-faint ${TIME_YIELDS}`}>{ago(chat.lastAt)}</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="min-w-0 flex-1 truncate text-xs text-muted">{preview(chat)}</span>
                    {chat.unread > 0 && <span className="min-w-4 shrink-0 rounded-full bg-brand px-1 text-center text-2xs font-semibold text-on-brand">{chat.unread}</span>}
                  </span>
                </span>
              </button>
              <RowActions label={`Actions for ${title}`} items={() => menuOf(chat)} className={MORE_AT} />
            </div>
          );
        })}
        {chats !== null && shown.length === 0 && (
          <Empty action={archived ? undefined : <Button size="sm" onClick={onNew}><Icon as={Plus} size={14} />New chat</Button>}>{archived ? "No archived chats." : "No chats yet."}</Empty>
        )}
        <button type="button" aria-pressed={archived} onClick={() => setArchived(!archived)} className="tap mt-1 flex min-h-8 items-center gap-2 px-2.5 text-xs text-muted hover:text-fg">
          <Icon as={Archive} size={13} />
          {archived ? "Back to chats" : "Archived"}
        </button>
        </>}
      </div>
    </>
  );
}
