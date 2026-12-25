import { Plus, Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import { SEARCH_FIELD, Icon, menuRow } from "../../ui/bits";
import { useApp } from "../context";
import { Modal, STATUS_NAME, StatusMark, taskKey } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";

interface Entry {
  id: string;
  lead: ReactNode;
  label: string;
  hint: string;
  run(): void;
}

export function Palette({ onClose }: { onClose: () => void }): ReactNode {
  const { state, ui, extras } = useApp();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const needle = query.trim().toLowerCase();
  const commands: Entry[] = rightsOf(state.workspace?.role).write ? [{ id: "new", lead: <Icon as={Plus} size={14} />, label: "Create a task", hint: "C", run: () => ui.newTask() }] : [];
  const all: Entry[] = [
    ...commands,
    ...state.tasks.map((task) => ({
      id: task.id,
      lead: <StatusMark status={task.status} />,
      label: task.title,
      hint: `${taskKey(task)} · ${STATUS_NAME[task.status]}`,
      run: () => go(href.task(task.id)),
    })),
    ...(extras?.chats() ?? []).map((chat) => ({ id: chat.id, lead: <Icon as={Search} size={14} />, label: chat.title, hint: "Chat", run: () => go(href.chat(chat.id)) })),
  ];
  const found = (needle === "" ? all.slice(0, 6) : all.filter((entry) => `${entry.label} ${entry.hint}`.toLowerCase().includes(needle))).slice(0, 12);
  const choose = (entry: Entry | undefined): void => {
    if (entry === undefined) return;
    onClose();
    entry.run();
  };
  return (
    <Modal title="Search" onClose={onClose}>
      <input
        autoFocus
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setCursor(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") setCursor(Math.min(found.length - 1, cursor + 1));
          else if (event.key === "ArrowUp") setCursor(Math.max(0, cursor - 1));
          else if (event.key === "Enter") choose(found[cursor]);
          else return;
          event.preventDefault();
        }}
        aria-label="Search tasks and commands"
        placeholder="Search tasks, chats and commands"
        className={`${SEARCH_FIELD} pl-3`}
      />
      <ul className="mt-2">
        {found.map((entry, index) => (
          <li key={entry.id}>
            <button type="button" onClick={() => choose(entry)} className={`${menuRow("center")} ${index === cursor ? "bg-raised" : "hover:bg-raised"}`}>
              {entry.lead}
              <span className="min-w-0 flex-1 truncate">{entry.label}</span>
              <span className="shrink-0 text-2xs text-faint">{entry.hint}</span>
            </button>
          </li>
        ))}
      </ul>
      {found.length === 0 && <p className="py-4 text-center text-sm text-muted">Nothing matches.</p>}
      <p className="mt-3 text-2xs text-faint">Arrows to move, Enter to open, Escape to close.</p>
    </Modal>
  );
}
