import type { ReactNode } from "react";
import { Text } from "./Text.js";

/** A list of choices at the left and what the chosen one holds at the right, each scrolling on its own; `only` draws one of them, on a phone. */
export function Panes({ label, list, only, children }: { label: string; list: ReactNode; only?: "list" | "body"; children?: ReactNode }): ReactNode {
  return (
    <div className="flex min-h-0 flex-1">
      {only !== "body" && (
        <ul aria-label={label} className={`flex min-h-0 flex-col gap-1 overflow-y-auto p-bar-2 ${only === "list" ? "w-full" : "w-64 shrink-0 border-r border-edge"}`}>
          {list}
        </ul>
      )}
      {only !== "list" && <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>}
    </div>
  );
}

/** One choice: a name, a word beside it, and small lines under them. */
export function PaneRow({ title, tag, lines, current, onPress, children }: { title: string; tag?: string; lines: readonly string[]; current: boolean; onPress: () => void; children?: ReactNode }): ReactNode {
  return (
    <li className={`relative rounded-md px-2 py-2 ${current ? "bg-raised" : "[@media(hover:hover)]:hover:bg-raised"}`}>
      <button type="button" aria-current={current ? "true" : undefined} onClick={onPress} className="tap flex min-h-11 w-full min-w-0 flex-col justify-center rounded-sm text-left after:absolute after:inset-0">
        <span className="flex items-baseline gap-2">
          <Text weight={500}>{title}</Text>
          {tag !== undefined && <Text role="caption" tone="muted">{tag}</Text>}
        </span>
        {lines.map((line, at) => (
          <span key={at} className="flex w-full min-w-0" title={line}>
            <Text role="caption" tone="muted" truncate>{line}</Text>
          </span>
        ))}
      </button>
      {children !== undefined && <span className="relative z-10 flex">{children}</span>}
    </li>
  );
}
