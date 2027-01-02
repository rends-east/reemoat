import { HEAD_END } from "./Section.js";
import { useEffect, useRef, type ReactNode } from "react";
import "./leastLetters.js";
import { watchFoot } from "./footRoom.js";
import { HeadSlot } from "./HeadActs.js";
import { Inline } from "./Inline.js";
import { Stack } from "./Stack.js";
import { Text } from "./Text.js";

const WIDTH = { text: "max-w-3xl", wide: "", full: "" } as const;
const TABS_FIRST = "has-[>div:first-of-type>:first-child>[data-tabs]:first-child]:pt-2 has-[>div:first-of-type>:first-child>:first-child>[data-tabs]:first-child]:pt-2 [@media(pointer:coarse)]:has-[>div:first-of-type>:first-child>[data-tabs]:first-child]:pt-1 [@media(pointer:coarse)]:has-[>div:first-of-type>:first-child>:first-child>[data-tabs]:first-child]:pt-1";
const SIDES = { text: "px-bar-4 sm:px-bar-8 xl:px-bar-10", wide: "px-bar-4 sm:px-bar-5", full: "px-bar-4 sm:px-bar-8 xl:px-bar-10" } as const;

export function PageHeader({ lead, title, acts, plain = false }: { lead?: ReactNode; title?: ReactNode; acts?: ReactNode; plain?: boolean }): ReactNode {
  return (
    <header className={`flex h-12 shrink-0 items-center gap-2 border-b px-2 sm:px-4 ${plain ? "border-transparent" : "border-edge"}`}>
      {lead}
      <div className="flex min-w-0 flex-1 items-center gap-2 self-stretch pl-1 text-sm font-semibold [&>*]:min-w-0 [&>*]:truncate [&>:first-child:has(>button:first-child)]:overflow-visible! [&>:first-child>button:first-child]:-ml-2 [&>:first-child>button:first-child]:max-w-[calc(100%+0.5rem)] [&>button:first-child]:-ml-2">{typeof title === "string" ? <span>{title}</span> : title}</div>
      <div className="flex shrink-0 items-center gap-1 [&:not(:has(button,a))]:hidden">
        <HeadSlot at="page" />
        {acts}
        <HeadSlot at="page-end" />
      </div>
    </header>
  );
}

export function Page({
  width = "text",
  title,
  titleHidden = false,
  note,
  scope,
  acts,
  scroll = false,
  pulls = false,
  foot,
  blocks = false,
  children,
}: {
  width?: keyof typeof WIDTH;
  title?: string;
  titleHidden?: boolean;
  note?: ReactNode;
  scope?: string;
  acts?: ReactNode;
  scroll?: boolean;
  pulls?: boolean;
  foot?: "room";
  blocks?: boolean;
  children: ReactNode;
}): ReactNode {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => (foot === "room" && box.current !== null ? watchFoot(box.current) : undefined), [foot, scroll]);
  const showTitle = title !== undefined && !titleHidden;
  const bare = !showTitle && note === undefined && scope === undefined;
  const head = showTitle || note !== undefined || scope !== undefined;
  const body = (
    <div data-page={width} className={`relative mx-auto w-full ${WIDTH[width]} ${SIDES[width]} pt-6 pb-8 sm:pb-12 ${head ? "" : TABS_FIRST}`}>
      {title !== undefined && titleHidden && <h1 className="sr-only">{title}</h1>}
      <div data-gap="s" className="flex min-w-0 flex-col gap-4 [&>[data-titled]:not(:first-child)]:mt-4 [&>section:not(:first-child)]:mt-4 [&>[data-card]:not(:first-child)]:mt-4 [&>[data-card]:not(:last-child)+*]:mt-4">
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
                    {scope !== undefined && <span data-scope=""><Text role="caption" tone="muted" weight={500}>{scope}</Text></span>}
                  </div>
                )}
                {note !== undefined && <Text tone="muted" as="p">{note}</Text>}
              </Stack>
            </div>
            {acts !== undefined && <div className={`flex min-w-0 items-center ${HEAD_END}`}>{acts}</div>}
          </Inline>
        )}
        {blocks ? (
          <div data-blocks={head ? "head" : ""} className="flex min-w-0 flex-col">
            {children}
          </div>
        ) : (
          <div
            data-gap="s"
            className={`flex min-w-0 flex-col gap-4 [&>[data-titled]:not(:first-child)]:mt-4 [&>section:not(:first-child)]:mt-4 [&>[data-card]:not(:first-child)]:mt-4 [&>[data-card]:not(:last-child)+*]:mt-4 ${
              head ? "mt-4 lg:mt-8 has-[>:first-child:is([data-tabs],[role=radiogroup])]:mt-0 has-[>:first-child>:first-child:is([data-tabs],[role=radiogroup])]:mt-0 has-[>[data-head-tabs]:first-child]:mt-0" : ""
            }`}
          >
            {children}
          </div>
        )}
      </div>
    </div>
  );
  return scroll ? <div ref={box} data-room="" data-pulls={pulls ? "" : undefined} className="relative min-h-0 flex-1 overflow-y-auto">{body}</div> : body;
}
