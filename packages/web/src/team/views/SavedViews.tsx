import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Badge, IconButton, TwoStep } from "../../ui/bits";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { arranged, movedIn } from "./arrange";
import { useViews } from "./box";
import { BUILTIN, BUILTIN_NAME, isBuiltin } from "./places";
import { RenameView } from "./TasksPage";

/** Every view there is for this person, with its place in the side panel. */
export function SavedViews(): ReactNode {
  const { store, state } = useApp();
  const views = useViews(store.views);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const order = arranged([...BUILTIN, ...(views.views ?? []).map((one) => one.id)], views.preferences);
  const { hidden } = views.preferences;
  const move = (index: number, by: -1 | 1): void => void store.views.arrange({ order: movedIn(order, index, index + by), hidden });
  const renamed = views.views?.find((one) => one.id === renaming);
  return (
    <>
      <PageHeader title="Views" />
      <PageBody>
        <p className="mb-3 text-sm text-muted">The order and choice here are those of your side panel. Save a new view from any list of tasks.</p>
        <ul className="divide-y divide-edge rounded-lg border border-edge">
          {order.map((id, index) => {
            const view = views.views?.find((one) => one.id === id);
            const name = isBuiltin(id) ? BUILTIN_NAME[id] : (view?.name ?? id);
            const mayChange = view !== undefined && (view.ownerId === state.me?.id || (view.visibility === "workspace" && (state.workspace?.role === "owner" || state.workspace?.role === "admin")));
            const off = hidden.includes(id);
            const pin = { type: "view" as const, id };
            return (
              <li key={id} className="flex flex-wrap items-center gap-1 px-3 py-1">
                <a href={id === "all" ? href.board : id === "mine" ? href.mine() : href.view(id)} className={`min-h-9 min-w-32 flex-1 truncate py-2 text-sm ${off ? "text-muted" : "font-medium"}`}>{name}</a>
                {view?.visibility === "workspace" && <Badge>Shared</Badge>}
                <IconButton icon={ArrowUp} label={`Move ${name} up`} size="sm" disabled={index === 0} onClick={() => move(index, -1)} />
                <IconButton icon={ArrowDown} label={`Move ${name} down`} size="sm" disabled={index === order.length - 1} onClick={() => move(index, 1)} />
                <IconButton
                  icon={off ? EyeOff : Eye}
                  label={off ? `Show ${name} in the side panel` : `Hide ${name} from the side panel`}
                  size="sm"
                  onClick={() => void store.views.arrange({ order, hidden: off ? hidden.filter((one) => one !== id) : [...hidden, id] })}
                />
                {view !== undefined && <IconButton icon={store.views.isPinned(pin) ? PinOff : Pin} label={store.views.isPinned(pin) ? `Unpin ${name}` : `Pin ${name}`} size="sm" onClick={() => void store.views.togglePin(pin)} />}
                {mayChange && <IconButton icon={Pencil} label={`Rename or share ${name}`} size="sm" onClick={() => setRenaming(id)} />}
                {mayChange && (
                  <TwoStep
                    armed={armed === id}
                    onArm={(on) => setArmed(on ? id : null)}
                    question={`Delete the view ${name}?`}
                    act={{ label: "Delete", danger: true, icon: Trash2 }}
                    onAct={() => void store.views.remove(id)}
                    rest={<IconButton icon={Trash2} label={`Delete ${name}`} size="sm" onClick={() => setArmed(id)} />}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </PageBody>
      {renamed !== undefined && <RenameView id={renamed.id} name={renamed.name} shared={renamed.visibility === "workspace"} mine={renamed.scope === "my"} onClose={() => setRenaming(null)} />}
    </>
  );
}
