import { useState, type ReactNode } from "react";
import { menuRow, FIELD } from "../../ui/bits";
import { useApp } from "../context";
import { Modal } from "../parts";
import { marked } from "../ties";
import type { Task } from "../types";
import { findInTask, type Hit } from "./find";

export function FindDialog({ task, onClose, onTop }: { task: Task; onClose: () => void; onTop: () => void }): ReactNode {
  const { store, state } = useApp();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const comments = (state.talk.get(task.id) ?? []).flatMap((entry) => (entry.type === "comment" ? [entry.comment] : []));
  const hits = findInTask(query, task, comments);
  const at = Math.min(cursor, Math.max(0, hits.length - 1));
  const choose = (hit: Hit | undefined): void => {
    if (hit === undefined) return;
    onClose();
    if (hit.commentId === null) onTop();
    else store.box.look(task.id, hit.commentId);
  };
  return (
    <Modal title="Find in this task" onClose={onClose}>
      <input
        autoFocus
        value={query}
        maxLength={200}
        onChange={(event) => {
          setQuery(event.target.value);
          setCursor(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") setCursor(Math.min(hits.length - 1, at + 1));
          else if (event.key === "ArrowUp") setCursor(Math.max(0, at - 1));
          else if (event.key === "Enter") choose(hits[at]);
          else return;
          event.preventDefault();
        }}
        aria-label="Find in the text and comments"
        placeholder="Find in the text and comments"
        className={`w-full ${FIELD}`}
      />
      <ul className="mt-2">
        {hits.map((hit, index) => (
          <li key={hit.commentId ?? hit.where}>
            <button type="button" onClick={() => choose(hit)} className={`${menuRow("center")} ${index === at ? "bg-hover" : "hover:bg-hover"}`}>
              <span className="min-w-0 flex-1 wrap-anywhere" data-note="">
                {marked(hit.excerpt, query.trim()).map((part, piece) => (part.hit ? <mark key={piece} className="rounded-sm bg-raised font-semibold text-fg">{part.text}</mark> : part.text))}
              </span>
              <span className="shrink-0 text-2xs text-faint">{hit.where}</span>
            </button>
          </li>
        ))}
      </ul>
      {query.trim() !== "" && hits.length === 0 && <p className="py-4 text-center text-sm text-muted">Nothing matches.</p>}
    </Modal>
  );
}
