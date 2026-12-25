import { Pencil } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, IconButton } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Markdown } from "../../ui/Markdown";

const SAVE_AFTER_MS = 1500;

/** Edited in place: the title on leaving the field, the description once typing pauses. */
export function Editable({
  value,
  label,
  placeholder,
  title = false,
  readOnly = false,
  onSave,
}: {
  value: string;
  label: string;
  placeholder: string;
  title?: boolean;
  readOnly?: boolean;
  onSave: (next: string) => Promise<void>;
}): ReactNode {
  const [draft, setDraft] = useState<string | null>(null);
  const save = useRef(onSave);
  save.current = onSave;
  const [editing, setEditing] = useState(false);
  const latest = useRef(draft);
  latest.current = draft;

  const commit = (): void => {
    const next = latest.current;
    if (next === null) return;
    if (title && next.trim() === "") return setDraft(null);
    latest.current = null;
    setDraft(null);
    if (next !== value) void save.current(title ? next.trim() : next);
  };

  useEffect(() => {
    if (title || draft === null) return;
    const timer = window.setTimeout(() => {
      if (latest.current !== null && latest.current !== value) void save.current(latest.current);
    }, SAVE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [draft, title, value]);

  if (readOnly) {
    if (title) return <h1 className="py-1 text-xl font-semibold wrap-anywhere">{value}</h1>;
    return value === "" ? null : (
      <div className="py-1 text-base wrap-anywhere">
        <Markdown text={value} finished />
      </div>
    );
  }

  if (!title && !editing && draft === null && value !== "") {
    return (
      <div className="-mx-2 flex items-start gap-1 rounded-md border border-transparent px-2 py-1 hover:border-edge">
        <div
          // A press on the words edits them; one on a link, or the end of a selection, does not.
          onClick={(event) => {
            if (!(event.target as HTMLElement).closest("a, button") && (window.getSelection()?.isCollapsed ?? true)) setEditing(true);
          }}
          className="min-w-0 flex-1 text-base wrap-anywhere"
        >
          <Markdown text={value} finished />
        </div>
        <IconButton icon={Pencil} label={`Edit ${label.toLowerCase()}`} size="nav" onClick={() => setEditing(true)} />
      </div>
    );
  }

  return (
    <div>
      <textarea
        {...VERBATIM_FIELD}
        rows={1}
        maxLength={title ? 500 : undefined}
        value={draft ?? value}
        aria-label={label}
        placeholder={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        autoFocus={editing}
        onBlur={() => {
          setEditing(false);
          commit();
        }}
        onKeyDown={(event) => {
          if (title && event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
        className={`-mx-2 block w-[calc(100%+1rem)] resize-none rounded-md border border-transparent bg-transparent px-2 py-1 outline-none [field-sizing:content] hover:border-edge focus:border-edge-strong ${
          title ? "text-xl font-semibold" : "min-h-16 text-base"
        }`}
      />
      {!title && draft !== null && draft !== value && (
        <div className="mt-1 flex items-center gap-2 text-xs text-muted">
          Not saved yet
          <Button size="sm" tone="ghost" onClick={commit}>Save now</Button>
          <Button size="sm" tone="ghost" onClick={() => setDraft(null)}>Discard</Button>
        </div>
      )}
    </div>
  );
}
