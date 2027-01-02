import { useLayoutEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type MouseEvent, type ReactNode, type RefObject } from "react";
import type { IconType } from "./Button.js";
import { COARSE, useMedia } from "./Floating.js";
import { ChevronDownGlyph } from "./glyphs.js";
import { Icon } from "./Icon.js";
import { IconButton } from "./IconButton.js";
import { tapPad } from "./tapGrow.js";

const HOVER = "[@media(hover:hover)]:opacity-0 group-hover/said:opacity-100 group-focus-within/said:opacity-100 group-has-[[aria-expanded=true]]/said:opacity-100";

export function Spoken({ lit = false, id, children }: { lit?: boolean; id?: string; children: ReactNode }): ReactNode {
  return (
    <div data-message={id} className={`group/said flex min-w-0 flex-col gap-1 rounded-md ${lit ? "bg-chosen" : ""}`}>
      {children}
    </div>
  );
}

const WAITING = "border border-dashed border-edge-strong";
const SAID = "bg-plate contrast-more:border contrast-more:border-edge-strong";

export function Bubble({ queued = false, dim = false, children }: { queued?: boolean; dim?: boolean; children: ReactNode }): ReactNode {
  return (
    <div className={`self-end w-fit max-w-[85%] min-w-0 rounded-field px-4 py-2 text-read text-fg select-text wrap-anywhere ${queued ? WAITING : SAID} ${dim ? "opacity-50" : ""}`}>
      {children}
    </div>
  );
}

export function SaidFoot({ end = false, lead, more, signs, children }: { end?: boolean; lead?: string; more?: ReactNode; signs: ReactNode; children?: ReactNode }): ReactNode {
  return (
    <div data-said-foot={end ? "end" : "start"} className={`@container flex min-w-0 items-center gap-x-2 text-2xs leading-tight text-muted whitespace-nowrap ${end ? "justify-end" : ""}`}>
      <span className="flex min-w-0 items-center gap-1">
        <span className="truncate">
          {lead !== undefined && <span className="@max-[17rem]:hidden">{`${lead} `}</span>}
          {children}
        </span>
        {more}
      </span>
      <span className="flex shrink-0 items-center">{signs}</span>
    </div>
  );
}

export function FootSign({ icon, label, title = label, onClick }: { icon: IconType; label: string; title?: string; onClick: () => void }): ReactNode {
  return (
    <button type="button" data-foot-sign="" aria-label={label} title={title} onClick={onClick} className="tap relative inline-flex h-[1em] w-3.5 shrink-0 items-center justify-center rounded-sm text-muted [@media(hover:hover)]:hover:text-fg after:absolute after:top-1/2 after:left-1/2 after:size-7 after:-translate-x-1/2 after:-translate-y-1/2 pointer-coarse:after:size-9">
      <Icon as={icon} size={14} />
    </button>
  );
}

export function Verbatim({ children }: { children: ReactNode }): ReactNode {
  return <div className="whitespace-pre-wrap">{children}</div>;
}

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

export function Under({ end = false, quiet, children }: { end?: boolean; quiet?: ReactNode; children?: ReactNode }): ReactNode {
  const acts = quiet === undefined ? null : <span className={`flex items-center gap-1 transition-opacity ${HOVER}`}>{quiet}</span>;
  return (
    <div className={`flex min-h-6 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-faint ${end ? "justify-end" : ""}`}>
      {end ? acts : children}
      {end ? children : acts}
    </div>
  );
}

export function Disclose({ open, onPress, children }: { open: boolean; onPress: () => void; children: ReactNode }): ReactNode {
  return (
    <button type="button" aria-expanded={open} onClick={onPress} className="tap relative inline-flex h-[1em] shrink-0 items-center gap-1 rounded-sm text-muted hover:text-fg after:absolute after:inset-x-0 after:top-1/2 after:h-7 after:-translate-y-1/2 pointer-coarse:after:h-9">
      {children}
      <span className={`inline-flex transition-transform ${open ? "rotate-180" : ""}`}><ChevronDownGlyph size={12} /></span>
    </button>
  );
}

export function Indented({ children }: { children: ReactNode }): ReactNode {
  return <div className="min-w-0 border-l border-edge pl-4">{children}</div>;
}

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

export function Happened({ children }: { children: ReactNode }): ReactNode {
  return <p className="text-center text-2xs text-muted wrap-anywhere">{children}</p>;
}

export function RawText({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <details className="min-w-0 text-xs text-muted">
      <summary className="cursor-pointer select-none hover:text-fg">{label}</summary>
      <div className="pt-1">
        <pre className="max-h-48 overflow-auto rounded-md bg-(--well,var(--color-plate)) p-bar-2 font-mono whitespace-pre-wrap wrap-anywhere">{children}</pre>
      </div>
    </details>
  );
}

export function Failed({ children }: { children: ReactNode }): ReactNode {
  return <div role="alert" className="flex min-w-0 flex-col items-start gap-2 rounded-tile bg-del p-4 text-sm text-fg wrap-anywhere">{children}</div>;
}

export function ComposerBox({ over = false, off = false, handlers, top, foot, children }: { over?: boolean; off?: boolean; handlers?: HTMLAttributes<HTMLDivElement>; top?: ReactNode; foot: ReactNode; children: ReactNode }): ReactNode {
  return (
    <div {...handlers} className={`${over ? "wash-chosen " : ""}${off ? "opacity-50 " : ""}bg-plate typed-box flex min-w-0 flex-col gap-1 rounded-sheet p-2 contrast-more:border contrast-more:border-edge-strong`}>
      {top}
      {children}
      <div className="flex min-w-0 items-center gap-2">{foot}</div>
    </div>
  );
}

export function Carried({ children }: { children: ReactNode }): ReactNode {
  return <div className="flex max-h-[30dvh] flex-col gap-1 overflow-y-auto">{children}</div>;
}

export function SendWord({ word, label, disabled = false, quiet = false, onPress, more }: { word: string; label: string; disabled?: boolean; quiet?: boolean; onPress: () => void; more?: ReactNode }): ReactNode {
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
        className={`tap press relative inline-flex h-6.5 items-center rounded-capsule px-4 text-xs font-semibold whitespace-nowrap disabled:bg-fill disabled:text-faint [@media(pointer:coarse)]:h-8 ${tapPad(32)} ${quiet ? "bg-fill text-fg hover:bg-fill-hover" : "bg-act text-on-act hover:bg-act-hover active:bg-act-press"}`}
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

export function DownButton({ fresh = false, onPress, lead }: { fresh?: boolean; onPress: () => void; lead?: ReactNode }): ReactNode {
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
          className={`tap press pointer-events-auto relative flex h-9 min-w-9 items-center justify-center gap-1 rounded-full bg-thumb text-fg shadow-lg contrast-more:border contrast-more:border-edge-strong hover:wash-hover ${fresh ? "px-4" : ""} ${tapPad(36, true)}`}
        >
          {fresh && <span className="text-2xs font-semibold">New</span>}
          <Icon as={ChevronDownGlyph} size={16} />
        </button>
      </span>
    </div>
  );
}

export function FilesInput({ ref, onPick }: { ref: RefObject<HTMLInputElement | null>; onPick: (files: File[]) => void }): ReactNode {
  return (
    <input
      ref={ref}
      type="file"
      multiple
      hidden
      onChange={(event) => {
        onPick([...(event.currentTarget.files ?? [])]);
        event.currentTarget.value = "";
      }}
    />
  );
}
