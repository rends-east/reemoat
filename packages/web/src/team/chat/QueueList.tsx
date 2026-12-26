import { ArrowDown, ArrowUp, ChevronsUp, CornerUpLeft, GripVertical, Pencil, Trash2, Zap } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Icon, IconButton } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { useApp } from "../context";
import { composed, decomposed, type Mention } from "../talk";
import { moved, type Chat, type Queue } from "./model";
import { NEXT_NOTE } from "./words";

export function QueueList({ chat, waiting }: { chat: Chat; waiting: Queue["waiting"] }): ReactNode {
  const { store } = useApp();
  const [editing, setEditing] = useState<{ id: string; text: string; picked: Mention[] } | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [note, setNote] = useState(false);
  if (waiting.length === 0) return note ? <p role="status" className="mb-1.5 text-xs text-muted">{NEXT_NOTE}</p> : null;
  const archived = chat.status === "archived";
  const writes = !archived && chat.channel?.group !== true;
  const ids = waiting.map((one) => one.message.id);

  const drop = (id: string, keep: boolean): void => void store.chat.change(chat.id, (w, api) => api.dropWaiting(w, chat.id, id, keep));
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

  return (
    <div className="mb-1.5">
      {note && <p role="status" className="mb-1 text-xs text-muted">{NEXT_NOTE}</p>}
      {writes && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-2xs text-faint">{waiting.length} waiting</span>
          <Button size="sm" tone="ghost" onClick={() => void store.chat.change(chat.id, (w, api) => api.clearQueue(w, chat.id))}>Clear all</Button>
        </div>
      )}
      <ul aria-label="Waiting messages" className="flex max-h-[30dvh] flex-col gap-1 overflow-y-auto">
        {waiting.map(({ message }, at) => (
          <li
            key={message.id}
            draggable={writes && waiting.length > 1 && editing === null}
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
            className={`rounded-lg border border-edge bg-surface px-2.5 py-1 has-[textarea:focus]:border-fg ${dragged === message.id ? "opacity-50" : ""}`}
          >
            {editing?.id === message.id ? (
              <>
                <textarea
                  {...VERBATIM_FIELD}
                  rows={1}
                  value={editing.text}
                  aria-label="Waiting message"
                  onChange={(event) => setEditing({ ...editing, text: event.target.value })}
                  className="no-focus-ring block max-h-32 w-full resize-none bg-transparent py-1 text-sm outline-none [field-sizing:content]"
                />
                <div className="flex justify-end gap-1">
                  <Button size="sm" tone="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                  <Button size="sm" disabled={editing.text.trim() === "" && message.files.length === 0} onClick={() => void save()}>Save</Button>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-end gap-x-1">
                {writes && waiting.length > 1 && <Icon as={GripVertical} size={13} className="shrink-0 text-faint [@media(pointer:coarse)]:hidden" />}
                <span className="shrink-0 text-2xs text-faint">{message.sending ? "Sending…" : at === 0 ? "Next" : "Waiting"}</span>
                <span className="min-w-0 flex-1 basis-40 truncate text-xs">{decomposed(message.text).text || message.files.map((one) => one.name).join(", ")}</span>
                {!message.sending && (
                  <span className="flex items-center">
                    {writes && (
                      <>
                        <Button size="sm" tone="ghost" title="Into the running turn" onClick={() => now(message.id)}>
                          <Icon as={Zap} size={13} />
                          Send now
                        </Button>
                        {waiting.length > 1 && (
                          <>
                            <IconButton icon={ChevronsUp} label="Send next" size="sm" disabled={at === 0} onClick={() => void store.chat.change(chat.id, (w, api) => api.frontWaiting(w, chat.id, message.id))} />
                            <IconButton icon={ArrowUp} label="Move up" size="sm" disabled={at === 0} onClick={() => move(message.id, at - 1)} />
                            <IconButton icon={ArrowDown} label="Move down" size="sm" disabled={at === waiting.length - 1} onClick={() => move(message.id, at + 1)} />
                          </>
                        )}
                        <IconButton icon={Pencil} label="Edit waiting message" size="sm" onClick={() => setEditing({ id: message.id, ...decomposed(message.text) })} />
                        <IconButton icon={CornerUpLeft} label="Return to the input" size="sm" onClick={() => drop(message.id, true)} />
                      </>
                    )}
                    <IconButton icon={Trash2} label="Remove waiting message" size="sm" onClick={() => drop(message.id, false)} />
                  </span>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
