import type { ReactNode } from "react";
import { Stack } from "./Stack.js";
import { Text } from "./Text.js";

/** A heading, its count and note and one act, then what it holds 8 below. `marker` is the name a search lights it by. */
export function Section({
  title,
  count,
  note,
  action,
  marker,
  part = false,
  children,
}: {
  title?: string;
  count?: number | string;
  note?: ReactNode;
  action?: ReactNode;
  marker?: string;
  /** A page's part, which holds titled groups of its own. */
  part?: boolean;
  children: ReactNode;
}): ReactNode {
  const head = title !== undefined || action !== undefined;
  return (
    <section aria-label={title} data-setting={marker ?? title} className="group/sec rounded-lg transition-shadow data-lit:ring-2 data-lit:ring-brand data-lit:ring-offset-4 data-lit:ring-offset-ink">
      <Stack gap={part ? "s" : "xs"}>
        {head && (
          <div className="px-4">
            <Stack gap="xs">
              <div className="flex items-center gap-2">
                <div className="flex min-h-5 min-w-0 flex-1 items-center gap-2">
                  {title !== undefined && <Text role={part ? "title" : "heading"} as="h2">{title}</Text>}
                  {count !== undefined && <Text role="caption" tone="faint">{count}</Text>}
                </div>
                {action !== undefined && <div className="flex h-5 shrink-0 items-center">{action}</div>}
              </div>
              {note !== undefined && <Text role="small" tone="muted" as="p">{note}</Text>}
            </Stack>
          </div>
        )}
        {children}
      </Stack>
    </section>
  );
}
