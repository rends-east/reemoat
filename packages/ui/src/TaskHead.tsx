import { ArrowDown } from "lucide-react";
import { DotsGlyph } from "./glyphs.js";
import { ROUND_DOTS } from "./RowActions.js";
import type { HTMLAttributes, MouseEvent, ReactNode, Ref } from "react";
import { Icon } from "./Icon.js";
import { Unset } from "./Unset.js";
import { tapPad } from "./tapGrow.js";
import { FIELD_BARE } from "./Input.js";

export function AboveTitle({ words, href, mark, meta, title, note, act }: { words: string; href: string; mark: ReactNode; meta: string; title: string; note?: string; act?: ReactNode }): ReactNode {
  return (
    <div className="flex min-h-8 min-w-0 items-center justify-between gap-2 text-xs text-muted">
      <a href={href} data-up="" title={`${meta} ${title}`} className="tap flex min-h-8 min-w-0 items-center gap-1 rounded-md hover:text-fg [@media(pointer:coarse)]:min-h-11">
        <span className="shrink-0">{words}</span>
        <span className="flex shrink-0">{mark}</span>
        <span className="shrink-0 tabular-nums">{meta}</span>
        <span className="min-w-0 truncate text-fg">{title}</span>
        {note !== undefined && <span className="shrink-0 tabular-nums">· {note}</span>}
      </a>
      {act !== undefined && <span className="flex shrink-0">{act}</span>}
    </div>
  );
}

export function JumpButton({ label, onPress, over = false, lead }: { label: string; onPress: () => void; over?: boolean; lead?: ReactNode }): ReactNode {
  return (
    <div className={`pointer-events-none absolute ${over ? "left-0 right-[var(--bar,0px)]" : "inset-x-0"} bottom-full z-10 flex justify-center`}>
      <span className="flex gap-2 pb-4">
      {lead}
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={onPress}
        className={`tap press pointer-events-auto relative flex size-9 items-center justify-center rounded-full bg-thumb text-fg shadow-lg contrast-more:border contrast-more:border-edge-strong hover:wash-hover ${tapPad(36, true)}`}
      >
        <Icon as={ArrowDown} size={16} />
      </button>
      </span>
    </div>
  );
}

export function FaceStack({ children }: { children: ReactNode }): ReactNode {
  return <span className="flex shrink-0 items-center gap-1">{children}</span>;
}

export function QuietMark({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <span role="img" aria-label={label} title={label} className="flex size-8 shrink-0 items-center justify-center text-faint">
      {children}
    </span>
  );
}

export function NobodyMark(): ReactNode {
  return (
    <span className="flex opacity-0 group-hover/sub:opacity-100 group-focus-within/sub:opacity-100 group-aria-expanded/quiet:opacity-100 [@media(pointer:coarse)]:opacity-100">
      <Unset label="Unassigned" />
    </span>
  );
}

export function NextLine({ status, value, onChange, onAdd, onClose, onLeave, unfocused = false, label, placeholder, ref }: {
  status: ReactNode;
  value: string;
  onChange: (next: string) => void;
  onAdd: () => void;
  onClose: () => void;
  onLeave: () => void;
  unfocused?: boolean;
  label: string;
  placeholder: string;
  ref: Ref<HTMLInputElement>;
}): ReactNode {
  return (
    <div data-next="" className="flex h-10 min-w-0 items-center gap-1 rounded-md px-2 text-sm [@media(pointer:coarse)]:h-12 [@media(pointer:coarse)]:gap-2">
      <span className="flex size-8 shrink-0 items-center justify-center">{status}</span>
      <label className="flex h-full min-w-0 flex-1 cursor-text items-center">
        <input
          ref={ref}
          autoFocus={!unfocused}
          value={value}
          maxLength={500}
          aria-label={label}
          placeholder={placeholder}
          enterKeyHint="enter"
          onChange={(event) => onChange(event.target.value)}
          onBlur={(event) => document.activeElement !== event.currentTarget && onLeave()}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Enter") {
              event.preventDefault();
              onAdd();
            } else if (event.key === "Escape") {
              event.stopPropagation();
              onClose();
            }
          }}
          className={`${FIELD_BARE} h-full min-w-0 flex-1`}
        />
      </label>
    </div>
  );
}

