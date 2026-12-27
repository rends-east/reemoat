import type { ReactNode } from "react";
import { ControlLine, type ControlSize } from "./controlSize.js";
import { GAP_COL, GAP_ROW, type Gap } from "./space.js";

const ALIGN = { center: "items-center", start: "items-start", end: "items-end", baseline: "items-baseline", stretch: "items-stretch" } as const;
const JUSTIFY = { start: "justify-start", between: "justify-between", end: "justify-end" } as const;

/** A row. Its children say `Grow` where they take the rest; a wrapped line stands one gap from the next. */
export function Inline({
  gap = "xs",
  align = "center",
  justify = "start",
  wrap = false,
  controls,
  children,
}: {
  gap?: Gap;
  align?: keyof typeof ALIGN;
  justify?: keyof typeof JUSTIFY;
  wrap?: boolean;
  /** The one height of every control in this line. */
  controls?: ControlSize;
  children: ReactNode;
}): ReactNode {
  const line = <div className={`flex min-w-0 ${wrap ? `flex-wrap ${GAP_COL[gap]}` : ""} ${GAP_ROW[gap]} ${ALIGN[align]} ${JUSTIFY[justify]}`}>{children}</div>;
  return controls === undefined ? line : <ControlLine size={controls}>{line}</ControlLine>;
}
