import { Archive, ChevronLeft, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Plus, SquarePen, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button, DangerButton, Empty, Icon, IconButton, Menu, menuRow, Spinner } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { AgentName } from "../agents/AgentLink";
import { mayStart } from "../agents/model";
import { useApp } from "../context";
import { useStored } from "../hooks";
import { ChannelMark } from "../messengers/marks";
import { ago, AgentAvatar, Modal } from "../parts";
import { go, href } from "../route";
import { OpenChatSession } from "../session/OpenSession";
import { PageHeader, useShell } from "../shell/PageHeader";
import { useChats } from "./box";
import { Conversation } from "./Conversation";
import { decomposed } from "../talk";
import { titleOf, type Chat, type Feed } from "./model";

export function ChatPage({ id }: { id: string | null }): ReactNode {
  const { store, state, ui } = useApp();
  const phone = useShell().phone;
  const [folded, setFolded] = useStored("reemoat.team.chatsFolded", "0");
  const [choosing, setChoosing] = useState(false);
  const [asking, setAsking] = useState<"rename" | "delete" | null>(null);
  const [name, setName] = useState("");
  const { chats, feeds } = useChats(store.chat);
  const chat = chats?.find((one) => one.id === id) ?? (phone || id !== null ? undefined : chats?.find((one) => one.status === "active"));

  useEffect(() => {
    if (chat !== undefined && chat.unread > 0) void store.chat.read(chat.id);
  }, [store, chat?.id, chat?.unread]);

  const start = async (agentId: string): Promise<void> => {
    setChoosing(false);
    const made = await store.chat.create(agentId);
    if (made !== null) go(href.chat(made));
  };
  const list = (
    <ChatList chats={chats} feeds={feeds} open={chat?.id ?? null} onNew={() => setChoosing(true)} onFold={phone ? undefined : () => setFolded("1")} />
  );
  const agent = state.agents.find((one) => one.id === chat?.agentId);
  const title = chat === undefined ? "" : titleOf(chat, feeds.get(chat.id));
  const lastRun = chat === undefined ? undefined : (chat.run?.id ?? [...(feeds.get(chat.id)?.messages ?? [])].reverse().find((one) => one.runId !== null)?.runId);
  const patch = (patched: { title?: string; status?: Chat["status"] }): void => {
    if (chat !== undefined) void store.chat.change(chat.id, (w, api) => api.patch(w, chat.id, patched));
  };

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
              {chat !== undefined && (
                <Menu align="right" panelClassName="w-52" trigger={(open, toggle) => <IconButton icon={MoreHorizontal} label="Chat actions" size="nav" expanded={open} onClick={toggle} />}>
                  {(close) => {
                    const item = (label: string, act: () => void): ReactNode => (
                      <button
                        key={label}
                        type="button"
                        className={`${menuRow("center")} hover:bg-raised`}
                        onClick={() => {
                          close();
                          act();
                        }}
                      >
                        {label}
                      </button>
                    );
                    return [
                      item("Agent settings", () => toast("error", "Agent settings is not built yet")),
                      item("Rename", () => {
                        setName(chat.title);
                        setAsking("rename");
                      }),
                      chat.status === "archived" ? item("Restore", () => patch({ status: "active" })) : item("Archive", () => patch({ status: "archived" })),
                      chat.status === "archived" ? item("Delete", () => setAsking("delete")) : null,
                    ];
                  }}
                </Menu>
              )}
            </PageHeader>
            {chats === null ? (
              <Spinner />
            ) : chat === undefined ? (
              <Empty action={<Button onClick={() => setChoosing(true)}>New chat</Button>}>{id === null ? "Pick a chat or start a new one." : "There is no such chat."}</Empty>
            ) : (
              <Conversation key={chat.id} chat={chat} agent={agent} />
            )}
          </div>
        </div>
      )}
      {asking === "rename" && chat !== undefined && (
        <Modal title="Rename chat" onClose={() => setAsking(null)}>
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setAsking(null);
              patch({ title: name.trim() });
            }}
          >
            <input autoFocus aria-label="Chat title" maxLength={200} value={name} onChange={(event) => setName(event.target.value)} className="min-w-0 flex-1 rounded-md border border-edge-strong bg-surface px-2 py-1 text-sm" />
            <Button size="sm" type="submit">Save</Button>
          </form>
        </Modal>
      )}
      {asking === "delete" && chat !== undefined && (
        <Modal title="Delete chat" onClose={() => setAsking(null)}>
          <p className="mb-3 text-sm">Delete “{title}” with its messages and files? This cannot be undone.</p>
          <div className="flex justify-end gap-2">
            <Button size="sm" tone="ghost" onClick={() => setAsking(null)}>Cancel</Button>
            <DangerButton
              icon={Trash2}
              size="sm"
              onClick={() => {
                setAsking(null);
                void store.chat.remove(chat.id).then((done) => done && go(href.section("chat")));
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
            <Empty action={<Button onClick={ui.newAgent}>Create an agent</Button>}>There is no agent to talk to yet.</Empty>
          ) : (
            state.agents.filter((one) => !one.archived).map((one) => (
              <button key={one.id} type="button" disabled={!mayStart(one)} onClick={() => void start(one.id)} className={`${menuRow("center")} hover:bg-raised disabled:text-muted`}>
                <AgentAvatar agent={one} size={28} />
                <span className="min-w-0 flex-1 truncate">{one.name}</span>
                {!mayStart(one) ? <span className="text-2xs text-faint">you may not start it</span> : !one.online && <span className="text-2xs text-faint">offline</span>}
              </button>
            ))
          )}
        </Modal>
      )}
    </>
  );
}

