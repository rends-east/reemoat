import type { ReactNode } from "react";

const TONE = { plain: "bg-raised text-muted", strong: "bg-raised text-fg font-semibold", danger: "bg-raised text-danger", wait: "bg-wait-soft text-wait", live: "bg-live-soft text-fg" } as const;

/** A short fact about a thing, drawn beside its name: a count, a state, a role. It is not pressed. */
export function Badge({ children, tone = "plain" }: { children: ReactNode; tone?: keyof typeof TONE }): ReactNode {
  return <span title={typeof children === "string" ? children : undefined} className={`inline-flex max-w-full shrink-0 items-center rounded-sm px-2 text-2xs font-medium whitespace-nowrap ${TONE[tone]}`}><span className="truncate">{children}</span></span>;
}
