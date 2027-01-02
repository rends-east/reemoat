import { ArrowDown, ArrowLeft, ArrowUp, Copy, EyeClosed, Funnel, Globe, Link2, Lock, Pencil } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Bin, Icon, type MenuItem } from "@reemoat/ui";
import type { TeamView, ViewVisibility } from "@reemoat/protocol";
import { useApp } from "../context";
import { copy } from "../parts";
import { go, href, shareable, useRoute } from "../route";
import { ConfirmAct } from "../settings/kit";
import { useShell } from "../shell/PageHeader";
import { arranged, movedIn } from "./arrange";
import { askFilter, askName, type NameAt } from "./asked";
import { useViews } from "./box";
import { BUILTIN, isBuiltin } from "./places";

export const viewHref = (id: string): string => (id === "all" ? href.board : id === "mine" ? href.mine() : href.view(id));

const SEEN: Record<ViewVisibility, string> = { private: "Only me", workspace: "Everyone in the workspace" };
const SEEN_ICON = { private: Lock, workspace: Globe } as const;

export function useViewChange(): (view: TeamView | undefined) => boolean {
  const { state } = useApp();
  return (view) => view !== undefined && (view.ownerId === state.me?.id || (view.visibility === "workspace" && (state.workspace?.role === "owner" || state.workspace?.role === "admin")));
}

export function useViewMenu(from: NameAt): { items: (id: string) => MenuItem[]; dialogs: ReactNode; named: () => NameAt } {
  const { store } = useApp();
  const views = useViews(store.views);
  const shell = useShell();
  const route = useRoute();
  const mayChange = useViewChange();
  const [deleting, setDeleting] = useState<string | null>(null);
  const namedAt = (): NameAt => (shell.phone || shell.collapsed ? "head" : "row");

  const duplicate = async (view: TeamView): Promise<void> => {
    const suffix = " (copy)";
    const made = await store.views.create({
      name: `${view.name.slice(0, 80 - suffix.length)}${suffix}`,
      scope: view.scope,
      visibility: "private",
      definition: view.definition,
      ...(view.projectId !== null && { projectId: view.projectId }),
      ...(view.qualifier !== null && { qualifier: view.qualifier }),
    });
    if (made === null) return;
    go(href.view(made.id));
    askName(made.id, namedAt());
  };

  const items = (id: string): MenuItem[] => {
    const { hidden } = views.preferences;
    const all = arranged([...BUILTIN, ...(views.views ?? []).map((one) => one.id)], views.preferences);
    const listed = all.filter((one) => !hidden.includes(one));
    const at = listed.indexOf(id);
    const step = (by: -1 | 1): void => {
      const moved = movedIn(listed, at, at + by);
      void store.views.arrange({ order: all.map((one) => (listed.includes(one) ? moved.shift()! : one)) });
    };
    const view = isBuiltin(id) ? undefined : views.views?.find((one) => one.id === id);
    const may = mayChange(view);
    const out: MenuItem[] = [];
    if (view !== undefined) {
      if (may) {
        out.push({ kind: "act", label: "Edit view", icon: Funnel, onPick: () => (go(href.view(id)), askFilter(id)) });
        out.push({ kind: "act", label: "Rename", icon: Pencil, onPick: () => askName(id, from) });
      }
      out.push({ kind: "act", label: "Duplicate", icon: Copy, onPick: () => void duplicate(view) });
    }
    out.push({ kind: "act", label: "Copy link", icon: Link2, onPick: () => copy(shareable(viewHref(id)), "Link") });
    if (view !== undefined && may) {
      if (view.scope === "my") out.push({ kind: "act", label: "Visible to", icon: Lock, value: SEEN.private, hint: "A view of your own tasks is yours alone.", disabled: true, onPick: () => {} });
      else {
        out.push({
          kind: "sub",
          label: "Visible to",
          icon: SEEN_ICON[view.visibility],
          value: view.visibility === "private" ? SEEN.private : "Everyone",
          items: (["private", "workspace"] as const).map((one): MenuItem => ({
            kind: "pick",
            label: SEEN[one],
            mark: <Icon as={SEEN_ICON[one]} size={14} />,
            checked: view.visibility === one,
            onPick: () => void (view.visibility !== one && store.views.patch(id, { visibility: one })),
          })),
        });
      }
    }
    out.push(
      { kind: "act", label: "Move up", icon: ArrowUp, disabled: at <= 0, onPick: () => step(-1) },
      { kind: "act", label: "Move down", icon: ArrowDown, disabled: at < 0 || at === listed.length - 1, onPick: () => step(1) },
      { kind: "line" },
      { kind: "act", label: "Hide", icon: EyeClosed, disabled: at < 0, onPick: () => void store.views.arrange({ hidden: [...hidden, id] }) },
    );
    if (from === "head") out.push({ kind: "act", label: "Back to All tasks", icon: ArrowLeft, onPick: () => go(href.board) });
    if (may) out.push({ kind: "line" }, { kind: "act", label: "Delete view…", icon: Bin, danger: true, onPick: () => setDeleting(id) });
    return out;
  };

  const dialogs =
    deleting === null ? null : (
      <ConfirmAct
        title={`Delete the view ${views.views?.find((one) => one.id === deleting)?.name ?? ""}?`}
        words="This cannot be undone."
        act="Delete"
        onAct={() => void store.views.remove(deleting).then((done) => done && route.page === "views" && route.id === deleting && go(href.board))}
        onClose={() => setDeleting(null)}
      />
    );
  return { items, dialogs, named: namedAt };
}
