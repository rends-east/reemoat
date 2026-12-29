import { ArrowDown, ArrowUp, Check, X } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "./Icon.js";
import { IconButton } from "./IconButton.js";
import { Button } from "./Button.js";
import { Kbd } from "./Kbd.js";
import { tapPad } from "./tapGrow.js";

/** The card of something asked: bands parted by hairlines, and its own keys, since it can take the focus. */
export function AskedCard({ id, label, onKeys, children }: { id: string; label: string; onKeys?: (event: KeyboardEvent<HTMLElement>) => void; children: ReactNode }): ReactNode {
  return (
    <section data-asked={id} aria-label={label} tabIndex={-1} onKeyDown={onKeys} className="flex min-w-0 flex-col divide-y divide-edge overflow-hidden rounded-sheet [--field:var(--color-surface)] focus-visible:outline-2 focus-visible:outline-focus contrast-more:border contrast-more:border-edge-strong">
      {children}
    </section>
  );
}

export interface Dismiss {
  label: string;
  onPress: () => void;
}

const cross = (dismiss: Dismiss): ReactNode => <IconButton icon={X} label={dismiss.label} size="compact" onClick={dismiss.onPress} />;

/** One tab a question, any of them pressed in any order; an answered one has a check for its number. The cross stays outside what scrolls. */
export function AskedTabs({ label, items, at, onGo, dismiss }: {
  label: string;
  items: readonly { id: string; title: string; answered: boolean }[];
  at: number;
  onGo: (index: number) => void;
  dismiss?: Dismiss;
}): ReactNode {
  const list = useRef<HTMLDivElement | null>(null);
  // Only the row of tabs moves: scrollIntoView would take the page with it.
  useEffect(() => {
    const box = list.current;
    const tab = box?.querySelectorAll<HTMLElement>('[role="tab"]')[at];
    if (box !== null && tab !== undefined) box.scrollLeft = tab.offsetLeft - (box.clientWidth - tab.offsetWidth) / 2;
  }, [at]);
  // The row melts at an end it runs past.
  useEffect(() => {
    const box = list.current;
    if (box === null) return;
    const melt = (): void => {
      const start = box.scrollLeft > 1 ? "transparent, #000 20px" : "#000";
      const end = box.scrollLeft + box.clientWidth < box.scrollWidth - 1 ? "#000 calc(100% - 20px), transparent" : "#000";
      box.style.maskImage = `linear-gradient(to right, ${start}, ${end})`;
    };
    melt();
    const resize = new ResizeObserver(melt);
    resize.observe(box);
    box.addEventListener("scroll", melt, { passive: true });
    return () => {
      resize.disconnect();
      box.removeEventListener("scroll", melt);
    };
  }, [items.length]);
  const move = (event: KeyboardEvent<HTMLElement>): void => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    const next = (at + step + items.length) % items.length;
    event.preventDefault();
    onGo(next);
    list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div className="flex min-w-0 items-center gap-2 bg-fill px-2 py-2 [@media(pointer:coarse)]:py-1">
      <div ref={list} role="tablist" aria-label={label} onKeyDown={move} className="relative flex min-w-0 flex-1 gap-1 overflow-x-auto no-scrollbar">
        {items.map((item, index) => {
          const open = index === at;
          return (
            <button key={item.id} type="button" role="tab" aria-selected={open} tabIndex={open ? 0 : -1} title={item.title} onClick={() => onGo(index)} className="tap press no-focus-ring group/tab flex h-8 max-w-52 min-w-28 flex-1 basis-0 cursor-pointer items-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus [@media(pointer:coarse)]:h-11">
              <span className={`flex h-8 w-full min-w-0 items-center justify-center gap-2 rounded-capsule px-2 text-xs ${open ? "bg-fill font-semibold text-fg" : "font-medium text-muted [@media(hover:hover)]:group-hover/tab:bg-fill"}`}>
                {item.answered ? (
                  <span className="flex shrink-0 text-label-green">
                    <Icon as={Check} size={14} />
                    <span className="sr-only">answered</span>
                  </span>
                ) : (
                  <span className="shrink-0 tabular-nums">{index + 1}</span>
                )}
                <span className="min-w-0 truncate">{item.title}</span>
              </span>
            </button>
          );
        })}
      </div>
      {dismiss !== undefined && <span className="flex shrink-0">{cross(dismiss)}</span>}
    </div>
  );
}

