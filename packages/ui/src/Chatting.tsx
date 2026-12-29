import { useLayoutEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type MouseEvent, type ReactNode, type RefObject } from "react";
import type { IconType } from "./Button.js";
import { COARSE, useMedia } from "./Floating.js";
import { ChevronDownGlyph } from "./glyphs.js";
import { Icon } from "./Icon.js";
import { IconButton } from "./IconButton.js";
import { tapPad } from "./tapGrow.js";

const HOVER = "[@media(hover:hover)]:opacity-0 group-hover/said:opacity-100 group-focus-within/said:opacity-100 group-has-[[aria-expanded=true]]/said:opacity-100";

/** One message with what stands under it; hovering it, or focus in it, shows its quiet acts. */
export function Spoken({ lit = false, id, children }: { lit?: boolean; id?: string; children: ReactNode }): ReactNode {
  return (
    <div data-message={id} className={`group/said flex min-w-0 flex-col gap-1 rounded-md transition-colors ${lit ? "bg-raised" : ""}`}>
      {children}
    </div>
  );
}

// Never both: what waits is a dashed line with no ground.
const WAITING = "border border-dashed border-edge-strong";
const SAID = "bg-bubble";

/** A person's words, at the right. `queued` has not been taken yet. */
export function Bubble({ queued = false, dim = false, children }: { queued?: boolean; dim?: boolean; children: ReactNode }): ReactNode {
  return (
    <div className={`self-end w-fit max-w-[85%] min-w-0 rounded-sheet px-4 py-2 text-sm text-fg select-text wrap-anywhere ${queued ? WAITING : SAID} ${dim ? "opacity-50" : ""}`}>
      {children}
    </div>
  );
}

/** A person's message with its quiet acts beside it, at its left, so that no line is kept under it for them. */
export function SaidRow({ acts, children }: { acts: ReactNode; children?: ReactNode }): ReactNode {
  return (
    <div className="flex min-w-0 items-end justify-end gap-2">
      <span className={`flex shrink-0 items-center gap-1 py-1 text-2xs text-faint transition-opacity ${HOVER}`}>{acts}</span>
      {children}
    </div>
  );
}

/** Words as typed, with their line breaks. */
export function Verbatim({ children }: { children: ReactNode }): ReactNode {
  return <div className="whitespace-pre-wrap">{children}</div>;
}

/** A long text shows its beginning until asked for the rest. */
export function Fold({ long, children }: { long: boolean; children: ReactNode }): ReactNode {
  const [open, setOpen] = useState(false);
  if (!long) return children;
  return (
    <>
      <div className={open ? "" : "max-h-48 overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)]"}>{children}</div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`tap relative text-xs font-medium text-muted hover:text-fg ${tapPad(24)}`}>
        {open ? "Show less" : "Show more"}
      </button>
    </>
  );
}

/** The line under a message. What is in `quiet` shows on hover where there is one, and always under a finger. */
export function Under({ end = false, quiet, children }: { end?: boolean; quiet?: ReactNode; children?: ReactNode }): ReactNode {
  const acts = quiet === undefined ? null : <span className={`flex items-center gap-1 transition-opacity ${HOVER}`}>{quiet}</span>;
  return (
    <div className={`flex min-h-6 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-faint ${end ? "justify-end" : ""}`}>
      {end ? acts : children}
      {end ? children : acts}
    </div>
  );
}

/** The words that open and shut what a finished turn did. */
export function Disclose({ open, onPress, children }: { open: boolean; onPress: () => void; children: ReactNode }): ReactNode {
  return (
    <button type="button" aria-expanded={open} onClick={onPress} className={`tap relative inline-flex items-center gap-1 pl-1 text-2xs text-muted hover:text-fg ${tapPad(24)}`}>
      <span className={`inline-flex transition-transform ${open ? "" : "-rotate-90"}`}><ChevronDownGlyph size={14} /></span>
      {children}
    </button>
  );
}

