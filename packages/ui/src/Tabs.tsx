import { useEffect, useRef, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import { Dot } from "./Dot.js";
import { IconButton } from "./IconButton.js";
import { SearchInput } from "./SearchInput.js";
import { TAB_RING } from "./tabRing.js";

export interface TabItem<T extends string> {
  value: T;
  label: string;
  lead?: ReactNode;
  count?: number;
  dot?: boolean;
}

export const TAB_WORD = "text-sm font-medium";
export const TAB_BOX = "border-b-2 border-transparent";
export const TAB_INK = "border-brand";

const INSET = { none: "", sides: "px-4", heading: "sm:pl-4", title: "pt-2 pr-2 pl-2 sm:pr-4 sm:pl-4 [&>*]:pl-2 sm:[&>*]:pl-1 [@media(pointer:coarse)]:pt-1" } as const;

export function Tabs<T extends string>({
  label,
  items,
  value,
  onChange,
  idOf,
  end,
  search,
  bare = false,
  inset = "none",
}: {
  label: string;
  items: readonly TabItem<T>[];
  value: T;
  onChange: (next: T) => void;
  idOf?: (value: T) => string;
  end?: ReactNode;
  search?: { label: string; value: string; onChange: (next: string) => void } | undefined;
  bare?: boolean;
  inset?: keyof typeof INSET;
}): ReactNode {
  const list = useRef<HTMLDivElement | null>(null);
  const [opened, setOpened] = useState(false);
  const ended = end !== undefined && end !== false && end !== null;
  const covered = search !== undefined && opened ? "invisible" : "";
  useEffect(() => {
    const box = list.current;
    const item = box?.querySelector<HTMLElement>("[aria-selected=true]");
    if (box === null || box === undefined || item === null || item === undefined || box.scrollWidth <= box.clientWidth) return;
    box.scrollLeft += item.getBoundingClientRect().left - box.getBoundingClientRect().left - (box.clientWidth - item.offsetWidth) / 2;
  }, [value]);
  const move = (from: number, step: number): void => {
    const next = items[(from + step + items.length) % items.length];
    if (next === undefined) return;
    onChange(next.value);
    list.current?.querySelector<HTMLElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus();
  };
  return (
    <div data-tabs={bare ? "bare" : ""} className={`flex min-w-0 ${bare ? "h-full" : search !== undefined ? `relative w-full items-stretch ${ended ? "flex-wrap sm:flex-nowrap" : ""}` : "w-full flex-col sm:flex-row sm:items-stretch"}`}>
      <div className={`flex min-w-0 ${bare ? "flex-1" : search !== undefined ? "flex-[0_1_auto]" : "sm:flex-1"} ${INSET[inset]} ${covered}`}>
        <div className="flex min-w-0 flex-1">
          <div ref={list} role="tablist" aria-label={label} className="no-scrollbar -mx-1 -mt-1 -mb-1 flex min-w-0 gap-6 overflow-x-auto overscroll-x-contain px-1 pt-1 pb-1">
            {items.map((item, index) => {
              const chosen = item.value === value;
              return (
                <button
                  key={item.value}
                  type="button"
                  role="tab"
                  id={idOf?.(item.value)}
                  aria-selected={chosen}
                  data-value={item.value}
                  tabIndex={chosen ? 0 : -1}
                  onClick={(event) => {
                    event.currentTarget.focus({ preventScroll: true });
                    onChange(item.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowRight") (event.preventDefault(), move(index, 1));
                    else if (event.key === "ArrowLeft") (event.preventDefault(), move(index, -1));
                  }}
                  className={`tap ${TAB_RING} inline-flex shrink-0 items-center justify-center gap-1 self-end ${TAB_BOX} ${TAB_WORD} text-faint hover:text-fg aria-selected:border-brand aria-selected:text-fg ${
                    bare ? "h-full min-h-9 translate-y-px" : "h-9"
                  } [@media(pointer:coarse)]:min-h-11`}
                >
                  {item.lead}
                  {item.label}
                  {item.count !== undefined && <span className="text-xs text-faint tabular-nums">{item.count}</span>}
                  {item.dot === true && (
                    <span className="flex items-center">
                      <span className="sr-only">changed</span>
                      <Dot />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      {ended && <div data-under-tabs={search === undefined ? undefined : ""} className={`flex shrink-0 items-center pt-2 sm:pt-0 sm:pl-4 ${covered} ${search === undefined ? "" : "order-last w-full sm:order-none sm:w-auto"}`}>{end}</div>}
      {search !== undefined && (
        <div className={`@container ml-4 flex min-w-10 flex-[1_1_0] items-center justify-end ${TAB_BOX}`}>
          <span className="flex @min-[7rem]:hidden">
            <IconButton icon={Search} label={search.label} size="md" round onClick={() => setOpened(true)} />
          </span>
          <div className="hidden w-full max-w-44 @min-[7rem]:block">
            <SearchInput label={search.label} value={search.value} onChange={search.onChange} size="sm" />
          </div>
        </div>
      )}
      {search !== undefined && opened && (
        <div
          className="absolute inset-0 z-10 flex items-center"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setOpened(false);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            search.onChange("");
            setOpened(false);
          }}
        >
          <div className="w-full">
            <SearchInput label={search.label} value={search.value} onChange={search.onChange} autoFocus />
          </div>
        </div>
      )}
    </div>
  );
}
