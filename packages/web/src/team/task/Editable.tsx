import { Pencil } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, IconButton } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Markdown } from "../../ui/Markdown";
import type { TextNow, TextSaved } from "../texts";

const SAVE_AFTER_MS = 1500;

/** Edited in place: the title on leaving the field, the description once typing pauses. */
export function Editable({
  value,
  label,
  placeholder,
  title = false,
  readOnly = false,
  revision,
  onSave,
}: {
  value: string;
  label: string;
  placeholder: string;
  title?: boolean;
  readOnly?: boolean;
  /** Of the words as they are now; the one typing began over goes with the save. */
  revision?: number;
  onSave: (next: string, base: number | undefined) => Promise<TextSaved | null | void>;
}): ReactNode {
  const [draft, setDraft] = useState<string | null>(null);
  const [theirs, setTheirs] = useState<TextNow | null>(null);
  const save = useRef(onSave);
  save.current = onSave;
  const [editing, setEditing] = useState(false);
  const latest = useRef(draft);
  latest.current = draft;
  const base = useRef(revision);
  const refused = useRef(false);

  const send = async (next: string): Promise<void> => {
    const saved = await save.current(title ? next.trim() : next, base.current);
    if (saved === null || saved === undefined) return;
    if ("revision" in saved) {
      base.current = saved.revision;
      return;
    }
    refused.current = true;
    setTheirs(saved.conflict);
    setDraft((typed) => typed ?? next);
  };

  const commit = (): void => {
    const next = latest.current;
    if (next === null || refused.current) return;
    if (title && next.trim() === "") return setDraft(null);
    latest.current = null;
    setDraft(null);
    if (next !== value) void send(next);
  };

  const settle = (keep: boolean): void => {
    const mine = latest.current;
    refused.current = false;
    base.current = theirs?.textRevision;
    setTheirs(null);
    latest.current = null;
    setDraft(null);
    if (keep && mine !== null) void send(mine);
  };

  useEffect(() => {
    if (title || draft === null || theirs !== null) return;
    const timer = window.setTimeout(() => {
      if (latest.current !== null && latest.current !== value) void send(latest.current);
    }, SAVE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [draft, title, value, theirs]);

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
        onChange={(event) => {
          if (latest.current === null) base.current = revision;
          setDraft(event.target.value);
        }}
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
      {theirs !== null ? (
        <div role="alert" className="mt-1 rounded-md border border-edge-strong px-3 py-2">
          <p className="text-sm font-medium">{label} changed by somebody meanwhile</p>
          <dl className="mt-1 grid gap-2 sm:grid-cols-2">
            {[
              ["Theirs", title ? theirs.title : theirs.description],
              ["Yours", draft ?? ""],
            ].map(([who, words]) => (
              <div key={who} className="min-w-0 rounded-md bg-raised px-2 py-1">
                <dt className="text-2xs text-muted">{who}</dt>
                <dd className="max-h-40 overflow-y-auto text-sm whitespace-pre-wrap wrap-anywhere">{words === "" ? "(empty)" : words}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" tone="primary" onClick={() => settle(true)}>Save mine</Button>
            <Button size="sm" onClick={() => settle(false)}>Take theirs</Button>
          </div>
        </div>
      ) : (
        !title &&
        draft !== null &&
        draft !== value && (
          <div className="mt-1 flex items-center gap-2 text-xs text-muted">
            Not saved yet
            <Button size="sm" tone="ghost" onClick={commit}>Save now</Button>
            <Button size="sm" tone="ghost" onClick={() => setDraft(null)}>Discard</Button>
          </div>
        )
      )}
    </div>
  );
}
