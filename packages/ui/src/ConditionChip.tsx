import { X } from "lucide-react";
import { Button } from "./Button.js";
import { useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { CHIP_SHAPE } from "./chipLook.js";
import { RotateBackGlyph } from "./glyphs.js";
import { Icon } from "./Icon.js";
import { IconButton } from "./IconButton.js";

export function ConditionChip({ words, expanded = false, onPress, remove, ref }: { words: string; expanded?: boolean; onPress?: (at: HTMLElement) => void; remove?: { label: string; onPress: () => void }; ref?: Ref<HTMLSpanElement> }): ReactNode {
  return (
    <span ref={ref} data-chip="" className={`tap relative ${CHIP_SHAPE} hover:bg-fill-hover has-[[aria-expanded=true]]:bg-fill-press min-w-0 ${remove === undefined ? "" : "pr-1"}`}>
      {onPress === undefined ? (
        <span title={words} className="min-w-0 truncate">{words}</span>
      ) : (
        <button type="button" title={words} aria-haspopup="menu" aria-expanded={expanded} onClick={(event) => onPress(event.currentTarget)} className="tap press relative flex min-w-0 rounded-capsule after:absolute after:-inset-x-2 after:-inset-y-1 [@media(pointer:coarse)]:after:-inset-y-2">
          <span className="truncate">{words}</span>
        </button>
      )}
      {remove !== undefined && (
        <button type="button" aria-label={remove.label} title={remove.label} onClick={remove.onPress} className={`tap press relative flex size-4 shrink-0 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-fg after:absolute after:-inset-1 [@media(pointer:coarse)]:after:-inset-2`}>
          <Icon as={X} size={12} />
        </button>
      )}
    </span>
  );
}

export interface ConditionKeep {
  changed: boolean;
  may: boolean;
  sending: boolean;
  conflict: boolean;
  onUndo: () => void;
  onSave: () => void;
}

const KEEP = "ml-auto flex shrink-0 items-center gap-2 [&_button]:h-6 [@media(pointer:coarse)]:[&_button]:h-8 [@media(pointer:coarse)]:[&_button:not([data-main])]:w-8";

function Keep({ changed, may, sending, conflict, onUndo, onSave }: ConditionKeep): ReactNode {
  return (
    <div data-filter-keep="" className={KEEP}>
      <span role="status" className={conflict && changed ? "text-2xs whitespace-nowrap text-muted max-sm:sr-only" : "sr-only"}>
        {!changed ? "" : conflict ? "Changed by somebody else" : "View changed."}
      </span>
      <span className={`flex items-center gap-2 ${changed ? "" : "invisible"}`}>
        <IconButton icon={RotateBackGlyph} label="Undo changes" size="xs" onClick={onUndo} />
        {may && (
          <Button size="sm" kind="finish" busy={sending} greyBusy onClick={onSave}>
            Save
          </Button>
        )}
      </span>
    </div>
  );
}

function holdFirstRow(line: HTMLElement): void {
  const keep = line.querySelector<HTMLElement>(":scope > [data-filter-keep]");
  if (keep === null) return;
  const style = getComputedStyle(line);
  const gap = parseFloat(style.columnGap) || 0;
  let room = line.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - keep.getBoundingClientRect().width;
  keep.style.order = "1";
  for (const item of line.querySelectorAll<HTMLElement>(":scope > :not([data-filter-keep], [data-filter-note])")) {
    room -= item.getBoundingClientRect().width + gap;
    item.style.order = room >= -0.5 ? "0" : "2";
  }
}

export function ConditionLine({ keep, children }: { keep?: ConditionKeep; children: ReactNode }): ReactNode {
  const line = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = line.current;
    if (box === null) return;
    holdFirstRow(box);
    const watch = new ResizeObserver(() => holdFirstRow(box));
    for (const one of [box, ...box.children]) watch.observe(one);
    return () => watch.disconnect();
  });
  return (
    <div ref={line} data-filter-line="" className="flex shrink-0 flex-wrap items-center gap-2 px-5 py-2">
      {children}
      {keep !== undefined && keep.changed && keep.conflict && (
        <span data-filter-note="" aria-hidden="true" className="order-3 w-full text-right text-2xs text-muted sm:hidden">
          Changed by somebody else
        </span>
      )}
      {keep !== undefined && <Keep {...keep} />}
    </div>
  );
}