/** The question's own band. `head` is what comes first; the cross, where there are no tabs, stands at its first line. */
export function AskedBody({ head, dismiss, children }: { head?: ReactNode; dismiss?: Dismiss; children: ReactNode }): ReactNode {
  return (
    <div className="flex min-w-0 flex-col gap-4 bg-fill px-2 py-4">
      {(head !== undefined || dismiss !== undefined) && (
        <div className="flex min-w-0 items-start gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-4">{head}</div>
          {dismiss !== undefined && <span className="flex h-5 shrink-0 items-center">{cross(dismiss)}</span>}
        </div>
      )}
      {children}
    </div>
  );
}

/** Words of the band, on one left edge with the marks of the rows under them. */
export function AskedText({ children }: { children: ReactNode }): ReactNode {
  return <div className="min-w-0 px-2">{children}</div>;
}

/** The note's band, on a ground of its own: it is about the whole card. */
export function AskedNote({ children }: { children: ReactNode }): ReactNode {
  return <div className="min-w-0 bg-fill-press px-4 py-4">{children}</div>;
}

/** `Back` as words, and one button that keeps its place and width whatever it says; `quiet` is grey, else it is the main act. */
export function AskedFoot({ back, main }: { back?: () => void; main: { label: string; quiet: boolean; disabled?: boolean; busy?: boolean; onPress: () => void } }): ReactNode {
  return (
    <div className="flex min-w-0 items-center justify-end gap-2 bg-fill px-4 py-2">
      {back !== undefined && <Button size="md" kind="quiet" onClick={back}>Back</Button>}
      {/* The grey of a skip is the wrapper's: a quiet button has no ground of its own. */}
      <span className={`flex w-28 shrink-0 flex-col rounded-capsule ${main.quiet ? "bg-fill" : ""}`}>
        <Button size="md" kind={main.quiet ? "quiet" : "primary"} busy={main.busy ?? false} disabled={main.disabled ?? false} onClick={main.onPress}>
          {main.label}
        </Button>
      </span>
    </div>
  );
}

export interface AnswerRow {
  id: string;
  label: string;
  description?: string | null;
  /** A small word after the label. */
  word?: string;
}

const ROW = "flex w-full min-w-0 items-start gap-2 py-2 text-left text-sm [@media(pointer:coarse)]:py-4";
const PICK = "tap group/row flex w-full min-w-0 cursor-pointer items-start gap-2 rounded-lg px-2 py-2 text-left text-sm [@media(pointer:coarse)]:py-4";

function Said({ row, strong }: { row: AnswerRow; strong: boolean }): ReactNode {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1">
      <span className={`wrap-anywhere ${strong ? "font-medium" : ""}`}>
        {row.label}
        {row.word !== undefined && <span className="pl-2 text-2xs font-normal whitespace-nowrap text-muted">{row.word}</span>}
      </span>
      {row.description != null && <span className="text-xs font-normal text-muted wrap-anywhere">{row.description}</span>}
    </span>
  );
}

/** A circle where one is picked, a box where several are; arrows move between them. */
function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
  if (step === 0 || (event.target as HTMLElement).dataset["answer"] === undefined) return;
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-answer]")];
  const next = all[(all.indexOf(event.target as HTMLElement) + step + all.length) % all.length];
  event.preventDefault();
  next?.focus();
}

