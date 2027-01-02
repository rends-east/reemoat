import type { ReactNode } from "react";
import { GAP_COL, type Gap } from "./space.js";

export const COLUMN_WIDTH = { form: "w-full max-w-120", wide: "w-full max-w-160" } as const;

const ALIGN = { stretch: "items-stretch", start: "items-start", center: "items-center", end: "items-end" } as const;

export function Stack({ gap = "s", align = "stretch", width, children }: { gap?: Gap; align?: keyof typeof ALIGN; width?: keyof typeof COLUMN_WIDTH; children: ReactNode }): ReactNode {
  return <div data-gap={gap} className={`flex min-w-0 flex-col [&>[data-titled]:not(:first-child)]:mt-4 ${GAP_COL[gap]} ${ALIGN[align]} ${width === undefined ? "" : COLUMN_WIDTH[width]}`}>{children}</div>;
}

export function Blocks({ children }: { children: ReactNode }): ReactNode {
  return <div data-blocks="" className="flex min-w-0 flex-col">{children}</div>;
}
