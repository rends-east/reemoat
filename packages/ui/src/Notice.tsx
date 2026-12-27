import type { ReactNode } from "react";
import { Dot } from "./Dot.js";
import { Inline } from "./Inline.js";
import { Stack } from "./Stack.js";

const GLYPH = {
  info: "M12 16v-4M12 8h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z",
  warn: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  wait: "M12 8v4l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z",
} as const;

/** A standing state with, where it has one, the act that answers it under its words;  that is not an error line under a field: a warning is read out, and what is wrong is red only when it failed. */
export function Notice({ tone = "info", action, children }: { tone?: keyof typeof GLYPH; action?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <div role={tone === "warn" || tone === "wait" ? "status" : undefined} className="rounded-tile bg-fill px-4 py-3 text-sm leading-5 text-fg contrast-more:border contrast-more:border-edge-strong">
      <Inline gap="xs" align="start">
        {tone !== "wait" && (
          <span className="inline-flex h-5 shrink-0 items-center text-muted">
            <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={GLYPH[tone]} />
            </svg>
          </span>
        )}
        <div className="min-w-0 flex-1">
          {action === undefined ? (
            children
          ) : (
            <Stack gap="xs" align="start">
              <div>{children}</div>
              {action}
            </Stack>
          )}
        </div>
        {tone === "wait" && <span className="inline-flex h-5 shrink-0 items-center"><Dot /></span>}
      </Inline>
    </div>
  );
}
