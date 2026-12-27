import type { ReactNode } from "react";
import { GAP_COL, type Gap } from "./space.js";

export const COLUMN_WIDTH = { form: "w-full max-w-120", wide: "w-full max-w-160" } as const;

const ALIGN = { stretch: "items-stretch", start: "items-start", center: "items-center", end: "items-end" } as const;

/** A column. The distance between its children is its own; they carry none. `width` makes it a form's column: 480, or 640 for a text that is a page's own business, and what it holds fills it. */
export function Stack({ gap = "s", align = "stretch", width, children }: { gap?: Gap; align?: keyof typeof ALIGN; width?: keyof typeof COLUMN_WIDTH; children: ReactNode }): ReactNode {
  return <div className={`flex min-w-0 flex-col [&>[data-titled]:not(:first-child)]:mt-4 ${GAP_COL[gap]} ${ALIGN[align]} ${width === undefined ? "" : COLUMN_WIDTH[width]}`}>{children}</div>;
}