/** The choices of one question as rows. Without `onPress` they are only read, the chosen ones ticked. */
export function AnswerRows({ label, multiple, rows, chosen, onPress, other }: {
  label: string;
  multiple: boolean;
  rows: readonly AnswerRow[];
  chosen: readonly string[];
  onPress?: (id: string) => void;
  /** The last row, for words of one's own: pressed it turns into the field. */
  other?: { label: string; on: boolean; onPress: () => void; field: ReactNode };
}): ReactNode {
  if (onPress === undefined) {
    return (
      <ul aria-label={label} className="flex min-w-0 flex-col divide-y divide-edge">
        {rows.map((row) => {
          const on = chosen.includes(row.id);
          return (
            <li key={row.id} className={`${ROW} ${on ? "text-fg" : "text-muted"}`}>
              <span className="flex h-5 w-4 shrink-0 items-center">{on && <Icon as={Check} size={16} />}</span>
              <Said row={row} strong={on} />
              {on && <span className="sr-only">chosen</span>}
            </li>
          );
        })}
      </ul>
    );
  }
  const role = multiple ? "checkbox" : "radio";
  const mark = (on: boolean): ReactNode => (
    <span aria-hidden="true" className="flex h-5 shrink-0 items-center">
      <span className={`flex size-4 items-center justify-center border ${multiple ? "rounded-sm" : "rounded-full"} ${on ? "border-live bg-live text-surface" : "border-edge-strong"}`}>
        {on && (multiple ? <Icon as={Check} size={14} /> : <span className="size-1.5 rounded-full bg-surface" />)}
      </span>
    </span>
  );
  const ground = (on: boolean): string => (on ? "bg-live-soft" : "[@media(hover:hover)]:hover:bg-fill");
  return (
    <div role={multiple ? "group" : "radiogroup"} aria-label={label} onKeyDown={moveFocus} className="flex min-w-0 flex-col gap-1">
      {rows.map((row, index) => {
        const on = chosen.includes(row.id);
        return (
          <button key={row.id} type="button" role={role} aria-checked={on} data-answer="" onClick={() => onPress(row.id)} className={`${PICK} ${ground(on)}`}>
            {mark(on)}
            <Said row={row} strong={on} />
            {/* The number key that picks it, for a mouse. */}
            <span aria-hidden="true" className="invisible hidden shrink-0 group-hover/row:visible [@media(hover:hover)_and_(pointer:fine)]:flex">
              <Kbd>{index + 1}</Kbd>
            </span>
          </button>
        );
      })}
      {other !== undefined &&
        (other.on ? (
          <div className={`flex min-w-0 items-center gap-2 rounded-lg px-2 py-1 [@media(pointer:coarse)]:py-2 ${ground(true)} [--field:var(--color-surface)]`}>
            <button type="button" role={role} aria-checked="true" aria-label={other.label} data-answer="" onClick={other.onPress} className={`tap relative flex h-9 shrink-0 items-center ${tapPad(36)}`}>
              {mark(true)}
            </button>
            <div className="min-w-0 flex-1">{other.field}</div>
          </div>
        ) : (
          <button type="button" role={role} aria-checked="false" data-answer="" onClick={other.onPress} className={`${PICK} ${ground(false)}`}>
            {mark(false)}
            <span className="min-w-0 flex-1">{other.label}…</span>
          </button>
        ))}
    </div>
  );
}

/** What was asked, folded to one row a question; pressed, it unfolds what `children` holds. */
export function AnswerDone({ id, label, rows, said, open, onToggle, children }: {
  id: string;
  label: string;
  rows: readonly { id: string; title: string; chosen: string | null }[];
  /** Who closed it and when, or how. */
  said: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}): ReactNode {
  return (
    <section data-asked={id} aria-label={label} tabIndex={-1} className="flex min-w-0 flex-col rounded-sheet bg-fill [--field:var(--color-surface)] focus-visible:outline-2 focus-visible:outline-focus contrast-more:border contrast-more:border-edge-strong">
      <button type="button" aria-expanded={open} onClick={onToggle} className="tap flex min-w-0 flex-col gap-2 rounded-sheet p-4 text-left">
        {rows.map((row) => (
          <span key={row.id} className="flex min-w-0 flex-col">
            <span className="text-sm text-muted wrap-anywhere">{row.title}</span>
            {row.chosen !== null && <span className="text-sm font-medium whitespace-pre-line wrap-anywhere">{row.chosen}</span>}
          </span>
        ))}
        <span role="status" className="text-xs text-muted wrap-anywhere">{said}</span>
      </button>
      {open && <div className="flex min-w-0 flex-col gap-4 border-t border-edge p-4">{children}</div>}
    </section>
  );
}

/** A small floating pill that goes to what is out of sight, above or below. */
export function SeekPill({ label, up, onPress }: { label: string; up: boolean; onPress: () => void }): ReactNode {
  return (
    <button type="button" onClick={onPress} className={`tap press pointer-events-auto relative flex h-9 items-center gap-1 rounded-capsule bg-thumb px-4 text-xs font-semibold text-fg shadow-lg contrast-more:border contrast-more:border-edge-strong hover:bg-raised ${tapPad(36)}`}>
      {label}
      <Icon as={up ? ArrowUp : ArrowDown} size={14} />
    </button>
  );
}

/** Where a pill stands by itself: centred, 16 above what follows it, taking no room. */
export function PillLine({ over = false, children }: { over?: boolean; children: ReactNode }): ReactNode {
  return (
    <div className={`pointer-events-none absolute ${over ? "left-0 right-[var(--bar,0px)]" : "inset-x-0"} bottom-full z-10 flex justify-center`}>
      <span className="flex pb-4">{children}</span>
    </div>
  );
}
