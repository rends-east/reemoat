import type { ReactNode } from "react";

/** A code is compared character by character: mono, a step under the sans around it, and never broken at its hyphen. */
export const CODE = "font-mono text-2xs whitespace-nowrap";

/** The same code where it is the thing on the screen, read out from one device to the next. */
export const APPROVAL_CODE = "font-mono text-sm font-medium tracking-wide whitespace-nowrap";

/** What letting a device in rests on: its own screen shows the same code, under Settings → Devices (Q1.656). */
export function approveOnly(code: string | null): ReactNode {
  if (code === null) return "Only if it shows this same code.";
  return (
    <>
      Only if it shows <span className={CODE}>{code}</span>.
    </>
  );
}
