import { PinOff, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button, Dropdown, IconButton } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { href } from "../route";
import { useChats } from "./box";
import { ChatWakeups } from "./ChatWakeups";
import { plain, type Chat, type ChatMessage, type ChatWakeup } from "./model";
import { quietLine } from "./words";

/** What stands beside one chat: its project, its pinned messages and its wake-ups. */
export function ChatPanel({ chat, onJump, onClose }: { chat: Chat; onJump: (messageId: string) => void; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const { feeds } = useChats(store.chat);
  const w = state.workspace?.id ?? "";
  const [pins, setPins] = useState<ChatMessage[]>([]);
  const [rules, setRules] = useState<ChatWakeup[]>([]);
  // The feed is read again on every word of the chat, and these with it.
  const read = feeds.get(chat.id);
  useEffect(() => {
    let live = true;
    void Promise.all([store.client.chat.pins(w, chat.id), store.client.chat.wakeups(w, chat.id)]).then(
      ([pinned, wakeups]) => live && (setPins(pinned), setRules(wakeups)),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [store, w, chat.id, read]);
  const lead = chat.lead != null;
  const project = state.projects.find((one) => one.id === chat.projectId);
  const items = [{ value: "", label: "No project" }, ...state.projects.filter((one) => !one.archived || one.id === chat.projectId).map((one) => ({ value: one.id, label: one.name }))];
  const compact = async (): Promise<void> => {
    await store.chat.change(chat.id, async (workspace, api) => {
      const done = await api.compact(workspace, chat.lead!);
      toast("ok", done.compacted ? "The agent starts afresh with the next message." : "There is nothing to leave behind yet.");
    });
  };
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center">
        <h2 className="min-w-0 flex-1 text-sm font-semibold">Chat details</h2>
        <IconButton icon={X} label="Close chat details" size="sm" onClick={onClose} />
      </div>
      <section aria-label="Project" className="flex flex-col items-start gap-1.5">
        <h3 className="text-xs text-muted">Project</h3>
        {lead ? (
          <p className="text-sm">
            Lead chat of <a href={href.project(chat.lead!)} className="underline decoration-edge-strong underline-offset-2">{project?.name ?? "its project"}</a>
          </p>
        ) : (
          <div className="w-full">
            <Dropdown
              title="Project of this chat"
              items={items}
              value={chat.projectId ?? ""}
              disabled={chat.status === "archived"}
              onChange={(next) => void store.chat.change(chat.id, (workspace, api) => api.patch(workspace, chat.id, { projectId: next === "" ? null : next }))}
              trigger={<span className="truncate">{project?.name ?? "No project"}</span>}
            />
          </div>
        )}
        {lead && chat.status !== "archived" && <Button size="sm" onClick={() => void compact()}>Start afresh</Button>}
      </section>
      <section aria-label="Pinned messages">
        <h3 className="mb-1 text-xs text-muted">Pinned messages</h3>
        {pins.length === 0 && <p className="text-xs text-faint">Pin a message to keep it at hand.</p>}
        <ul className="flex flex-col gap-1">
          {pins.map((one) => (
            <li key={one.id} className="flex items-start gap-1 rounded-lg border border-edge px-2 py-1">
              <button type="button" onClick={() => onJump(one.id)} className="tap min-w-0 flex-1 text-left">
                <span className="block text-2xs text-faint">{one.by === "person" ? "You" : "Agent"}</span>
                <span className="line-clamp-2 text-xs wrap-anywhere">{quietLine(one) ?? (plain(one.text) || one.files.map((file) => file.name).join(", "))}</span>
              </button>
              <IconButton icon={PinOff} label="Unpin" size="sm" onClick={() => void store.chat.change(chat.id, (workspace, api) => api.pin(workspace, chat.id, one.id, false))} />
            </li>
          ))}
        </ul>
      </section>
      <ChatWakeups chat={chat} rules={rules} />
    </div>
  );
}