/** What hangs under a line: the steps of a turn. */
export function Indented({ children }: { children: ReactNode }): ReactNode {
  return <div className="min-w-0 border-l border-edge pl-4">{children}</div>;
}

/** The words another message is about. With `onPress` it leads there. */
export function QuoteLine({ onPress, end = false, children }: { onPress?: () => void; end?: boolean; children: ReactNode }): ReactNode {
  const line = "flex max-w-full min-w-0 border-l-2 border-edge-strong pl-2 text-left text-xs text-muted";
  return (
    <div className={`flex min-w-0 ${end ? "justify-end" : ""}`}>
      {onPress === undefined ? (
        <p className={line}><span className="truncate">{children}</span></p>
      ) : (
        <button type="button" onClick={onPress} className={`tap relative hover:text-fg ${line} ${tapPad(24)}`}><span className="truncate">{children}</span></button>
      )}
    </div>
  );
}

/** A quiet line in the middle: something happened. */
export function Happened({ children }: { children: ReactNode }): ReactNode {
  return <p className="text-center text-2xs text-muted wrap-anywhere">{children}</p>;
}

/** The text a program answered with, shut until asked for. */
export function RawText({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <details className="min-w-0 text-xs text-muted">
      <summary className="cursor-pointer select-none hover:text-fg">{label}</summary>
      <div className="pt-1">
        <pre className="max-h-48 overflow-auto rounded-md bg-fill p-bar-2 font-mono whitespace-pre-wrap wrap-anywhere">{children}</pre>
      </div>
    </details>
  );
}

/** A turn that failed, on its own ground. */
export function Failed({ children }: { children: ReactNode }): ReactNode {
  return <div role="alert" className="flex min-w-0 flex-col items-start gap-2 rounded-tile bg-del p-4 text-sm text-fg wrap-anywhere">{children}</div>;
}

/** The box that is written in: what goes with the words, the words, and a line of acts. */
export function ComposerBox({ over = false, handlers, top, foot, children }: { over?: boolean; handlers?: HTMLAttributes<HTMLDivElement>; top?: ReactNode; foot: ReactNode; children: ReactNode }): ReactNode {
  return (
    <div {...handlers} className={`${over ? "bg-raised" : "bg-surface"} flex min-w-0 flex-col gap-1 rounded-sheet p-2 contrast-more:border contrast-more:border-edge-strong [&:has(textarea:focus-visible,[contenteditable=true]:focus-visible)]:outline-2 [&:has(textarea:focus-visible,[contenteditable=true]:focus-visible)]:outline-offset-2 [&:has(textarea:focus-visible,[contenteditable=true]:focus-visible)]:outline-focus`}>
      {top}
      {children}
      <div className="flex min-w-0 items-center gap-2">{foot}</div>
    </div>
  );
}

/** What goes with a message, above the words; it scrolls past a third of the window. */
export function Carried({ children }: { children: ReactNode }): ReactNode {
  return <div className="flex max-h-[30dvh] flex-col gap-1 overflow-y-auto">{children}</div>;
}

/** The one way out of the box: a word while the agent works, with the other way behind the arrow beside it. */
export function SendWord({ word, label, disabled = false, quiet = false, onPress, more }: { word: string; label: string; disabled?: boolean; /** Another act in view is the main one. */ quiet?: boolean; onPress: () => void; more?: ReactNode }): ReactNode {
  return (
    <span className="flex shrink-0 items-center gap-1">
      {more}
      <button
        type="button"
        data-main={quiet ? undefined : ""}
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={onPress}
        className={`tap press relative inline-flex h-8 items-center rounded-capsule px-4 text-xs font-semibold whitespace-nowrap disabled:bg-fill disabled:text-faint ${tapPad(32)} ${quiet ? "bg-fill text-fg hover:bg-fill-press" : "bg-act text-on-act hover:bg-act-hover active:bg-act-press"}`}
      >
        {word}
      </button>
    </span>
  );
}

