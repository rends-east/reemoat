import { ArrowDown, ArrowUp, Check } from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { Icon } from "./Icon.js";
import { IconButton } from "./IconButton.js";
import { Button } from "./Button.js";
import { Chevron } from "./Chevron.js";
import { CloseGlyph } from "./glyphs.js";
import { Tabs } from "./Tabs.js";
import { tapPad } from "./tapGrow.js";

const CARD = "@container w-full min-w-0 rounded-lg border border-edge bg-surface contrast-more:border-edge-strong";
const INNER = "flex min-w-0 flex-col [--reach:0.5rem] [--side:1rem] @min-[600px]:[--reach:0.75rem] @min-[600px]:[--side:1.25rem]";
const REACH = "px-(--reach)";

export function AskedCard({ id, label, onKeys, tabs, note, main, children }: {
  id: string;
  label: string;
  onKeys?: (event: KeyboardEvent<HTMLElement>) => void;
  tabs?: ReactNode;
  note?: ReactNode;
  main?: { label: string; finish: boolean; disabled: boolean; busy: boolean; onPress: () => void };
  children: ReactNode;
}): ReactNode {
  return (
    <section data-ring="" data-asked={id} aria-label={label} tabIndex={-1} onKeyDown={onKeys} className={CARD}>
      <div className={INNER}>
        {tabs}
        <div className={`flex min-w-0 flex-col pt-4 pb-4 [[data-head-tabs]+&]:pt-0 ${REACH}`}>
          <div className="flex min-w-0 flex-col gap-4">{children}</div>
          {note !== undefined && (
            <div className="min-w-0 px-2">
              <label className="flex min-w-0 cursor-text flex-col border-t border-edge py-2 [@media(pointer:coarse)]:py-4">{note}</label>
            </div>
          )}
          {main !== undefined && (
            <div className="flex min-w-0 flex-col px-2 pt-4">
              <Button wide kind={main.finish ? "finish" : "primary"} busy={main.busy} disabled={main.disabled} onClick={main.onPress}>
                {main.label}
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export interface Dismiss {
  label: string;
  onPress: () => void;
}

const cross = (dismiss: Dismiss): ReactNode => <IconButton icon={CloseGlyph} label={dismiss.label} size="sm" onClick={dismiss.onPress} />;

export function AskedTabs({ label, items, at, onGo, dismiss }: {
  label: string;
  items: readonly { id: string; answered: boolean }[];
  at: number;
  onGo: (index: number) => void;
  dismiss?: Dismiss;
}): ReactNode {
  return (
    <div data-head-tabs="" className="flex h-11 min-w-0 shrink-0 items-stretch gap-2 border-b border-edge pr-(--reach) pl-(--side) [@media(pointer:coarse)]:h-12">
      <div className="min-w-0 flex-1">
        <Tabs
          bare
          label={label}
          items={items.map((item, index) => ({
            value: item.id,
            label: `Question ${index + 1}`,
            ...(item.answered && {
              lead: (
                <span className="flex shrink-0 text-muted">
                  <Icon as={Check} size={14} />
                  <span className="sr-only">answered</span>
                </span>
              ),
            }),
          }))}
          value={items[at]?.id ?? ""}
          onChange={(value) => onGo(items.findIndex((item) => item.id === value))}
        />
      </div>
      {dismiss !== undefined && <span className="flex shrink-0 items-center">{cross(dismiss)}</span>}
    </div>
  );
}

export function AskedHead({ dismiss, children }: { dismiss?: Dismiss; children: ReactNode }): ReactNode {
  return (
    <div className={`flex min-w-0 items-start gap-2 pl-2 ${dismiss === undefined ? "pr-2" : ""}`}>
      <div className="min-w-0 flex-1">{children}</div>
      {dismiss !== undefined && <span className="flex h-5 shrink-0 items-center">{cross(dismiss)}</span>}
    </div>
  );
}

const ROW = "relative flex min-w-0 items-start gap-2 rounded-md px-2 py-2 text-left text-sm after:pointer-events-none after:absolute after:inset-x-2 after:bottom-0 after:h-px after:bg-edge last:after:hidden [@media(pointer:coarse)]:py-4";
const PICK = `tap cursor-pointer ${ROW} [@media(hover:hover)]:hover:bg-hover`;

export interface AnswerRow {
  id: string;
  label: string;
  description?: string | null;
  word?: string;
}

function Said({ row, strong }: { row: AnswerRow; strong: boolean }): ReactNode {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className={`wrap-anywhere ${strong ? "font-medium" : ""}`}>
        {row.label}
        {row.word !== undefined && <span data-asked-small="" className="pl-2 text-2xs font-normal whitespace-nowrap text-muted">{row.word}</span>}
      </span>
      {row.description != null && <span data-asked-small="" className="text-xs font-normal text-muted wrap-anywhere">{row.description}</span>}
    </span>
  );
}

function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
  if (step === 0 || (event.target as HTMLElement).dataset["answer"] === undefined) return;
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-answer]")];
  const next = all[(all.indexOf(event.target as HTMLElement) + step + all.length) % all.length];
  event.preventDefault();
  next?.focus();
}

export function AnswerRows({ label, multiple, rows, chosen, onPress, other }: {
  label: string;
  multiple: boolean;
  rows: readonly AnswerRow[];
  chosen: readonly string[];
  onPress?: (id: string) => void;
  other?: { label: string; on: boolean; onPress: () => void; field: ReactNode };
}): ReactNode {
  if (onPress === undefined) {
    return (
      <ul data-asked-rows="" aria-label={label} className="flex min-w-0 flex-col">
        {rows.map((row) => {
          const on = chosen.includes(row.id);
          return (
            <li key={row.id} className={`${ROW} ${on ? "text-fg" : "text-muted"}`}>
              <Said row={row} strong={on} />
              {on && (
                <span data-asked-line="" className="flex h-5 shrink-0 items-center">
                  <Icon as={Check} size={16} />
                  <span className="sr-only">chosen</span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    );
  }
  const role = multiple ? "checkbox" : "radio";
  const mark = (on: boolean): ReactNode => (
    <span data-asked-line="" aria-hidden="true" className="flex h-5 shrink-0 items-center">
      <span data-mark="" className={`flex size-4 items-center justify-center border ${multiple ? "rounded-box" : "rounded-full"} ${on ? "border-brand bg-brand text-on-brand" : "border-edge-strong"}`}>
        {on && (multiple ? <Check size={12} strokeWidth={3} aria-hidden={true} /> : <span className="size-1.5 rounded-full bg-on-brand" />)}
      </span>
    </span>
  );
  return (
    <div data-asked-rows="" role={multiple ? "group" : "radiogroup"} aria-label={label} onKeyDown={moveFocus} className="flex min-w-0 flex-col">
      {rows.map((row) => {
        const on = chosen.includes(row.id);
        return (
          <button key={row.id} type="button" role={role} aria-checked={on} data-answer="" onClick={() => onPress(row.id)} className={PICK}>
            {mark(on)}
            <Said row={row} strong={on} />
          </button>
        );
      })}
      {other !== undefined &&
        (other.on ? (
          <div className={ROW}>
            <button type="button" role={role} aria-checked="true" aria-label={other.label} data-answer="" data-asked-line="" onClick={other.onPress} className={`tap relative flex h-5 shrink-0 cursor-pointer items-center ${tapPad(24, true)}`}>
              {mark(true)}
            </button>
            <div data-asked-line="" className="flex h-5 min-w-0 flex-1 items-center">{other.field}</div>
          </div>
        ) : (
          <button type="button" role={role} aria-checked="false" data-answer="" onClick={other.onPress} className={PICK}>
            {mark(false)}
            <span className="min-w-0 flex-1">{other.label}…</span>
          </button>
        ))}
    </div>
  );
}

export function AnswerDone({ id, label, rows, said, open, onToggle, children }: {
  id: string;
  label: string;
  rows: readonly { id: string; title: string; chosen: string | null }[];
  said: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}): ReactNode {
  return (
    <section data-ring="" data-asked={id} aria-label={label} tabIndex={-1} className={CARD}>
      <div className={INNER}>
        <button type="button" aria-expanded={open} onClick={onToggle} className="tap flex min-w-0 cursor-pointer flex-col gap-4 rounded-lg px-(--side) py-4 text-left">
          {rows.map((row) => (
            <span key={row.id} className="flex min-w-0 flex-col">
              <span data-asked-said="" className="text-sm text-muted wrap-anywhere">{row.title}</span>
              {row.chosen !== null && <span data-asked-said="" className="text-sm whitespace-pre-line wrap-anywhere">{row.chosen}</span>}
            </span>
          ))}
          <span className="flex min-w-0 items-center gap-1 text-xs text-muted">
            <span role="status" className="min-w-0 wrap-anywhere">{said}</span>
            <Chevron open={open} />
          </span>
        </button>
        {open && (
          <div className={`min-w-0 ${REACH}`}>
            <div className="min-w-0 px-2">
              <div className="border-t border-edge" />
            </div>
            <div className="flex min-w-0 flex-col gap-4 py-4">{children}</div>
          </div>
        )}
      </div>
    </section>
  );
}

export function SeekPill({ label, up, onPress }: { label: string; up: boolean; onPress: () => void }): ReactNode {
  return (
    <button type="button" onClick={onPress} className={`tap press pointer-events-auto relative flex h-9 items-center gap-1 rounded-capsule bg-thumb px-4 text-xs font-semibold text-fg shadow-lg contrast-more:border contrast-more:border-edge-strong hover:wash-hover ${tapPad(36)}`}>
      {label}
      <Icon as={up ? ArrowUp : ArrowDown} size={14} />
    </button>
  );
}

export function PillLine({ over = false, children }: { over?: boolean; children: ReactNode }): ReactNode {
  return (
    <div className={`pointer-events-none absolute ${over ? "left-0 right-[var(--bar,0px)]" : "inset-x-0"} bottom-full z-10 flex justify-center`}>
      <span className="flex pb-4">{children}</span>
    </div>
  );
}
