import type { ReactNode } from "react";
import { Inline } from "./Inline.js";
import { Stack } from "./Stack.js";
import { Text } from "./Text.js";

const WIDTH = { text: "max-w-3xl", wide: "max-w-5xl", full: "" } as const;
/** A list or a table takes the room: 24 at the sides from 640px, where a text page has 32 and 40. */
const SIDES = { text: "px-bar-4 sm:px-bar-8 xl:px-bar-10", wide: "px-bar-4 sm:px-bar-6", full: "px-bar-4 sm:px-bar-8 xl:px-bar-10" } as const;

/** The bar over a page: 48 high, what leads it (a back or a menu button), its title, its acts. */
export function PageHeader({ lead, title, acts, plain = false }: { lead?: ReactNode; title?: ReactNode; acts?: ReactNode; plain?: boolean }): ReactNode {
  return (
    <header className={`flex h-12 shrink-0 items-center gap-2 border-b px-2 sm:px-4 ${plain ? "border-transparent" : "border-edge"}`}>
      {lead}
      <div className="flex min-w-0 flex-1 items-center gap-2 pl-1 text-sm font-semibold [&>*]:min-w-0 [&>*]:truncate">{typeof title === "string" ? <span>{title}</span> : title}</div>
      {acts !== undefined && <div className="flex shrink-0 items-center gap-1">{acts}</div>}
    </header>
  );
}

/**
 * The body of a page: centred by `width`, 24 above, 32 below (48 from 640px), 16 at the sides, 32 from 640px and 40 from 1280px; its blocks stand 16 apart and a section 32 below what is above it (48 from 1024px).
 * With a title it draws the page's own heading first; `scroll` makes the page the scroller.
 */
export function Page({
  width = "text",
  title,
  titleHidden = false,
  note,
  scope,
  acts,
  scroll = false,
  children,
}: {
  width?: keyof typeof WIDTH;
  title?: string;
  titleHidden?: boolean;
  note?: ReactNode;
  scope?: string;
  acts?: ReactNode;
  scroll?: boolean;
  children: ReactNode;
}): ReactNode {
  const showTitle = title !== undefined && !titleHidden;
  const bare = !showTitle && note === undefined && scope === undefined;
  const head = showTitle || note !== undefined || scope !== undefined;
  const body = (
    <div className={`relative mx-auto w-full ${WIDTH[width]} ${SIDES[width]} pt-6 pb-8 sm:pb-12`}>
      {title !== undefined && titleHidden && <h1 className="sr-only">{title}</h1>}
      <div className="flex min-w-0 flex-col gap-4 [&>[data-titled]:not(:first-child)]:mt-4 [&>section:not(:first-child)]:mt-4 [&>[data-card]:not(:first-child)]:mt-4 [&>[data-card]:not(:last-child)+*]:mt-4">
        {bare && acts !== undefined && (
          <div className="flex justify-end [&:not(:has(button,a))]:absolute [&:not(:has(button,a))]:top-1 [&:not(:has(button,a))]:right-4">
            <Inline gap="xs">{acts}</Inline>
          </div>
        )}
        {head && (
          <Inline gap="s" align="start" wrap>
            <div className={`min-w-0 flex-1 ${note !== undefined ? "basis-full sm:basis-48" : "basis-48"}`}>
              <Stack gap="2xs">
                {(showTitle || scope !== undefined) && (
                  <div className="flex min-h-9 flex-wrap items-center gap-2">
                    {showTitle && title !== undefined && <Text role="display" as="h1">{title}</Text>}
                    {scope !== undefined && <Text role="caption" tone="muted" weight={500}>{scope}</Text>}
                  </div>
                )}
                {note !== undefined && <Text tone="muted" as="p">{note}</Text>}
              </Stack>
            </div>
            {acts !== undefined && <Inline gap="xs">{acts}</Inline>}
          </Inline>
        )}
        <div
          className={`flex min-w-0 flex-col gap-4 [&>[data-titled]:not(:first-child)]:mt-4 [&>section:not(:first-child)]:mt-4 [&>[data-card]:not(:first-child)]:mt-4 [&>[data-card]:not(:last-child)+*]:mt-4 ${
            head ? "mt-4 lg:mt-8 has-[>:first-child:is([role=tablist],[role=radiogroup])]:mt-0 has-[>:first-child>:first-child:is([role=tablist],[role=radiogroup])]:mt-0 has-[>[data-head-tabs]:first-child]:mt-0" : ""
          }`}
        >
          {children}
        </div>
      </div>
    </div>
  );
  return scroll ? <div className="relative min-h-0 flex-1 overflow-y-auto">{body}</div> : body;
}
