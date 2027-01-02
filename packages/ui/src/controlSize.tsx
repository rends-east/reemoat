import { createContext, useContext, type ReactNode } from "react";

export type ControlSize = "sm" | "md";

export const CONTROL_H: Record<ControlSize, string> = {
  sm: "h-6.5 [@media(pointer:coarse)]:h-8",
  md: "h-7.5 [@media(pointer:coarse)]:h-9",
};

const Held = createContext<ControlSize | null>(null);

export function ControlLine({ size, children }: { size: ControlSize; children: ReactNode }): ReactNode {
  return <Held value={size}>{children}</Held>;
}

export function useControlSize(own: ControlSize | undefined): ControlSize {
  const line = useContext(Held);
  return own ?? line ?? "md";
}
