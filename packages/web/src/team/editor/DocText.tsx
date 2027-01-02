import { Text } from "@reemoat/ui";
import { useRef, type MouseEvent, type MutableRefObject, type ReactNode } from "react";
import { TextEditor, type EditorHandle } from "./TextEditor";

export function DocText({ label, value, onChange, outline, placeholder, most, autoFocus = false, framed = false, reach }: { label: string; value: string; onChange?: (next: string) => void; outline?: ReactNode; placeholder?: string; most?: number; autoFocus?: boolean; framed?: boolean; reach?: MutableRefObject<EditorHandle | null> }): ReactNode {
  const own = useRef<EditorHandle | null>(null);
  const handle = reach ?? own;
  const press = (event: MouseEvent<HTMLDivElement>): void => {
    const pressed = event.target as Element;
    if (onChange !== undefined && event.currentTarget.contains(pressed) && pressed.closest(".ProseMirror, textarea, button, a, input, .te-bar") === null) handle.current?.focus("end");
  };
  const ghost = outline ?? (placeholder === undefined ? undefined : <p>{placeholder}</p>);
  const over = most === undefined ? 0 : value.length - most;
  const doc = (
    <div className="te-doc" data-writes={onChange === undefined ? undefined : ""} data-empty={value === "" ? "" : undefined} data-framed={framed ? "" : undefined} onClick={press}>
      {ghost !== undefined && <div aria-hidden="true" className="te-text te-outline">{ghost}</div>}
      <div>
        <TextEditor box label={label} value={value} handle={handle} autoFocus={autoFocus} {...(onChange !== undefined && { onChange })} />
      </div>
    </div>
  );
  if (over <= 0) return doc;
  return (
    <>
      {doc}
      <Text role="small" tone="danger" as="p">{`${over} characters over the limit of ${most}.`}</Text>
    </>
  );
}
