import { Menu as MenuGlyph, PanelLeftOpen } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";
import { IconButton } from "../../ui/bits";
import { useApp } from "../context";

export interface ShellState {
  phone: boolean;
  /** The section's side panel is folded, or the section has none. */
  collapsed: boolean;
  hasPanel: boolean;
  expand(): void;
  openDrawer(): void;
}

export const ShellContext = createContext<ShellState>({ phone: false, collapsed: false, hasPanel: false, expand: () => {}, openDrawer: () => {} });

export const useShell = (): ShellState => useContext(ShellContext);

/** The phone's rail is in a drawer, so what waits there is marked on its button. */
function NavButton({ onClick }: { onClick: () => void }): ReactNode {
  const { state } = useApp();
  const unread = state.inbox?.some((row) => row.unread) === true || [...state.elsewhere].some(([id, count]) => id !== state.workspace?.id && count > 0);
  return (
    <span className="relative flex">
      <IconButton icon={MenuGlyph} label={unread ? "Open navigation, unread in the inbox" : "Open navigation"} size="bar" onClick={onClick} />
      {unread && <span aria-hidden="true" className="pointer-events-none absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-brand" />}
    </span>
  );
}

/** One height on every page: the panel's button where needed, the title, then the page's own acts. */
export function PageHeader({ title, children, back, plain = false }: { title: ReactNode; children?: ReactNode; back?: ReactNode; plain?: boolean }): ReactNode {
  const shell = useShell();
  return (
    <header className={`flex h-12 shrink-0 items-center gap-1.5 border-b px-2 sm:px-3 ${plain ? "border-transparent" : "border-edge"}`}>
      {back}
      {back === undefined && shell.phone && <NavButton onClick={shell.openDrawer} />}
      {!shell.phone && shell.collapsed && shell.hasPanel && <IconButton icon={PanelLeftOpen} label="Show side panel" size="nav" onClick={shell.expand} />}
      <div className="flex min-w-0 flex-1 items-center gap-2 pl-1 text-sm font-semibold">{title}</div>
      <div className="flex shrink-0 items-center gap-1">{children}</div>
    </header>
  );
}
