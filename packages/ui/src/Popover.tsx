import type { ReactNode, RefObject } from "react";
import { Floating } from "./Floating.js";

/** A dialog-role panel at its button (or at a point), flipped, pushed inside the window and scrolling in the room it has; a sheet under 640px. */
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
  /** Where focus lands once placed; the first control by default, null leaves it where it was. */
  initialFocus?: (panel: HTMLElement) => HTMLElement | null;
  /** What stands in it: a list of rows has 4 round it, anything else 16. */
  holds?: "rows" | "content";
  children: ReactNode;
}): ReactNode {
  return (
    <Floating pad={holds} anchor={anchor} at={at} role="dialog" label={label} align={align} width={width} onClose={onClose} {...(initialFocus === undefined ? {} : { initialFocus })}>
      {children}
    </Floating>
  );
}
