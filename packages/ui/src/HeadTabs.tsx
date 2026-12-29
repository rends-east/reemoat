import type { ReactNode, Ref } from "react";
import { Lock, X } from "lucide-react";
import { Icon } from "./Icon.js";
import { IconButton } from "./IconButton.js";
import { LAYER } from "./layers.js";
import { Tabs, type TabItem } from "./Tabs.js";

/** The title of a page head that has tabs: the thing's mark and name, and the tabs in the same line where there is room. */
export function HeadTitle({ mark, name, locked = false, tabs }: { mark?: ReactNode; name: string; /** Only its own people see it. */ locked?: boolean; tabs?: ReactNode }): ReactNode {
  return (
    <div className="flex min-w-0 items-center gap-4">
      <span className="flex min-w-0 items-center gap-2" title={name}>
        {mark}
        <span className="truncate">{name}</span>
        {locked && (
          <span className="inline-flex shrink-0 text-muted">
            <Icon as={Lock} size={14} />
            <span className="sr-only">Private</span>
          </span>
        )}
      </span>
      {tabs !== undefined && <div className="shrink-0 font-normal [&_[role=tablist]]:border-b-0">{tabs}</div>}
    </div>
  );
}

/** The tabs of a head; `under` is their own line below it, where the name's line has no room. */
export function HeadTabs<T extends string>({ label, items, value, onChange, under = false }: { label: string; items: readonly TabItem<T>[]; value: T; onChange: (next: T) => void; under?: boolean }): ReactNode {
  const tabs = <Tabs label={label} items={items} value={value} onChange={onChange} />;
  return under ? <div className="shrink-0 px-2 sm:px-4">{tabs}</div> : tabs;
}

/** A standing state of the whole page, under its head, with the act that ends it. */
export function HeadState({ children, act }: { children: ReactNode; act?: ReactNode }): ReactNode {
  return (
    <div role="status" className="flex shrink-0 items-center gap-2 border-b border-edge px-bar-4 py-2">
      <span className="min-w-0 flex-1 text-xs text-muted">{children}</span>
      {act}
    </div>
  );
}

/** What stands beside a page: docked at the right, or laid over it from the right where there is no room. */
export function SidePane({ label, docked, over, onClose, children }: { label: string; docked: boolean; over: boolean; onClose: () => void; children: ReactNode }): ReactNode {
  if (docked) {
    return (
      <aside aria-label={label} className="relative w-80 shrink-0 overflow-y-auto border-l border-edge p-bar-4 [--pane-pad:1rem]">
        {children}
      </aside>
    );
  }
  if (!over) return null;
  return (
    <div className={`fixed inset-0 ${LAYER.overlay} flex justify-end`}>
      <button type="button" aria-label={`Close ${label.toLowerCase()}`} onClick={onClose} className="animate-scrim flex-1 bg-scrim" />
      <aside aria-label={label} className="animate-rise pt-safe w-[min(20rem,88vw)] overflow-y-auto border-l border-edge bg-page p-bar-4 shadow-2xl [--pane-pad:1rem]">
        <div className="flex justify-end pb-2">
          <IconButton icon={X} label="Close" size="md" onClick={onClose} />
        </div>
        {children}
      </aside>
    </div>
  );
}

/** A mark that is pressed to be changed: it takes the room of its drawing alone, and the pressed ground sticks out round it. `size` is the drawing's. */
export function MarkButton({ label, open, size, onClick, buttonRef, children }: { label: string; open: boolean; size: 20 | 24; onClick: () => void; buttonRef?: Ref<HTMLButtonElement>; children: ReactNode }): ReactNode {
  return (
    <span className={`relative flex shrink-0 ${size === 24 ? "size-6" : "size-5"}`}>
      <button ref={buttonRef} type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={onClick} className={`tap press absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-md hover:bg-raised aria-expanded:bg-raised ${size === 24 ? "size-9" : "size-8"} [@media(pointer:coarse)]:size-11`}>
        {children}
      </button>
    </span>
  );
}

/** A mark beside a page's title, its middle on the middle of the title's first line: as tall as that line, by the same type, padding and border. */
export function TitleMark({ bordered, children }: { /** The title is a field, which has a border. */ bordered: boolean; children: ReactNode }): ReactNode {
  return (
    <span className={`flex shrink-0 items-center py-1 text-xl ${bordered ? "border-y border-transparent" : ""}`}>
      {"\u200b"}
      {children}
    </span>
  );
}
