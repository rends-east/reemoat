import { Button as KitButton } from "@reemoat/ui";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { IconButton } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Markdown } from "../../ui/Markdown";
import type { TextNow, TextSaved } from "../texts";

const SAVE_AFTER_MS = 1500;
/** The one box the description is read and edited in, so that the first line stays where it was. */
const PROSE = "-mx-2 block w-[calc(100%+1rem)] rounded-md px-2 py-1 text-base wrap-anywhere";

function scroller(node: HTMLElement): HTMLElement | null {
  for (let up = node.parentElement; up !== null; up = up.parentElement) if (/(auto|scroll)/.test(getComputedStyle(up).overflowY)) return up;
  return null;
}

function fit(node: HTMLTextAreaElement): void {
  const holder = scroller(node);
  const kept = holder?.scrollTop ?? 0;
  node.style.height = "auto";
  node.style.height = `${node.scrollHeight}px`;
  if (holder !== null) holder.scrollTop = kept;
}

/** Where in the raw words a press on the drawn ones fell, when the text around it says so; else null. */
function caretFor(value: string, x: number, y: number): number | null {
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null };
  const hit = doc.caretPositionFromPoint?.(x, y) ?? ((range) => (range === null || range === undefined ? null : { offsetNode: range.startContainer, offset: range.startOffset }))(doc.caretRangeFromPoint?.(x, y));
  if (hit === null || hit === undefined || hit.offsetNode.nodeType !== Node.TEXT_NODE) return null;
  const text = hit.offsetNode.textContent ?? "";
  const from = Math.max(0, hit.offset - 10);
  const around = text.slice(from, hit.offset + 10);
  const at = value.indexOf(around);
  return around.length < 6 || at < 0 || at !== value.lastIndexOf(around) ? null : at + (hit.offset - from);
}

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
  const field = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const node = field.current;
    if (node !== null && !title) fit(node);
  }, [draft, value, editing, title]);
  useEffect(() => {
    if (title) return;
    const refit = (): void => {
      if (field.current !== null) fit(field.current);
    };
    window.addEventListener("resize", refit);
    return () => window.removeEventListener("resize", refit);
  }, [title]);
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const node = field.current;
    if (!editing || node === null || title) return;
    node.focus({ preventScroll: true });
    const at = Math.min(caret.current ?? 0, node.value.length);
    node.setSelectionRange(at, at);
    caret.current = null;
  }, [editing, title]);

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
      <div className={PROSE}>
        <Markdown text={value} finished />
      </div>
    );
  }

  if (!title && !editing && draft === null) {
    return (
      <div
        // A press on the words edits them; one on a link, or the end of a selection, does not.
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("a, button") || !(window.getSelection()?.isCollapsed ?? true)) return;
          caret.current = caretFor(value, event.clientX, event.clientY);
          setEditing(true);
        }}
        className={`${PROSE} group/prose relative hover:bg-raised`}
      >
        {value === "" ? <p className="text-faint">{placeholder}</p> : <Markdown text={value} finished />}
        <span className="absolute top-1 right-1 opacity-0 group-hover/prose:opacity-100 focus-within:opacity-100 [@media(pointer:coarse)]:hidden">
          <IconButton icon={Pencil} label={`Edit ${label.toLowerCase()}`} size="sm" onClick={() => setEditing(true)} />
        </span>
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
        ref={field}
        style={title ? { fontSize: "var(--text-xl)", lineHeight: "var(--text-xl--line-height)" } : undefined}
        className={
          title
            ? "-mx-2 block w-[calc(100%+1rem)] resize-none rounded-md border border-transparent bg-transparent px-2 py-1 text-xl font-semibold outline-none [field-sizing:content] hover:border-edge focus:border-edge-strong"
            : `${PROSE} resize-none overflow-hidden bg-raised leading-[inherit] outline-none`
        }
      />
      {theirs !== null ? (
        <div role="alert" className="mt-1 rounded-md px-3 py-2 bg-fill">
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
            <KitButton kind="secondary" flush="start" onClick={() => settle(true)}>Save mine</KitButton>
            <KitButton kind="quiet" onClick={() => settle(false)}>Take theirs</KitButton>
          </div>
        </div>
      ) : (
        !title &&
        draft !== null &&
        draft !== value && (
          <div className="mt-1 flex items-center gap-2 text-xs text-muted">
            Not saved yet
            <KitButton kind="secondary" onClick={commit}>Save now</KitButton>
            <KitButton kind="quiet" onClick={() => setDraft(null)}>Discard</KitButton>
          </div>
        )
      )}
    </div>
  );
}
