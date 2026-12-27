import { createContext, useContext, type ReactNode } from "react";

export type ControlSize = "sm" | "md";

/** 32 and 36, under a finger too: what the finger hits is a pad (`tapPad`), never a taller shape. */
export const CONTROL_H: Record<ControlSize, string> = {
  sm: "h-8",
  md: "h-9",
};

const Held = createContext<ControlSize | null>(null);

/** What a line of controls (`Inline controls`) says: every control in it takes this size, so a line never holds two. */
export function ControlLine({ size, children }: { size: ControlSize; children: ReactNode }): ReactNode {
  return <Held value={size}>{children}</Held>;
}

export function useControlSize(own: ControlSize | undefined): ControlSize {
  const line = useContext(Held);
  return own ?? line ?? "md";
}
