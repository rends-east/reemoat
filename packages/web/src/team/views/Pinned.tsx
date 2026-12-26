import { FolderClosed, GripVertical, LayoutGrid, ListChecks, PinOff } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Icon, IconButton } from "../../ui/bits";
import { useApp } from "../context";
import { go, href, type Route } from "../route";
import { movedIn } from "./arrange";
import { useViews } from "./box";
import { BUILTIN_NAME, isBuiltin } from "./places";

/** The person's own pins, in their own order: dragged by the handle, or moved on it with the arrows. */
export function Pinned({ route }: { route: Route }): ReactNode {
  const { store, state } = useApp();
  const views = useViews(store.views);
  const list = useRef<HTMLUListElement | null>(null);
  const [carried, setCarried] = useState<{ from: number; to: number } | null>(null);
  const tasks = new Map(state.tasks.map((task) => [task.id, task.title]));
  const rows = [...views.pins]
    .sort((a, b) => a.position - b.position)
    .flatMap((pin) => {
      const name =
        pin.type === "task" ? tasks.get(pin.id)
        : pin.type === "project" ? state.projects.find((one) => one.id === pin.id)?.name
        : isBuiltin(pin.id) ? BUILTIN_NAME[pin.id] : views.views?.find((one) => one.id === pin.id)?.name;
      const to = pin.type === "task" ? href.task(pin.id) : pin.type === "project" ? href.projectTasks(pin.id) : href.view(pin.id);
      const icon = pin.type === "task" ? ListChecks : pin.type === "project" ? FolderClosed : LayoutGrid;
      return name === undefined ? [] : [{ pin, name, to, icon }];
    });
  if (rows.length === 0) return null;
  const order = carried === null ? rows : movedIn(rows, carried.from, carried.to);
  // Those not listed here keep their places after the rest.
  const put = (next: typeof rows): void => void store.views.orderPins([...next.map((one) => one.pin), ...views.pins.filter((pin) => !rows.some((one) => one.pin === pin))]);
  const under = (y: number): number => {
    const items = [...(list.current?.children ?? [])];
    const at = items.findIndex((item) => y < item.getBoundingClientRect().bottom);
    return at < 0 ? items.length - 1 : at;
  };
  const grip = (index: number) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      setCarried({ from: index, to: index });
    },
    onPointerMove: (event: PointerEvent) => {
      if (carried !== null) setCarried({ from: carried.from, to: under(event.clientY) });
    },
    onPointerUp: () => {
      if (carried !== null && carried.from !== carried.to) put(order);
      setCarried(null);
    },
    onPointerCancel: () => setCarried(null),
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
      if (by === 0) return;
      event.preventDefault();
      const button = event.currentTarget;
      put(movedIn(rows, index, index + by));
      window.requestAnimationFrame(() => button.focus());
    },
  });
  return (
    <>
      <h3 className="mt-3 flex min-h-8 items-center px-2 text-2xs font-semibold text-faint">Pinned</h3>
      <ul ref={list}>
        {order.map((row, index) => {
          const active = window.location.hash === row.to;
          return (
            <li key={`${row.pin.type}:${row.pin.id}`} className={`group mb-0.5 flex min-h-8 items-center rounded-md [@media(pointer:coarse)]:min-h-11 ${active ? "bg-raised font-medium" : "hover:bg-raised/60"}`}>
              <button type="button" aria-label={`Move ${row.name}; arrows move it`} {...grip(index)} className="flex h-8 w-5 shrink-0 touch-none items-center justify-center text-faint">
                <Icon as={GripVertical} size={12} />
              </button>
              <button type="button" onClick={() => go(row.to)} aria-current={active && route.section === "work" ? "page" : undefined} className="tap flex min-w-0 flex-1 items-center gap-2 py-1 text-left text-sm">
                <Icon as={row.icon} size={14} className="text-muted" />
                <span className="truncate">{row.name}</span>
              </button>
              <span className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(pointer:coarse)]:opacity-100">
                <IconButton icon={PinOff} label={`Unpin ${row.name}`} size="sm" onClick={() => void store.views.togglePin(row.pin)} />
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
