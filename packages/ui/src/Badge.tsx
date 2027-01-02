import type { ReactNode } from "react";
import "./leastLetters.js";

const TONE = { plain: "bg-raised text-muted", strong: "bg-raised text-fg font-semibold", danger: "bg-raised text-danger", wait: "bg-wait-soft text-wait", live: "bg-live-soft text-fg" } as const;

export function Badge({ children, tone = "plain" }: { children: ReactNode; tone?: keyof typeof TONE }): ReactNode {
  return <span data-badge="" title={typeof children === "string" ? children : undefined} className={`inline-flex max-w-full shrink-0 items-center rounded-sm font-medium whitespace-nowrap ${TONE[tone]}`}><span className="truncate">{children}</span></span>;
}