export function CarriedLine({ grip, children, ...held }: { grip?: ReactNode; children: ReactNode } & HTMLAttributes<HTMLDivElement>): ReactNode {
  return (
    <div {...held} className="group/row relative rounded-md data-[dragging]:bg-surface data-[dragging]:shadow-lg">
      {grip !== undefined && <span className="absolute top-1/2 left-0 z-10 flex -translate-y-1/2 opacity-0 group-hover/row:opacity-100 has-[:focus-visible]:opacity-100 [&>button]:w-4">{grip}</span>}
      {children}
    </div>
  );
}

const DOTS_ROOM =
  "flex shrink-0 [@media(pointer:coarse)]:order-2 [@media(pointer:coarse)]:w-8 [@media(pointer:coarse)]:justify-center [@media(pointer:fine)]:w-0 [@media(pointer:fine)]:overflow-hidden [@media(pointer:fine)]:group-hover/sub:w-6.5 [@media(pointer:fine)]:group-hover/sub:overflow-visible [@media(pointer:fine)]:group-focus-within/sub:w-6.5 [@media(pointer:fine)]:group-focus-within/sub:overflow-visible [@media(pointer:fine)]:group-has-[[aria-expanded=true]]/sub:w-6.5 [@media(pointer:fine)]:group-has-[[aria-expanded=true]]/sub:overflow-visible";

export function SubtaskLine({
  status,
  href,
  meta,
  title,
  muted = false,
  priority,
  due,
  dueWords,
  late = false,
  count,
  run,
  face,
  more,
  onContextMenu,
  holds = false,
  chosen = false,
}: {
  holds?: boolean;
  chosen?: boolean;
  status: ReactNode;
  href: string;
  meta: string;
  title: string;
  muted?: boolean;
  priority?: ReactNode;
  due?: ReactNode;
  dueWords?: string;
  late?: boolean;
  count?: string;
  run?: ReactNode;
  face?: ReactNode;
  more?: { label: string; expanded: boolean; onPress: (button: HTMLButtonElement) => void };
  onContextMenu?: (event: MouseEvent) => void;
}): ReactNode {
  return (
    <div data-sub="" aria-current={chosen ? "true" : undefined} onContextMenu={onContextMenu} className={`group/sub @container relative flex h-10 min-w-0 items-center gap-1 rounded-md px-2 text-sm select-none [@media(pointer:coarse)]:h-12 [@media(pointer:coarse)]:gap-2 [@media(hover:hover)]:hover:bg-hover [@media(hover:hover)]:focus-within:bg-hover [@media(hover:hover)]:has-[[aria-expanded=true]]:bg-chosen ${chosen ? "bg-chosen" : ""}`}>
      <span className="flex size-8 shrink-0 items-center justify-center">{status}</span>
      <a href={href} title={title} data-open="" className="tap flex h-full min-w-1/2 flex-1 items-center gap-2">
        <span className="shrink-0 text-muted tabular-nums">{meta}</span>
        <span className={`min-w-0 truncate ${muted ? "text-muted" : "text-fg"}`}>{title}</span>
      </a>
      <span className={`flex shrink-0 items-center gap-2 text-2xs text-muted tabular-nums ${holds ? "" : "[@media(pointer:fine)]:group-hover/sub:hidden [@media(pointer:fine)]:group-focus-within/sub:hidden [@media(pointer:fine)]:group-has-[[aria-expanded=true]]/sub:hidden"}`}>
        {run}
        {priority !== undefined && <span className="hidden @min-[21rem]:flex">{priority}</span>}
        {due !== undefined && <span className={`hidden @min-[27rem]:block ${late ? "text-danger" : ""}`} title={late ? `Due ${dueWords}, overdue` : `Due ${dueWords}`}>{due}</span>}
        {count !== undefined && <span title={`${count} subtasks closed`}>{count}</span>}
      </span>
      <span className="flex shrink-0 items-center [@media(pointer:coarse)]:gap-2">
        {more !== undefined && (
          <span className={DOTS_ROOM}>
            <button type="button" aria-label={more.label} title={more.label} aria-haspopup="menu" aria-expanded={more.expanded} onClick={(event) => more.onPress(event.currentTarget)} className={ROUND_DOTS}>
              <Icon as={DotsGlyph} size={16} />
            </button>
          </span>
        )}
        <span className="flex size-8 shrink-0 items-center justify-center [@media(pointer:coarse)]:order-1">{face}</span>
      </span>
    </div>
  );
}
