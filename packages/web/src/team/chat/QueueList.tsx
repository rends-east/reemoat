import { CornerUpLeft, Pencil, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, IconButton } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { useApp } from "../context";
import { composed, decomposed, type Mention } from "../talk";
import type { Chat, Queue } from "./model";

export function QueueList({ chat, waiting }: { chat: Chat; waiting: Queue["waiting"] }): ReactNode {
  const { store } = useApp();
  const [editing, setEditing] = useState<{ id: string; text: string; picked: Mention[] } | null>(null);
  if (waiting.length === 0) return null;
  const archived = chat.status === "archived";

  const drop = (id: string, keep: boolean): void => void store.chat.change(chat.id, (w, api) => api.dropWaiting(w, chat.id, id, keep));
  const save = async (): Promise<void> => {
    if (editing === null) return;
    const { id } = editing;
    const text = composed(editing);
    if (await store.chat.change(chat.id, (w, api) => api.editWaiting(w, chat.id, id, text.trim()))) setEditing(null);
  };

  return (
    <ul aria-label="Waiting messages" className="mb-1.5 flex max-h-[30dvh] flex-col gap-1 overflow-y-auto">
      {waiting.map(({ message }) => (
        <li key={message.id} className="rounded-lg border border-edge bg-surface px-2.5 py-1">
          {editing?.id === message.id ? (
            <>
              <textarea
                {...VERBATIM_FIELD}
                rows={1}
                value={editing.text}
                aria-label="Waiting message"
                onChange={(event) => setEditing({ ...editing, text: event.target.value })}
                className="block max-h-32 w-full resize-none bg-transparent py-1 text-sm outline-none [field-sizing:content]"
              />
              <div className="flex justify-end gap-1">
                <Button size="sm" tone="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                <Button size="sm" disabled={editing.text.trim() === "" && message.files.length === 0} onClick={() => void save()}>Save</Button>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-1">
              <span className="shrink-0 text-2xs text-faint">Waiting</span>
              <span className="min-w-0 flex-1 truncate text-xs">{decomposed(message.text).text || message.files.map((one) => one.name).join(", ")}</span>
              {!archived && chat.channel?.group !== true && (
                <>
                  <IconButton icon={Pencil} label="Edit waiting message" size="sm" onClick={() => setEditing({ id: message.id, ...decomposed(message.text) })} />
                  <IconButton icon={CornerUpLeft} label="Return to the input" size="sm" onClick={() => drop(message.id, true)} />
                </>
              )}
              <IconButton icon={Trash2} label="Remove waiting message" size="sm" onClick={() => drop(message.id, false)} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