function preview(chat: Chat): string {
  if (chat.run !== null) return "Working…";
  const last = chat.last;
  if (last === null) return "No messages yet";
  if (last.kind === "no_response") return "No reply";
  if (last.kind === "error") return "Could not answer";
  if (last.kind === "stopped") return "Stopped";
  return `${last.by === "person" ? "You: " : ""}${decomposed(last.excerpt).text.replace(/[#*`]/g, "").replace(/\s+/g, " ")}`;
}

function ChatList({ chats, feeds, open, onNew, onFold }: { chats: Chat[] | null; feeds: ReadonlyMap<string, Feed>; open: string | null; onNew: () => void; onFold?: () => void }): ReactNode {
  const { state } = useApp();
  const shell = useShell();
  const [archived, setArchived] = useState(false);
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
      <div className="relative min-h-0 flex-1 overflow-y-auto p-2">
        {shown.map((chat) => (
          <button
            key={chat.id}
            type="button"
            onClick={() => go(href.chat(chat.id))}
            aria-current={chat.id === open ? "page" : undefined}
            className={`tap flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left ${chat.id === open ? "bg-raised" : "hover:bg-raised/50"}`}
          >
            <AgentAvatar agent={state.agents.find((one) => one.id === chat.agentId)} size={32} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className={`min-w-0 flex-1 truncate text-sm ${chat.unread > 0 ? "font-semibold" : "font-medium"}`}>{titleOf(chat, feeds.get(chat.id))}</span>
                {chat.channel != null && <ChannelMark channel={chat.channel} short />}
                <span className="text-2xs text-faint">{ago(chat.lastAt)}</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate text-xs text-muted">{preview(chat)}</span>
                {chat.unread > 0 && <span className="min-w-4 rounded-full bg-brand px-1 text-center text-2xs font-semibold text-on-brand">{chat.unread}</span>}
              </span>
            </span>
          </button>
        ))}
        {chats !== null && shown.length === 0 && (
          <Empty action={archived ? undefined : <Button onClick={onNew}><Icon as={Plus} size={14} />New chat</Button>}>{archived ? "No archived chats." : "No chats yet."}</Empty>
        )}
        <button type="button" aria-pressed={archived} onClick={() => setArchived(!archived)} className="tap mt-1 flex min-h-8 items-center gap-2 px-2.5 text-xs text-muted hover:text-fg">
          <Icon as={Archive} size={13} />
          {archived ? "Back to chats" : "Archived"}
        </button>
      </div>
    </>
  );
}
