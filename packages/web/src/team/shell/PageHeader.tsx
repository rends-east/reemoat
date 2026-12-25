import { Menu as MenuGlyph, PanelLeftOpen } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";
import { IconButton } from "../../ui/bits";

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

/** One height on every page: the panel's button where needed, the title, then the page's own acts. */
export function PageHeader({ title, children, back }: { title: ReactNode; children?: ReactNode; back?: ReactNode }): ReactNode {
  const shell = useShell();
  return (
    <header className="flex h-12 shrink-0 items-center gap-1.5 border-b border-edge px-2 sm:px-3">
      {back}
      {back === undefined && shell.phone && <IconButton icon={MenuGlyph} label="Open navigation" size="bar" onClick={shell.openDrawer} />}
      {!shell.phone && shell.collapsed && shell.hasPanel && <IconButton icon={PanelLeftOpen} label="Show side panel" size="nav" onClick={shell.expand} />}
      <div className="flex min-w-0 flex-1 items-center gap-2 pl-1 text-sm font-semibold">{title}</div>
      <div className="flex shrink-0 items-center gap-1">{children}</div>
    </header>
  );
}
