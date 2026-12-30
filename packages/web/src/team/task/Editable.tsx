import { Button as KitButton, Inline, ProseArea, ProseBox, ProseRead, Stack, Text, GrowArea } from "@reemoat/ui";
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { IconButton } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Markdown } from "../../ui/Markdown";
import type { TextNow, TextSaved } from "../texts";

const SAVE_AFTER_MS = 1500;
/** The description's box stands 8 out on each side, so that its words stand under the title's. */
const BOX = "-ml-2 w-[calc(100%+0.5rem)]";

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
  draw,
  readOnly = false,
  revision,
  onSave,
}: {
  value: string;
  label: string;
  placeholder: string;
  title?: boolean;
  /** How the words are written out before they are drawn: links, mentions. */
  draw?: (text: string) => string;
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
  const [failed, setFailed] = useState(false);
  // What last failed is not sent again by the pause alone.
  const tried = useRef<string | null>(null);
  const stored = useRef(value);
  stored.current = value;
  const caret = useRef<number | null>(null);
  const read = useRef<HTMLDivElement | null>(null);
  // The drawn words' height when editing began: the box never stands lower than it.
  const drawn = useRef(0);
  const pressing = useRef(false);
  const leaving = useRef<(() => void) | null>(null);
  const begin = (): void => {
    drawn.current = read.current?.getBoundingClientRect().height ?? 0;
    setEditing(true);
  };
  const shown = draw === undefined ? value : draw(value);
  useEffect(() => {
    if (!editing) return undefined;
    const down = (): void => void (pressing.current = true);
    const up = (): void => void (pressing.current = false);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, [editing]);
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
    if (saved === undefined) return;
    // Nothing typed is lost to a failure: the words go back into the field, with a way to try again.
    if (saved === null) {
      tried.current = next;
      setFailed(true);
      setDraft((typed) => typed ?? next);
      return;
    }
    setFailed(false);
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

  // The box keeps its height until the press that took the focus has ended, so that it lands where it was aimed.
  const leave = (): void => {
    const done = (): void => {
      leaving.current?.();
      leaving.current = null;
      setEditing(false);
      finish.current();
    };
    let timer: number | undefined;
    const later = (): void => void (timer = window.setTimeout(done, 0));
    if (pressing.current) window.addEventListener("pointerup", later, { capture: true, once: true });
    else timer = window.setTimeout(done, 300);
    leaving.current = () => {
      window.removeEventListener("pointerup", later, true);
      window.clearTimeout(timer);
    };
  };
  const finish = useRef(commit);
  finish.current = commit;
  useEffect(() => () => leaving.current?.(), []);

  // A page left while typing raises no blur, so what stands in the field is sent from here.
  useEffect(
    () => () => {
      const next = latest.current;
      if (next !== null && !refused.current && next !== stored.current && !(title && next.trim() === "")) void save.current(title ? next.trim() : next, base.current);
    },
    [title],
  );

  useEffect(() => {
    if (title || draft === null || theirs !== null) return;
    const timer = window.setTimeout(() => {
      if (latest.current !== null && latest.current !== value && latest.current !== tried.current) void send(latest.current);
    }, SAVE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [draft, title, value, theirs]);

  if (readOnly) {
    if (title) return <h1 className="py-1 text-xl font-semibold wrap-anywhere">{value}</h1>;
    return value === "" ? null : (
      <div className={BOX}>
        <ProseRead>
          <Markdown text={shown} finished breaks />
        </ProseRead>
      </div>
    );
  }

  if (!title && !editing && draft === null) {
    return (
      <div ref={read} className={`${BOX} group/prose relative`}>
        <ProseRead
          // A press on the words edits them; one on a link, or the end of a selection, does not.
          onClick={(event) => {
            if ((event.target as HTMLElement).closest("a, button") || !(window.getSelection()?.isCollapsed ?? true)) return;
            caret.current = caretFor(value, event.clientX, event.clientY);
            begin();
          }}
        >
          {value === "" ? <p className="text-faint">{placeholder}</p> : <Markdown text={shown} finished breaks />}
        </ProseRead>
        <span className="absolute top-1 right-1 opacity-0 group-hover/prose:opacity-100 focus-within:opacity-100 [@media(pointer:coarse)]:hidden">
          <IconButton icon={Pencil} label={`Edit ${label.toLowerCase()}`} size="sm" onClick={begin} />
        </span>
      </div>
    );
  }

  const words = draft ?? value;
  const typing = {
    value: words,
    "aria-label": label,
    placeholder,
    onChange: (event: ChangeEvent<HTMLTextAreaElement>) => {
      if (latest.current === null) base.current = revision;
      setDraft(event.target.value);
    },
    onFocus: () => {
      leaving.current?.();
      leaving.current = null;
    },
    onBlur: () => (title ? commit() : leave()),
    onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (title && event.key === "Enter") {
        event.preventDefault();
        event.currentTarget.blur();
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        // A title is put back as it was; a description is kept and saved by leaving.
        if (title) {
          latest.current = null;
          setDraft(null);
          setFailed(false);
        }
        event.currentTarget.blur();
      }
    },
  };

  return (
    <Stack gap="2xs">
      {title ? (
        <div className="-ml-2">
          <GrowArea {...VERBATIM_FIELD} {...typing} look="title" maxLength={500} ref={field} />
        </div>
      ) : (
        <div className={BOX}>
          <ProseBox text={words} from={drawn.current}>
            <ProseArea {...VERBATIM_FIELD} {...typing} ref={field} />
          </ProseBox>
        </div>
      )}
      {theirs !== null ? (
        <div role="alert" className="mt-1 rounded-md px-3 py-2 bg-fill">
          <p className="text-sm font-medium">{label} changed by somebody meanwhile</p>
          <dl className="mt-1 grid gap-2 sm:grid-cols-2">
            {[
              ["Theirs", title ? theirs.title : theirs.description],
              ["Yours", draft ?? ""],
            ].map(([who, said]) => (
              <div key={who} className="min-w-0 rounded-md bg-raised px-2 py-1">
                <dt className="text-2xs text-muted">{who}</dt>
                <dd className="max-h-40 overflow-y-auto text-sm whitespace-pre-wrap wrap-anywhere">{said === "" ? "(empty)" : said}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-2 flex flex-wrap gap-2">
            <KitButton kind="secondary" flush="start" onClick={() => settle(true)}>Save mine</KitButton>
            <KitButton kind="quiet" onClick={() => settle(false)}>Take theirs</KitButton>
          </div>
        </div>
      ) : (
        failed &&
        draft !== null && (
          <div role="alert">
            <Inline gap="xs" controls="sm">
              <Text role="small" tone="muted">Not saved</Text>
              <KitButton kind="secondary" size="sm" onClick={commit}>Try again</KitButton>
              <KitButton
                kind="quiet"
                size="sm"
                onClick={() => {
                  setFailed(false);
                  setDraft(null);
                }}
              >
                Discard
              </KitButton>
            </Inline>
          </div>
        )
      )}
    </Stack>
  );
}
