import type { KeyboardEvent, ReactNode, Ref } from "react";
import { FIELD_LOOK } from "./Input.js";
import { PressSign } from "./InPlace.js";

export function ValueLine({ room = false, children, ref }: { room?: boolean; children: ReactNode; ref?: Ref<HTMLSpanElement> }): ReactNode {
  return (
    <span ref={ref} className={`group/row relative flex min-h-8 w-full min-w-0 items-center self-stretch [@media(pointer:coarse)]:min-h-11 ${room ? "pr-10" : ""}`}>
      {children}
    </span>
  );
}

export function ValueButton({ label, title, expanded, onPress, children }: { label: string; title?: string | undefined; expanded: boolean; onPress: () => void; children: ReactNode }): ReactNode {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={expanded}
      aria-label={label}
      title={title}
      onClick={onPress}
      className="tap press no-focus-ring relative isolate flex min-h-8 w-full min-w-0 items-center text-left before:absolute before:inset-y-0 before:-inset-x-2 before:-z-10 before:rounded-md hover:before:bg-hover focus-visible:before:bg-hover aria-expanded:before:bg-chosen outline-none before:outline-focus [:root:not([data-by=pointer])_&]:focus-visible:before:outline-[1.5px] [:root:not([data-by=pointer])_&]:focus-visible:before:outline-solid [@media(pointer:coarse)]:min-h-11"
    >
      {children}
    </button>
  );
}

export function AwayLink({ href, children }: { href: string; children: ReactNode }): ReactNode {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={href} className="tap block min-w-0 truncate underline decoration-edge-strong underline-offset-2">
      {children}
    </a>
  );
}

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

export function CardFacts({ items, onPress }: { items: readonly CardFact[]; onPress?: ((key: string, at: HTMLElement) => void) | undefined }): ReactNode {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      {items.map((one) => {
        const body = (
          <>
            {one.mark}
            <bdi className="truncate">{one.words}</bdi>
          </>
        );
        return (
          <span key={one.key} title={one.title} className="inline-flex max-w-full min-w-0 items-center gap-1 text-2xs text-muted">
            {onPress === undefined ? body : <PressSign label={`Change ${one.title}`} onPress={(at) => onPress(one.key, at)}>{body}</PressSign>}
          </span>
        );
      })}
    </div>
  );
}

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
