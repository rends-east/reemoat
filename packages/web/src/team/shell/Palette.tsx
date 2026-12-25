import { useChats } from "../chat/box";
import { titleOf } from "../chat/model";
import { Plus, Search } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, SEARCH_FIELD, Icon, menuRow, MENU_HEADING, Spinner } from "../../ui/bits";
import type { Found } from "../api";
import { useApp } from "../context";
import { Modal, STATUS_NAME, StatusMark, taskKey } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { closed, marked } from "../ties";
import type { Task } from "../types";

const WAIT_MS = 250;

interface Entry {
  id: string;
  group: string | null;
  lead: ReactNode;
  label: ReactNode;
  hint: string;
  excerpt?: ReactNode;
  run(): void;
}

interface Answer {
  query: string;
  tasks: Found[];
  more: boolean;
  error: string | null;
}

function Marked({ text, query }: { text: string; query: string }): ReactNode {
  return marked(text, query).map((part, index) => (part.hit ? <mark key={index} className="rounded-sm bg-raised font-semibold text-fg">{part.text}</mark> : part.text));
}

const WHERE: Record<Found["where"], string> = { title: "Title", description: "In the description", comment: "In a comment" };

export function Palette({ onClose }: { onClose: () => void }): ReactNode {
  const { store, state, ui } = useApp();
  const { chats: chatList } = useChats(store.chat);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [offset, setOffset] = useState(0);
  const needle = query.trim().slice(0, 200);
  const w = state.workspace?.id ?? "";

  useEffect(() => {
    if (needle === "") return setAnswer(null);
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      store.client.search(w, { q: needle, offset }, abort.signal).then(
        (found) => {
          if (!abort.signal.aborted) setAnswer((held) => ({ query: needle, tasks: offset > 0 && held?.query === needle ? [...held.tasks, ...found.tasks] : found.tasks, more: found.more, error: null }));
        },
        (cause) => {
          if (abort.signal.aborted) return;
          if (ApiError.isApiError(cause) && cause.status === 401) return store.signedOut();
          const words = ApiError.isApiError(cause) && cause.code === "search_too_slow" ? "The search took too long. Try more of the words." : errorText(cause);
          setAnswer({ query: needle, tasks: [], more: false, error: words });
        },
      );
    }, WAIT_MS);
    // A newer question cancels the one before it, on its way or waiting.
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [store, w, needle, offset]);

  const task = (one: Task, group: string | null, found?: Found): Entry => ({
    id: one.id,
    group,
    lead: <StatusMark status={one.status} />,
    label: found?.where === "title" ? <Marked text={one.title} query={needle} /> : one.title,
    hint: `${taskKey(one)} · ${STATUS_NAME[one.status]}`,
    ...(found !== undefined &&
      found.excerpt !== null && {
        excerpt: (
          <>
            {WHERE[found.where]}: <Marked text={found.excerpt} query={needle} />
          </>
        ),
      }),
    run: () => go(href.task(one.id)),
  });
  const commands: Entry[] = rightsOf(state.workspace?.role).write ? [{ id: "new", group: null, lead: <Icon as={Plus} size={14} />, label: "Create a task", hint: "C", run: () => ui.newTask() }] : [];
  const chats: Entry[] = (chatList ?? []).map((chat) => ({ id: chat.id, group: "Chats", lead: <Icon as={Search} size={14} />, label: titleOf(chat), hint: "Chat", run: () => go(href.chat(chat.id)) }));
  const current = answer?.query === needle ? answer : null;
  const results = current?.tasks ?? [];
  const found: Entry[] =
    needle === ""
      ? [...commands, ...[...state.tasks].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6).map((one) => task(one, "Recent"))]
      : [
          ...results.filter((one) => !closed(one.task.status)).map((one) => task(one.task, "Tasks", one)),
          ...results.filter((one) => closed(one.task.status)).map((one) => task(one.task, "Closed", one)),
          ...[...commands, ...chats].filter((entry) => String(entry.label).toLowerCase().includes(needle.toLowerCase())),
        ];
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
        maxLength={200}
        onChange={(event) => {
          setQuery(event.target.value);
          setCursor(0);
          setOffset(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") setCursor(Math.min(found.length - 1, cursor + 1));
          else if (event.key === "ArrowUp") setCursor(Math.max(0, cursor - 1));
          else if (event.key === "Enter") choose(found[cursor]);
          else return;
          event.preventDefault();
        }}
        aria-label="Search tasks and commands"
        placeholder="Search tasks and commands"
        className={`${SEARCH_FIELD} pl-3`}
      />
      <ul className="mt-2">
        {found.map((entry, index) => (
          <li key={entry.id}>
            {entry.group !== null && entry.group !== found[index - 1]?.group && <p className={MENU_HEADING}>{entry.group}</p>}
            <button type="button" onClick={() => choose(entry)} className={`${menuRow("center")} ${index === cursor ? "bg-raised" : "hover:bg-raised"}`}>
              {entry.lead}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{entry.label}</span>
                {entry.excerpt !== undefined && <span className="line-clamp-2 text-2xs text-muted wrap-anywhere">{entry.excerpt}</span>}
              </span>
              <span className="shrink-0 text-2xs text-faint">{entry.hint}</span>
            </button>
          </li>
        ))}
      </ul>
      {needle !== "" && current === null && (
        <p role="status" className="flex items-center justify-center gap-2 py-4 text-sm text-muted">
          <Spinner /> Searching…
        </p>
      )}
      {current?.error != null && <p role="alert" className="py-4 text-center text-sm text-danger">{current.error}</p>}
      {current !== null && current.error === null && found.length === 0 && <p className="py-4 text-center text-sm text-muted">Nothing matches.</p>}
      {current?.more === true && (
        <Button size="sm" tone="ghost" onClick={() => setOffset(results.length)}>
          Show more
        </Button>
      )}
      <p className="mt-3 text-2xs text-faint">Arrows to move, Enter to open, Escape to close.</p>
    </Modal>
  );
}
