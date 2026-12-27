import type { ReactNode } from "react";
import { GAP_COL, GAP_ROW, type Gap } from "./space.js";

/** Fields side by side in two columns from 640px, one above the other below; the distance is the same both ways. */
export function Grid({ gap = "s", children }: { gap?: Gap; children: ReactNode }): ReactNode {
  return <div className={`grid min-w-0 sm:grid-cols-2 ${GAP_COL[gap]} ${GAP_ROW[gap]}`}>{children}</div>;
}
