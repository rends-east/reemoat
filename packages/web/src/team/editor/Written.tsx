import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Markdown } from "../../ui/Markdown";
import { preloadEditor, TextEditor, type Pictures } from "./TextEditor";

export type { Pictures };

const OWN = "a, button, summary, .md-picture";

export function Written({
  value,
  shown = value,
  label,
  placeholder,
  editing,
  readOnly = false,
  focusable = false,
  grab = false,
  enter = false,
  tall,
  pictures,
  onStart,
  onChange,
  onLeave,
  onTick,
  onEscape,
}: {
  value: string;
  shown?: string;
  label: string;
  placeholder: string;
  editing: boolean;
  readOnly?: boolean;
  focusable?: boolean;
  grab?: boolean;
  enter?: boolean;
  tall?: "four" | "many" | undefined;
  pictures?: Pictures | undefined;
  onStart: () => void;
  onChange: (next: string) => void;
  onLeave: () => void;
  onTick?: ((index: number) => void) | undefined;
  onEscape?: (() => void) | undefined;
}): ReactNode {
  const root = useRef<HTMLDivElement | null>(null);
  const [caret, setCaret] = useState<{ x: number; y: number } | null | undefined>(undefined);
  const [held, setHeld] = useState(0);
  const pressing = useRef(false);
  const leaving = useRef<(() => void) | null>(null);
  const left = useRef(onLeave);
  left.current = onLeave;

  const begin = (at: { x: number; y: number } | null): void => {
    setHeld(root.current?.getBoundingClientRect().height ?? 0);
    setCaret(at);
    onStart();
  };

  useEffect(() => {
    if (!editing) {
      setCaret(undefined);
      return undefined;
    }
    const down = (): void => void (pressing.current = true);
    const up = (): void => void (pressing.current = false);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, [editing]);

  const stay = (): void => {
    leaving.current?.();
    leaving.current = null;
  };
  const leave = (): void => {
    stay();
    let timer: number | undefined;
    const done = (): void => {
      const box = root.current;
      if (box !== null && box.contains(document.activeElement)) return;
      if (box?.querySelector(".te-upload")) return void (timer = window.setTimeout(done, 200));
      leaving.current = null;
      left.current();
    };
    const later = (): void => void (timer = window.setTimeout(done, 0));
    if (pressing.current) window.addEventListener("pointerup", later, { capture: true, once: true });
    else timer = window.setTimeout(done, 300);
    leaving.current = () => {
      window.removeEventListener("pointerup", later, true);
      window.clearTimeout(timer);
    };
  };
  useEffect(() => () => leaving.current?.(), []);

  useLayoutEffect(() => {
    if (editing || onTick === undefined) return;
    for (const box of root.current?.querySelectorAll<HTMLInputElement>("input[type=checkbox]") ?? []) box.disabled = false;
  });

  const press = (event: MouseEvent<HTMLDivElement>): void => {
    const pressed = event.target as HTMLElement;
    if (pressed instanceof HTMLInputElement && pressed.type === "checkbox") {
      event.preventDefault();
      const index = [...root.current!.querySelectorAll("input[type=checkbox]")].indexOf(pressed);
      window.setTimeout(() => onTick?.(index));
      return;
    }
    if (pressed.closest(OWN) !== null || !(window.getSelection()?.isCollapsed ?? true)) return;
    const box = root.current!.getBoundingClientRect();
    begin(value === "" ? null : { x: event.clientX - box.left, y: event.clientY - box.top });
  };

  const read = value === "" ? <p className="tf-hint">{placeholder}</p> : <Markdown text={shown} finished breaks />;
  const size = tall === undefined ? "" : `tf-${tall}`;
  if (readOnly) return <div className={`tf md-read ${size}`}>{read}</div>;
  if (!editing) {
    return (
      <div
        key="read"
        ref={root}
        className={`tf tf-press md-read ${size}`}
        onPointerEnter={preloadEditor}
        onPointerDown={preloadEditor}
        onClick={press}
        {...(enter && {
          tabIndex: 0,
          role: "group",
          "aria-label": `${label}. Press Enter to edit`,
          onKeyDown: (event) => {
            if (event.key !== "Enter" || event.target !== event.currentTarget) return;
            event.preventDefault();
            begin(null);
          },
        })}
        {...(focusable &&
          !enter && {
            tabIndex: 0,
            "aria-label": label,
            onFocus: (event) => {
              if (event.target === event.currentTarget && event.currentTarget.matches(":focus-visible")) begin(null);
            },
          })}
      >
        {read}
      </div>
    );
  }
  return (
    <div
      key="write"
      ref={root}
      className={`tf md-read ${size}`}
      style={held > 0 ? { minHeight: held } : undefined}
      data-takes-files={pictures === undefined ? undefined : ""}
      onFocus={stay}
      onBlur={(event) => {
        if (root.current?.contains(event.relatedTarget as Node | null) === false) leave();
      }}
    >
      <TextEditor
        box
        rich
        label={label}
        value={value}
        placeholder={placeholder}
        onChange={onChange}
        onKeys={(event) => {
          if (event.key !== "Escape" || onEscape === undefined) return false;
          onEscape();
          return true;
        }}
        {...(pictures !== undefined && { pictures })}
        {...(caret !== undefined ? { caret } : { autoFocus: grab })}
        fallback={read}
      />
    </div>
  );
}
