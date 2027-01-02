import type { ReactNode } from "react";
import { GAP_COL, GAP_ROW, type Gap } from "./space.js";

export function Grid({ gap = "s", children }: { gap?: Gap; children: ReactNode }): ReactNode {
  return <div className={`grid min-w-0 sm:grid-cols-2 ${GAP_COL[gap]} ${GAP_ROW[gap]}`}>{children}</div>;
}
