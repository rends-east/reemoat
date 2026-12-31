import type { HTMLAttributes, MouseEvent, ReactNode } from "react";

const LINE = "h-8 [@media(pointer:coarse)]:h-9";
const CONTROL = "button, a, input, select, textarea, [contenteditable=true]";

export function ReplyRow({
  face,
  field,
  acts,
  filled = false,
  over = false,
  tight = false,
  above,
  below,
  handlers,
  onPress,
}: {
  face: ReactNode;
  field: ReactNode;
  acts?: ReactNode;
  filled?: boolean;
  over?: boolean;
  tight?: boolean;
  above?: ReactNode;
  below?: ReactNode;
  handlers?: HTMLAttributes<HTMLDivElement>;
  onPress: (row: HTMLElement) => void;
}): ReactNode {
  const side = tight ? "px-2" : "px-4";
  const keep = (event: MouseEvent): void => {
    if (!(event.target as HTMLElement).closest(CONTROL)) event.preventDefault();
  };
  return (
    <div
      {...handlers}
      data-reply=""
      className={`group/reply min-w-0 cursor-text caret-focus [--field:var(--color-fill)] [&_textarea]:placeholder:text-muted [@media(prefers-contrast:more)]:focus-within:outline-2 [@media(prefers-contrast:more)]:focus-within:-outline-offset-2 [@media(prefers-contrast:more)]:focus-within:outline-focus last:rounded-b-[inherit] ${tight ? "border-t border-edge" : ""} ${over ? "bg-raised" : "bg-(--field)"}`}
    >
      {above !== undefined && <div className={`${side} flex cursor-auto flex-col gap-1 pt-2`}>{above}</div>}
      <div
        onMouseDown={keep}
        onClick={(event) => {
          if (!(event.target as HTMLElement).closest(CONTROL)) onPress(event.currentTarget);
        }}
        className={`${side} flex items-end py-1`}
      >
        <span className={`flex w-5 shrink-0 items-center justify-center self-start ${LINE}`}>{face}</span>
        <div className="flex min-h-8 min-w-0 flex-1 items-center [@media(pointer:coarse)]:min-h-9">
          <div className="min-w-0 flex-1">{field}</div>
        </div>
        {acts !== undefined && (
          <span onMouseDown={(event) => event.preventDefault()} className={`flex shrink-0 cursor-auto items-center gap-2 pl-2 ${LINE} ${filled ? "" : "invisible group-focus-within/reply:visible"}`}>
            {acts}
          </span>
        )}
      </div>
      {below !== undefined && <div className={`${side} cursor-auto pb-2 empty:hidden`}>{below}</div>}
    </div>
  );
}

export function ReplyRest({ words, onFocus }: { words: string; onFocus: () => void }): ReactNode {
  return (
    <div role="textbox" aria-label={words} tabIndex={0} onFocus={onFocus} className="flex h-7 items-center px-2 text-sm leading-5 text-muted">
      <span className="truncate">{words}</span>
    </div>
  );
}
