import { HeadSlot } from "./HeadActs.js";
import type { ReactNode } from "react";
import { Stack } from "./Stack.js";
import { Text } from "./Text.js";

export const HEAD_END = "[&>[data-words]:last-child]:-mr-3 [&>[data-words]:last-child]:max-w-none [&>:last-child>[data-words]:last-child]:-mr-3 [&>:last-child>[data-words]:last-child]:max-w-none";

export function Section({
  title,
  to,
  count,
  note,
  action,
  marker,
  part = false,
  children,
}: {
  title?: string;
  to?: string;
  count?: number | string;
  note?: ReactNode;
  action?: ReactNode;
  marker?: string;
  part?: boolean;
  children: ReactNode;
}): ReactNode {
  const head = title !== undefined || action !== undefined;
  return (
    <section aria-label={title} data-block="section" data-setting={marker ?? title} className="group/sec rounded-lg transition-shadow data-lit:ring-2 data-lit:ring-brand data-lit:ring-offset-4 data-lit:ring-offset-page">
      {head && (
        <div>
          <Stack gap="xs">
            <div className="flex items-center gap-2">
              <div className="flex min-h-5 min-w-0 flex-1 items-center gap-2">
                {title !== undefined && (
                  <Text role={part ? "title" : "heading"} as="h2">
                    {to === undefined ? title : <a href={to} className="tap relative rounded-sm hover:underline after:absolute after:inset-x-0 after:top-1/2 after:h-11 after:-translate-y-1/2">{title}</a>}
                  </Text>
                )}
                {count !== undefined && <Text role="caption" tone="faint">{count}</Text>}
              </div>
              <div className="flex h-5 shrink-0 items-center gap-1 [&:has([data-head-slot]>button):not(:has([data-words]))]:-mr-2 [&:not(:has(button,a))]:hidden">
                <HeadSlot at="section" />
                {action !== undefined && <div className={`flex h-5 shrink-0 items-center ${HEAD_END}`}>{action}</div>}
                <HeadSlot at="section-end" />
              </div>
            </div>
            {note !== undefined && <Text role="small" tone="muted" as="p">{note}</Text>}
          </Stack>
        </div>
      )}
      <div {...(head && { "data-sec-body": "" })}>
        <Stack gap={part ? "s" : "xs"}>{children}</Stack>
      </div>
    </section>
  );
}
