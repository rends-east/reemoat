import { Archive, ChevronLeft, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pin, Plus, SquarePen } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button, Empty, Icon, IconButton, Menu, menuRow } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { useStored } from "../hooks";
import { ago, AgentAvatar, Modal, NotBuilt } from "../parts";
import { go, href } from "../route";
import { PageHeader, useShell } from "../shell/PageHeader";
import type { Chat } from "../types";
import { Conversation } from "./Conversation";

export function ChatPage({ id }: { id: string | null }): ReactNode {
  const { extras, state, ui } = useApp();
  const phone = useShell().phone;
  const [folded, setFolded] = useStored("reemoat.team.chatsFolded", "0");
  const [choosing, setChoosing] = useState(false);
  const chats = extras?.chats() ?? [];
  const chat = chats.find((one) => one.id === id) ?? (phone || id !== null ? undefined : chats[0]);

  useEffect(() => {
    if (chat !== undefined) extras?.read(chat.id);
  }, [extras, chat, chat?.unread]);

  if (extras === null) {
    return (
      <>
        <PageHeader title="Chat" />
        <NotBuilt title="Chat" />
      </>
    );
  }

  const start = (agentId: string): void => {
    setChoosing(false);
    go(href.chat(extras.newChat(agentId)));
  };
  const list = (
    <ChatList
      chats={chats}
      open={chat?.id ?? null}
      onNew={() => setChoosing(true)}
      onFold={phone ? undefined : () => setFolded("1")}
    />
  );
  const agent = state.agents.find((one) => one.id === chat?.agentId);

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
                      <span className="truncate">{chat.title}</span>
                    </>
                  )}
                </>
              }
            >
              {chat !== undefined && (
                <Menu align="right" panelClassName="w-52" trigger={(open, toggle) => <IconButton icon={MoreHorizontal} label="Chat actions" size="nav" expanded={open} onClick={toggle} />}>
                  {(close) =>
                    ["Agent settings", "Rename", "Archive", "Delete"].map((name) => (
                      <button
                        key={name}
                        type="button"
                        className={`${menuRow("center")} hover:bg-raised`}
                        onClick={() => {
                          close();
                          toast("error", `${name} is not built yet`);
                        }}
                      >
                        {name}
                      </button>
                    ))
                  }
                </Menu>
              )}
            </PageHeader>
            {chat === undefined ? (
              <Empty action={<Button onClick={() => setChoosing(true)}>New chat</Button>}>Pick a chat or start a new one.</Empty>
            ) : (
              <Conversation key={chat.id} chat={chat} agent={agent} />
            )}
          </div>
        </div>
      )}
      {choosing && (
        <Modal title="Chat with" onClose={() => setChoosing(false)}>
          {state.agents.length === 0 ? (
            <Empty action={<Button onClick={ui.newAgent}>Create an agent</Button>}>There is no agent to talk to yet.</Empty>
          ) : (
            state.agents.map((one) => (
              <button key={one.id} type="button" onClick={() => start(one.id)} className={`${menuRow("center")} hover:bg-raised`}>
                <AgentAvatar agent={one} size={28} />
                <span className="min-w-0 flex-1 truncate">{one.name}</span>
                {!one.online && <span className="text-2xs text-faint">offline</span>}
              </button>
            ))
          )}
        </Modal>
      )}
    </>
  );
}

function preview(chat: Chat): string {
  const last = chat.messages[chat.messages.length - 1];
  if (last === undefined) return "No messages yet";
  if (last.role === "agent" && last.working) return "Working…";
  return `${last.role === "you" ? "You: " : ""}${last.text.replace(/[#*`]/g, "").replace(/\s+/g, " ")}`;
}

function ChatList({ chats, open, onNew, onFold }: { chats: Chat[]; open: string | null; onNew: () => void; onFold?: () => void }): ReactNode {
  const { state } = useApp();
  const shell = useShell();
  const ordered = [...chats].sort((a, b) => Number(b.pinned) - Number(a.pinned));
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
        {ordered.map((chat) => {
          const last = chat.messages[chat.messages.length - 1];
          return (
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
                  <span className={`min-w-0 flex-1 truncate text-sm ${chat.unread > 0 ? "font-semibold" : "font-medium"}`}>{chat.title}</span>
                  {chat.pinned && <Icon as={Pin} size={11} className="text-faint" />}
                  {last !== undefined && <span className="text-2xs text-faint">{ago(last.at)}</span>}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="min-w-0 flex-1 truncate text-xs text-muted">{preview(chat)}</span>
                  {chat.unread > 0 && <span className="min-w-4 rounded-full bg-brand px-1 text-center text-2xs font-semibold text-on-brand">{chat.unread}</span>}
                </span>
              </span>
            </button>
          );
        })}
        {ordered.length === 0 && (
          <Empty action={<Button onClick={onNew}><Icon as={Plus} size={14} />New chat</Button>}>No chats yet.</Empty>
        )}
        <button type="button" onClick={() => toast("error", "Archived chats are not built yet")} className="tap mt-1 flex min-h-8 items-center gap-2 px-2.5 text-xs text-muted hover:text-fg">
          <Icon as={Archive} size={13} />
          Archived
        </button>
      </div>
    </>
  );
}