export interface Mark {
  label: string;
  icon: IconType;
  onPick: () => void;
}

/** Where the line of a caret stands inside a text area: its words are laid out once more, unseen. */
function lineTop(area: HTMLTextAreaElement, at: number): number {
  const twin = document.createElement("div");
  const style = window.getComputedStyle(area);
  for (const key of ["font", "letterSpacing", "lineHeight", "paddingTop", "paddingLeft", "paddingRight", "borderTopWidth", "boxSizing"] as const) twin.style[key] = style[key];
  Object.assign(twin.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "anywhere", width: `${area.clientWidth}px` });
  twin.textContent = area.value.slice(0, at);
  const mark = document.createElement("span");
  mark.textContent = "|";
  twin.append(mark);
  document.body.append(twin);
  const top = mark.offsetTop - area.scrollTop;
  twin.remove();
  return Math.max(0, top);
}

/** The marks for what is selected, floating over its first line. A finger has none: the system's own menu stands there. */
export function FormatBar({ area, start, marks }: { area: RefObject<HTMLTextAreaElement | null>; start: number | null; marks: readonly Mark[] }): ReactNode {
  const coarse = useMedia(COARSE);
  const own = useRef<HTMLDivElement | null>(null);
  const [place, setPlace] = useState<CSSProperties>({ visibility: "hidden" });
  const shown = !coarse && start !== null;
  useLayoutEffect(() => {
    const field = area.current;
    const bar = own.current;
    if (!shown || field === null || bar === null) return;
    const holder = bar.offsetParent?.getBoundingClientRect();
    const box = field.getBoundingClientRect();
    if (holder === undefined) return;
    setPlace({ top: box.top - holder.top + lineTop(field, start) - bar.offsetHeight - 4, left: 0 });
  }, [shown, start, area]);
  if (!shown) return null;
  return (
    <div
      ref={own}
      role="toolbar"
      aria-label="Formatting"
      // A press must not take the selection with it.
      onMouseDown={(event: MouseEvent) => event.preventDefault()}
      style={place}
      className="absolute z-30 flex max-w-full overflow-x-auto rounded-capsule bg-surface p-1 shadow-lg contrast-more:border contrast-more:border-edge-strong"
    >
      {marks.map((one) => (
        <IconButton key={one.label} icon={one.icon} label={one.label} size="compact" onClick={one.onPick} />
      ))}
    </div>
  );
}

/** The way back down, saying when something arrived meanwhile. It stands over what floats at the foot. */
export function DownButton({ fresh = false, onPress, lead }: { fresh?: boolean; onPress: () => void; /** A pill beside it. */ lead?: ReactNode }): ReactNode {
  const label = fresh ? "Go to the new messages" : "Go to the latest";
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-full z-10 flex justify-center">
      <span className="flex gap-2 pb-4">
        {lead}
        <button
          type="button"
          aria-label={label}
          title={label}
          onClick={onPress}
          className={`tap press pointer-events-auto relative flex h-9 min-w-9 items-center justify-center gap-1 rounded-full bg-thumb text-fg shadow-lg contrast-more:border contrast-more:border-edge-strong hover:bg-raised ${fresh ? "px-4" : ""} ${tapPad(36, true)}`}
        >
          {fresh && <span className="text-2xs font-semibold">New</span>}
          <Icon as={ChevronDownGlyph} size={16} />
        </button>
      </span>
    </div>
  );
}

/** A chooser of several files with no button of its own; whatever opens it presses `ref`. */
export function FilesInput({ ref, onPick }: { ref: RefObject<HTMLInputElement | null>; onPick: (files: File[]) => void }): ReactNode {
  return (
    <input
      ref={ref}
      type="file"
      multiple
      hidden
      onChange={(event) => {
        onPick([...(event.currentTarget.files ?? [])]);
        // Cleared, or picking the same file again fires no change.
        event.currentTarget.value = "";
      }}
    />
  );
}
