/** The parts of a value in a properties list, on a card and in a menu. */
import type { KeyboardEvent, ReactNode, Ref } from "react";
import { FIELD_LOOK } from "./Input.js";

/** The line a value stands in, as high as a row's; `room` keeps a place at the right for its "…". */
export function ValueLine({ room = false, children, ref }: { room?: boolean; children: ReactNode; ref?: Ref<HTMLSpanElement> }): ReactNode {
  return (
    <span ref={ref} className={`group/row relative flex min-h-8 w-full min-w-0 items-center self-stretch [@media(pointer:coarse)]:min-h-11 ${room ? "pr-10" : ""}`}>
      {children}
    </span>
  );
}

/** A value that is text until touched and opens its editor. */
export function ValueButton({ label, title, expanded, onPress, children }: { label: string; title?: string | undefined; expanded: boolean; onPress: () => void; children: ReactNode }): ReactNode {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={expanded}
      aria-label={label}
      title={title}
      onClick={onPress}
      className="tap press relative isolate flex min-h-8 w-full min-w-0 items-center text-left before:absolute before:inset-y-0 before:-inset-x-2 before:-z-10 before:rounded-md hover:before:bg-raised focus-visible:before:bg-raised aria-expanded:before:bg-raised [@media(pointer:coarse)]:min-h-11"
    >
      {children}
    </button>
  );
}

/** A link that leads out of the app, in a new tab. */
export function AwayLink({ href, children }: { href: string; children: ReactNode }): ReactNode {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={href} className="tap block min-w-0 truncate underline decoration-edge-strong underline-offset-2">
      {children}
    </a>
  );
}

/** A field standing in a menu. Its keys are its own: the menu's type-ahead hears only Escape and Tab. */
export function MenuInput({
  label,
  value,
  onChange,
  placeholder = label,
  numeric = false,
  maxLength,
  onEnter,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  numeric?: boolean;
  maxLength?: number | undefined;
  onEnter?: () => void;
}): ReactNode {
  const keys = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "Escape" || event.key === "Tab") return;
    event.stopPropagation();
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onEnter?.();
  };
  return (
    <input
      type="text"
      inputMode={numeric ? "decimal" : "text"}
      aria-label={label}
      placeholder={placeholder}
      value={value}
      maxLength={maxLength}
      autoComplete="off"
      spellCheck={false}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={keys}
      className={`${FIELD_LOOK} w-full min-w-0 [@media(pointer:coarse)]:min-h-11`}
    />
  );
}

export interface CardFact {
  key: string;
  mark: ReactNode;
  words: string;
  title: string;
}

/** A card's small facts: each its mark and words, wrapping. */
export function CardFacts({ items }: { items: readonly CardFact[] }): ReactNode {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      {items.map((one) => (
        <span key={one.key} title={one.title} className="inline-flex max-w-full min-w-0 items-center gap-1 text-2xs text-muted">
          {one.mark}
          <bdi className="truncate">{one.words}</bdi>
        </span>
      ))}
    </div>
  );
}

/** A kind in words and what it offers, each with its mark, in one line that fades. */
export function MarkedLine({ words, items }: { words: string; items: readonly { key: string; mark: ReactNode; words: string }[] }): ReactNode {
  return (
    <span className="block truncate">
      {words}
      {items.map((one) => (
        <span key={one.key} className="inline-flex items-center gap-1 pl-2">
          {one.mark}
          <bdi>{one.words}</bdi>
        </span>
      ))}
    </span>
  );
}
