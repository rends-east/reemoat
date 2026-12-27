import type { ReactNode } from "react";

const TONE = { live: "border-raised border-t-live-ink", "on-act": "border-on-act/30 border-t-on-act", "on-finish": "border-on-finish/30 border-t-on-finish" } as const;

/** Work going on right now: an arc of the aqua ink on the edge colour, or of the ink of a teal ground it stands on. */
export function Spinner({ size = 12, tone = "live" }: { size?: 12 | 16; tone?: keyof typeof TONE }): ReactNode {
  return <span aria-hidden="true" className={`inline-block shrink-0 animate-spin rounded-full border-2 ${TONE[tone]} ${size === 16 ? "size-4" : "size-3"}`} />;
}
