import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, Pencil, Trash2 } from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Text, useReorder } from "@reemoat/ui";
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
import { ProjectName } from "../projects/ProjectName";

/** Every view there is for this person, with its place in the side panel. */
export function SavedViews(): ReactNode {
  const { store, state } = useApp();
  const views = useViews(store.views);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const order = arranged([...BUILTIN, ...(views.views ?? []).map((one) => one.id)], views.preferences);
  const { hidden } = views.preferences;
  const put = (next: string[]): void => void store.views.arrange({ order: next });
  const nameOf = (id: string): string => (isBuiltin(id) ? BUILTIN_NAME[id] : (views.views?.find((one) => one.id === id)?.name ?? id));
  const reorder = useReorder({ ids: order, enabled: true, grip: true, onMove: put });
  const keys = (index: number) => ({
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
        <ul className="divide-y divide-edge rounded-lg bg-surface">
          {order.map((id) => {
            const index = order.indexOf(id);
            const view = views.views?.find((one) => one.id === id);
            const name = nameOf(id);
            const mayChange = view !== undefined && (view.ownerId === state.me?.id || (view.visibility === "workspace" && (state.workspace?.role === "owner" || state.workspace?.role === "admin")));
            const off = hidden.includes(id);
            const project = view?.projectId == null ? undefined : state.projects.find((one) => one.id === view.projectId);
            const items: MenuItem[] = [
              ...(mayChange ? ([{ kind: "act", label: "Rename or share…", icon: Pencil, onPick: () => setRenaming(id) }] satisfies MenuItem[]) : []),
              { kind: "act", label: "Move up", icon: ArrowUp, disabled: index === 0, onPick: () => put(movedIn(order, index, index - 1)) },
              { kind: "act", label: "Move down", icon: ArrowDown, disabled: index === order.length - 1, onPick: () => put(movedIn(order, index, index + 1)) },
              ...(mayChange ? ([{ kind: "line" }, { kind: "act", label: "Delete…", icon: Trash2, danger: true, onPick: () => setDeleting(id) }] satisfies MenuItem[]) : []),
            ];
            return (
              <li key={id} {...reorder.item(id)} className={`group/row relative flex min-h-11 items-center gap-1 pr-14 pl-1 hover:bg-raised/60 focus-within:bg-raised/60 ${reorder.dragging === id ? "bg-raised" : ""}`}>
                <button type="button" aria-label={`Move ${name}; arrows move it`} {...reorder.press(id)} {...keys(index)} className="flex h-9 w-6 shrink-0 touch-none items-center justify-center text-faint [@media(pointer:coarse)]:h-11">
                  <Icon as={GripVertical} size={14} />
                </button>
                <a href={id === "all" ? href.board : id === "mine" ? href.mine() : href.view(id)} className={`flex min-h-9 min-w-24 flex-1 items-center py-3 text-sm ${off ? "text-muted" : "font-medium"}`}><span className="truncate">{name}</span></a>
                {project !== undefined && (
                  <span className="max-w-[40%] min-w-0" title={project.name}>
                    <Text role="caption" tone="muted">
                      <ProjectName project={project} size={14} />
                    </Text>
                  </span>
                )}
                {view?.visibility === "workspace" && <Badge>Shared</Badge>}
                <IconButton
                  icon={off ? EyeOff : Eye}
                  label={off ? `Show ${name} in the side panel` : `Hide ${name} from the side panel`}
                  size="sm"
                  onClick={() => void store.views.arrange({ hidden: off ? hidden.filter((one) => one !== id) : [...hidden, id] })}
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
