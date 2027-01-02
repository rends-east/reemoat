import type { ReactNode, RefObject } from "react";
import { Floating } from "./Floating.js";
import type { Rect } from "./place.js";

const FORM = "px-2 py-1 [&_[data-dense]]:min-h-7.5! [&_[data-dense]]:py-1! [&_[data-dense]]:after:hidden [&_[data-dense]]:[@media(pointer:coarse)]:min-h-11!";

export function Popover({
  anchor,
  at,
  label,
  align = "left",
  width,
  onClose,
  initialFocus,
  holds = "content",
  children,
}: {
  anchor?: RefObject<Element | null>;
  at?: { x: number; y: number } | Rect;
  label: string;
  align?: "left" | "right";
  width?: string;
  onClose: () => void;
  initialFocus?: (panel: HTMLElement) => HTMLElement | null;
  holds?: "rows" | "content" | "form";
  children: ReactNode;
}): ReactNode {
  return (
    <Floating pad={holds === "content" ? "content" : "rows"} anchor={anchor} at={at} role="dialog" label={label} align={align} width={width} onClose={onClose} {...(initialFocus === undefined ? {} : { initialFocus })}>
      {holds === "form" ? <div className={FORM}>{children}</div> : children}
    </Floating>
  );
}
