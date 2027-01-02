import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Bin, RotateBackGlyph } from "./glyphs.js";
import { IconButton } from "./IconButton.js";

type Place = "page" | "section";
export type HeadPlace = Place | `${Place}-end`;

const Off = createContext(false);

export function HeadOff({ off, children }: { off: boolean; children: ReactNode }): ReactNode {
  return <Off value={off}>{children}</Off>;
}

export function HeadSlot({ at }: { at: HeadPlace }): ReactNode {
  return <span data-head-slot={at} className="contents" />;
}

function InHead({ at, children }: { at: HeadPlace; children: ReactNode }): ReactNode {
  const off = useContext(Off);
  const mark = useRef<HTMLSpanElement>(null);
  const [slot, setSlot] = useState<Element | null>(null);
  useLayoutEffect(() => {
    const from = mark.current;
    if (off || from === null) return setSlot(null);
    const seek = (box: Element): Element | null => box.querySelector(`[data-head-slot="${at}"]`);
    const section = at.startsWith("section");
    const box = from.closest(section ? "section" : "[role=dialog]");
    let found = box === null ? null : seek(box);
    if (box === null && !section) for (let up = from.parentElement; up !== null && found === null; up = up.parentElement) found = seek(up);
    setSlot(found);
  });
  return (
    <>
      <span ref={mark} hidden />
      {slot !== null && createPortal(children, slot)}
    </>
  );
}

export function UndoAct({ label = "Undo changes", at = "page", onPress }: { label?: string; at?: Place; onPress: () => void }): ReactNode {
  return (
    <InHead at={at}>
      <IconButton icon={RotateBackGlyph} label={label} size="sm" onClick={onPress} />
    </InHead>
  );
}

export function DeleteAct({ label, at = "page", onPress }: { label: string; at?: Place; onPress: () => void }): ReactNode {
  return (
    <InHead at={`${at}-end`}>
      <IconButton icon={Bin} label={label} kind="remove" size="sm" onClick={onPress} />
    </InHead>
  );
}
