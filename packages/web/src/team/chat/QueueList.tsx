import { Bubble, Button, Happened, IconButton, MoreMenu, Spoken, Stack, Under, type MenuItem } from "@reemoat/ui";
import { ArrowDown, ArrowUp, Pencil, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useApp } from "../context";
import { composed, decomposed, type Mention } from "../talk";
import { moved, type Chat, type Queue } from "./model";
import { TextEditor } from "../editor/TextEditor";
import { sends } from "../sends";
import { SaidWords } from "./SaidWords";
import { NEXT_NOTE } from "./words";

/** The messages that wait, in the conversation under the turn at work. */
export function QueueList({ chat, waiting, running }: { chat: Chat; waiting: Queue["waiting"]; /** A turn is at work, so there is something to go into. */ running: boolean }): ReactNode {
  const { store } = useApp();
  const [editing, setEditing] = useState<{ id: string; text: string; picked: Mention[] } | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [note, setNote] = useState(false);
  if (waiting.length === 0) return note ? <Happened>{NEXT_NOTE}</Happened> : null;
  const writes = chat.status !== "archived" && chat.channel?.group !== true;
  const ids = waiting.map((one) => one.message.id);
  const several = waiting.length > 1;

  const drop = (id: string): void => void store.chat.change(chat.id, (w, api) => api.dropWaiting(w, chat.id, id, false));
  const move = (id: string, to: number): void => {
    const next = moved(ids, id, to);
    if (next !== null) void store.chat.change(chat.id, (w, api) => api.reorder(w, chat.id, next));
  };
  const now = (id: string): void =>
    void store.chat.change(chat.id, async (w, api) => {
      setNote(!(await api.sayNow(w, chat.id, id)).passed);
    });
  const save = async (): Promise<void> => {
    if (editing === null) return;
    const { id } = editing;
    const text = composed(editing);
    if (await store.chat.change(chat.id, (w, api) => api.editWaiting(w, chat.id, id, text.trim()))) setEditing(null);
  };
  const keys = (event: KeyboardEvent): boolean => {
    if (sends(event)) void save();
    else if (event.key === "Escape") setEditing(null);
    else return false;
    return true;
  };
  const moves = (id: string, at: number): MenuItem[] => [
    { kind: "act", label: "Move up", icon: ArrowUp, disabled: at === 0, onPick: () => move(id, at - 1) },
    { kind: "act", label: "Move down", icon: ArrowDown, disabled: at === waiting.length - 1, onPick: () => move(id, at + 1) },
  ];

  return (
    <Stack gap="s">
      {note && <Happened>{NEXT_NOTE}</Happened>}
      {waiting.map(({ message }, at) => (
        <div
          key={message.id}
          draggable={writes && several && editing === null}
          onDragStart={(event) => {
            setDragged(message.id);
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", message.id);
          }}
          onDragOver={(event) => {
            if (dragged !== null) event.preventDefault();
          }}
          onDrop={(event) => {
            event.preventDefault();
            if (dragged !== null) move(dragged, at);
            setDragged(null);
          }}
          onDragEnd={() => setDragged(null)}
        >
          <Spoken>
            <Bubble queued dim={dragged === message.id}>
              {editing?.id === message.id ? (
                <TextEditor box autoFocus value={editing.text} label="Waiting message" onChange={(text) => setEditing((held) => held && { ...held, text })} onKeys={keys} />
              ) : (
                <SaidWords text={decomposed(message.text).text || message.files.map((one) => one.name).join(", ")} />
              )}
            </Bubble>
            <Under end>
              {editing?.id === message.id ? (
                <>
                  <Button size="sm" kind="quiet" onClick={() => setEditing(null)}>Cancel</Button>
                  <Button size="sm" disabled={editing.text.trim() === "" && message.files.length === 0} onClick={() => void save()}>Save</Button>
                </>
              ) : (
                <>
                  <span>{message.sending ? "Sending…" : "Queued"}</span>
                  {writes && running && !message.sending && <Button size="sm" kind="quiet" title="Into the running turn" onClick={() => now(message.id)}>Send now</Button>}
                  {writes && !message.sending && <IconButton icon={Pencil} label="Edit waiting message" size="compact" onClick={() => setEditing({ id: message.id, ...decomposed(message.text) })} />}
                  {!message.sending && <IconButton icon={Trash2} label="Remove waiting message" size="compact" onClick={() => drop(message.id)} />}
                  {writes && several && !message.sending && <MoreMenu label="Move the message" items={() => moves(message.id, at)} />}
                </>
              )}
            </Under>
          </Spoken>
        </div>
      ))}
      {writes && several && (
        <Under end>
          <Button size="sm" kind="quiet" onClick={() => void store.chat.change(chat.id, (w, api) => api.clearQueue(w, chat.id))}>Clear all</Button>
        </Under>
      )}
    </Stack>
  );
}
