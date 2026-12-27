import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Badge, Icon, IconButton } from "../../ui/bits";
import { RowActions } from "../../ui/kit/RowActions";
import type { MenuItem } from "../../ui/kit/menuModel";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { ConfirmAct } from "../settings/kit";
import { arranged, movedIn } from "./arrange";
import { useViews } from "./box";
import { BUILTIN, BUILTIN_NAME, isBuiltin } from "./places";
import { RenameView } from "./TasksPage";

/** Every view there is for this person, with its place in the side panel. */
export function SavedViews(): ReactNode {
  const { store, state } = useApp();
  const views = useViews(store.views);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [carried, setCarried] = useState<{ from: number; to: number } | null>(null);
  const list = useRef<HTMLUListElement | null>(null);
  const order = arranged([...BUILTIN, ...(views.views ?? []).map((one) => one.id)], views.preferences);
  const { hidden } = views.preferences;
  const shown = carried === null ? order : movedIn(order, carried.from, carried.to);
  const put = (next: string[]): void => void store.views.arrange({ order: next, hidden });
  const nameOf = (id: string): string => (isBuiltin(id) ? BUILTIN_NAME[id] : (views.views?.find((one) => one.id === id)?.name ?? id));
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
      if (carried !== null && carried.from !== carried.to) put(shown);
      setCarried(null);
    },
    onPointerCancel: () => setCarried(null),
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
      if (by === 0) return;
      event.preventDefault();
      const button = event.currentTarget;
      put(movedIn(order, index, index + by));
      window.requestAnimationFrame(() => button.focus());
    },
  });
  const renamed = views.views?.find((one) => one.id === renaming);
  return (
    <>
      <PageHeader title="Views" />
      <PageBody>
        <p className="mb-3 text-sm text-muted">The order and choice here are those of your side panel. Save a new view from any list of tasks.</p>
        <ul ref={list} className="divide-y divide-edge rounded-lg bg-surface">
          {shown.map((id) => {
            const index = order.indexOf(id);
            const view = views.views?.find((one) => one.id === id);
            const name = nameOf(id);
            const mayChange = view !== undefined && (view.ownerId === state.me?.id || (view.visibility === "workspace" && (state.workspace?.role === "owner" || state.workspace?.role === "admin")));
            const off = hidden.includes(id);
            const pin = { type: "view" as const, id };
            const items: MenuItem[] = [
              ...(mayChange ? ([{ kind: "act", label: "Rename or share…", icon: Pencil, onPick: () => setRenaming(id) }] satisfies MenuItem[]) : []),
              ...(view !== undefined ? ([{ kind: "act", label: store.views.isPinned(pin) ? "Unpin" : "Pin", icon: store.views.isPinned(pin) ? PinOff : Pin, onPick: () => void store.views.togglePin(pin) }] satisfies MenuItem[]) : []),
              { kind: "act", label: "Move up", icon: ArrowUp, disabled: index === 0, onPick: () => put(movedIn(order, index, index - 1)) },
              { kind: "act", label: "Move down", icon: ArrowDown, disabled: index === order.length - 1, onPick: () => put(movedIn(order, index, index + 1)) },
              ...(mayChange ? ([{ kind: "line" }, { kind: "act", label: "Delete…", icon: Trash2, danger: true, onPick: () => setDeleting(id) }] satisfies MenuItem[]) : []),
            ];
            return (
              <li key={id} className={`group/row relative flex min-h-11 items-center gap-1 pr-14 pl-1 hover:bg-raised/60 focus-within:bg-raised/60 ${carried?.from === index ? "bg-raised" : ""}`}>
                <button type="button" aria-label={`Move ${name}; arrows move it`} {...grip(index)} className="flex h-9 w-6 shrink-0 touch-none items-center justify-center text-faint [@media(pointer:coarse)]:h-11">
                  <Icon as={GripVertical} size={14} />
                </button>
                <a href={id === "all" ? href.board : id === "mine" ? href.mine() : href.view(id)} className={`flex min-h-9 min-w-24 flex-1 items-center py-3 text-sm ${off ? "text-muted" : "font-medium"}`}><span className="truncate">{name}</span></a>
                {view?.visibility === "workspace" && <Badge>Shared</Badge>}
                <IconButton
                  icon={off ? EyeOff : Eye}
                  label={off ? `Show ${name} in the side panel` : `Hide ${name} from the side panel`}
                  size="sm"
                  onClick={() => void store.views.arrange({ order, hidden: off ? hidden.filter((one) => one !== id) : [...hidden, id] })}
                />
                <RowActions label={`Actions for ${name}`} items={items} />
              </li>
            );
          })}
        </ul>
      </PageBody>
      {renamed !== undefined && <RenameView id={renamed.id} name={renamed.name} shared={renamed.visibility === "workspace"} mine={renamed.scope === "my"} onClose={() => setRenaming(null)} />}
      {deleting !== null && <ConfirmAct title={`Delete the view ${nameOf(deleting)}?`} words="This cannot be undone." act="Delete" onAct={() => void store.views.remove(deleting)} onClose={() => setDeleting(null)} />}
    </>
  );
}
