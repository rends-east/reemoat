import { Eye, EyeClosed } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { IconButton } from "./IconButton.js";

export function LineField({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  name,
  id,
  autoComplete,
  autoFocus,
  enterKeyHint,
  inputMode,
  verbatim = false,
  onFilled,
  ref,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  type?: "text" | "email" | "password";
  placeholder?: string;
  name?: string;
  id?: string;
  autoComplete?: string;
  autoFocus?: boolean;
  enterKeyHint?: "next" | "go";
  inputMode?: "text" | "numeric";
  verbatim?: boolean;
  onFilled?: () => void;
  ref?: Ref<HTMLInputElement>;
}): ReactNode {
  const secret = type === "password";
  const [shown, setShown] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  const caret = useRef<readonly [number, number] | null>(null);
  const held = (node: HTMLInputElement | null): void => {
    input.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref != null) ref.current = node;
  };
  const toggle = (): void => {
    const at = input.current;
    caret.current = at === null || at.selectionStart === null || at.selectionEnd === null ? null : [at.selectionStart, at.selectionEnd];
    setShown((now) => !now);
  };
  useLayoutEffect(() => {
    const at = caret.current;
    caret.current = null;
    if (at === null || document.activeElement !== input.current) return;
    const restore = (): void => {
      void input.current?.offsetWidth;
      input.current?.setSelectionRange(...at);
    };
    restore();
    const frame = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(frame);
  }, [shown]);
  useEffect(() => {
    if (!shown) return;
    const hide = (): void => setShown(false);
    const form = input.current?.form;
    form?.addEventListener("submit", hide);
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", hide);
    return () => {
      form?.removeEventListener("submit", hide);
      window.removeEventListener("pagehide", hide);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [shown]);
  return (
    <div className="relative flex h-12 min-w-0 shrink-0 border-b border-edge-strong">
      <input
        ref={held}
        data-line=""
        aria-label={label}
        placeholder={placeholder ?? label}
        type={secret && shown ? "text" : type}
        value={value}
        name={name}
        id={id}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        enterKeyHint={enterKeyHint}
        inputMode={inputMode}
        {...((verbatim || secret) && { autoCapitalize: "off", autoCorrect: "off", spellCheck: false })}
        className={`tap no-focus-ring h-full w-full min-w-0 rounded-none border-0 bg-transparent px-0 text-sm text-fg caret-live outline-none placeholder:text-faint ${secret ? "pr-10" : ""}`}
        onChange={(event) => onChange(event.target.value)}
        onAnimationStart={(event) => {
          if (event.animationName === "line-filled") onFilled?.();
        }}
      />
      {secret && (
        <span data-line-eye="" className="absolute -right-[0.5625rem] bottom-px flex" onMouseDown={(event) => event.preventDefault()}>
          <IconButton icon={shown ? Eye : EyeClosed} label={shown ? "Hide password" : "Show password"} size="sm" active={shown} onClick={toggle} />
        </span>
      )}
    </div>
  );
}
