import type { ReactNode } from "react";

const TONE = {
  mark: "bg-mark-fill text-on-mark-fill",
  nav: "bg-count text-on-count ring-2 ring-ink",
} as const;

export function UnreadCount({ children, tone = "mark" }: { children: ReactNode; tone?: keyof typeof TONE }): ReactNode {
  const n = typeof children === "number" ? children : typeof children === "string" && /^\d+$/.test(children) ? Number(children) : null;
  const shown = n !== null && n > 99 ? "99+" : children;
  const one = n !== null ? n < 10 : typeof shown === "string" && shown.length === 1;
  return (
    <span className={`inline-flex h-4.5 shrink-0 items-center justify-center rounded-full text-2xs leading-none font-bold tabular-nums [@media(pointer:coarse)]:h-5 ${one ? "w-4.5 [@media(pointer:coarse)]:w-5" : "min-w-4.5 px-1 [@media(pointer:coarse)]:min-w-5"} ${TONE[tone]}`}>
      {shown}
    </span>
  );
}
