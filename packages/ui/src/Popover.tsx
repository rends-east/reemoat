import type { ReactNode, RefObject } from "react";
import { Floating } from "./Floating.js";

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
  at?: { x: number; y: number };
  label: string;
  align?: "left" | "right";
  width?: string;
  onClose: () => void;
  initialFocus?: (panel: HTMLElement) => HTMLElement | null;
  holds?: "rows" | "content";
  children: ReactNode;
}): ReactNode {
  return (
    <Floating pad={holds} anchor={anchor} at={at} role="dialog" label={label} align={align} width={width} onClose={onClose} {...(initialFocus === undefined ? {} : { initialFocus })}>
      {children}
    </Floating>
  );
}
