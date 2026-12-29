import { GrowArea, holdBar, type GrowAreaProps } from "@reemoat/ui";
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { MENU_BOX, menuRow } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";

export interface Option {
  key: string;
  name: string;
  hint: string;
}

export interface At {
  start: number;
  query: string;
  sign: "@" | "#";
}

/** A textarea that offers names while one is being typed, chosen with the arrows and Enter. */
export function SuggestArea<O extends Option>({
  value,
  trigger,
  options,
  onText,
  onPick,
  onKeys,
  areaRef,
  list = "above",
  ...rest
}: {
  value: string;
  trigger: (text: string, caret: number) => At | null;
  options: (at: At) => O[];
  onText: (text: string) => void;
  /** Puts it in, and answers where the caret goes. */
  onPick: (option: O, at: At) => number;
  onKeys?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  areaRef?: RefObject<HTMLTextAreaElement | null>;
  list?: "above" | "below";
} & Omit<GrowAreaProps, "value" | "ref">): ReactNode {
  const own = useRef<HTMLTextAreaElement | null>(null);
  const box = areaRef ?? own;
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [shut, setShut] = useState(true);
  const moveTo = useRef<number | null>(null);
  const at = shut ? null : trigger(value, caret);
  const found = at === null ? [] : options(at);
  const chosen = Math.max(0, Math.min(active, found.length - 1));

  const pick = (one: O): void => {
    if (at === null) return;
    const next = onPick(one, at);
    moveTo.current = next;
    setCaret(next);
    setShut(true);
  };
  useLayoutEffect(() => {
    if (moveTo.current === null) return;
    box.current?.focus();
    box.current?.setSelectionRange(moveTo.current, moveTo.current);
    moveTo.current = null;
  });

  return (
    <div className="relative min-w-0 flex-1">
      {found.length > 0 && (
        <div ref={holdBar} role="listbox" aria-label="Suggestions" className={`absolute inset-x-0 ${list === "above" ? "bottom-full mb-1" : "sticky bottom-4"} ${MENU_BOX} max-h-[min(16rem,40dvh)]`}>
          {found.map((one, index) => (
            <button
              key={one.key}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={index === chosen}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(one)}
              className={`${menuRow("center")} ${index === chosen ? "bg-raised" : ""}`}
            >
              <span className="min-w-0 flex-1 truncate">{one.name}</span>
              <span className="text-2xs text-faint">{one.hint}</span>
            </button>
          ))}
        </div>
      )}
      <GrowArea
        {...VERBATIM_FIELD}
        {...rest}
        ref={box}
        value={value}
        onChange={(event) => {
          onText(event.target.value);
          setCaret(event.target.selectionStart);
          setShut(false);
          setActive(0);
        }}
        onSelect={(event) => {
          setCaret(event.currentTarget.selectionStart);
          rest.onSelect?.(event);
        }}
        onBlur={() => setShut(true)}
        onKeyDown={(event) => {
          if (found.length > 0 && !event.metaKey && !event.ctrlKey) {
            if (event.key === "ArrowDown") setActive((chosen + 1) % found.length);
            else if (event.key === "ArrowUp") setActive((chosen - 1 + found.length) % found.length);
            else if (event.key === "Enter" || event.key === "Tab") pick(found[chosen]!);
            else if (event.key === "Escape") setShut(true);
            else return onKeys?.(event);
            event.preventDefault();
            return event.stopPropagation();
          }
          onKeys?.(event);
        }}
      />
    </div>
  );
}
