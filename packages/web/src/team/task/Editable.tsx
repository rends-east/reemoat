import { Button as KitButton, Inline, Stack, Text, GrowArea } from "@reemoat/ui";
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from "react";
import { VERBATIM_FIELD } from "../../ui/composing";
import { taskBox, toggled } from "../docs/model";
import { Written, type Pictures } from "../editor/Written";
import type { TextNow, TextSaved } from "../texts";

const SAVE_AFTER_MS = 1500;

const taskLines = (value: string): number[] => {
  let fence = false;
  return value.split("\n").flatMap((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    return !fence && taskBox(value, index + 1) !== null ? [index + 1] : [];
  });
};

export function Editable({
  value,
  label,
  placeholder,
  title = false,
  draw,
  readOnly = false,
  revision,
  pictures,
  onSave,
}: {
  value: string;
  label: string;
  placeholder: string;
  title?: boolean;
  draw?: (text: string) => string;
  readOnly?: boolean;
  revision?: number;
  pictures?: Pictures;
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
  const tried = useRef<string | null>(null);
  const stored = useRef(value);
  stored.current = value;
  const shown = draw === undefined ? value : draw(value);

  const send = async (next: string): Promise<void> => {
    const saved = await save.current(title ? next.trim() : next, base.current);
    if (saved === undefined) return;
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
    return value === "" ? null : <Written value={value} shown={shown} label={label} placeholder={placeholder} editing={false} readOnly onStart={() => {}} onChange={() => {}} onLeave={() => {}} />;
  }

  const words = draft ?? value;
  const change = (next: string): void => {
    if (latest.current === null) base.current = revision;
    setDraft(next);
  };
  const typing = {
    value: words,
    "aria-label": label,
    placeholder,
    onChange: (event: ChangeEvent<HTMLTextAreaElement>) => change(event.target.value),
    onBlur: () => commit(),
    onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.currentTarget.blur();
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        latest.current = null;
        setDraft(null);
        setFailed(false);
        event.currentTarget.blur();
      }
    },
  };
  const tick = (index: number): void => {
    const line = taskLines(value)[index];
    if (line === undefined || latest.current !== null) return;
    base.current = revision;
    void send(toggled(value, line));
  };

  return (
    <Stack gap="2xs">
      {title ? (
        <div className="-ml-2">
          <GrowArea {...VERBATIM_FIELD} {...typing} look="title" maxLength={500} ref={field} />
        </div>
      ) : (
        <div>
          <Written
            value={words}
            shown={draft === null ? shown : words}
            label={label}
            placeholder={placeholder}
            editing={editing || draft !== null}
            pictures={pictures}
            enter
            onStart={() => setEditing(true)}
            onChange={change}
            onLeave={() => {
              setEditing(false);
              commit();
            }}
            onTick={tick}
            onEscape={() => (document.activeElement as HTMLElement | null)?.blur()}
          />
        </div>
      )}
      {theirs !== null ? (
        <div role="alert" className="mt-1 rounded-md bg-plate px-3 py-2">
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
