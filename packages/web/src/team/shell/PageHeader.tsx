import { hinted } from "../shortcuts";
import { Inline, UnreadCount } from "@reemoat/ui";
import { useChats } from "../chat/box";
import { useDisplay } from "../inbox/display";
import { countFigure, navCounts } from "./counts";
import { Menu as MenuGlyph, PanelLeftOpen } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";
import { IconButton } from "../../ui/bits";
import { PageHeader as UiPageHeader } from "@reemoat/ui";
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
  const { state, store } = useApp();
  const { chats } = useChats(store.chat);
  const { badge } = useDisplay(state.workspace?.id);
  const burger = navCounts(state, chats?.reduce((sum, chat) => sum + chat.unread, 0) ?? 0, null, badge).burger;
  return (
    <span className="relative flex">
      <IconButton icon={MenuGlyph} label={burger > 0 ? `Open navigation, ${burger} waiting` : "Open navigation"} size="bar" onClick={onClick} />
      {burger > 0 && (
        <span aria-hidden="true" className="pointer-events-none absolute -top-1 left-7">
          <UnreadCount tone="nav">{countFigure(burger)}</UnreadCount>
        </span>
      )}
    </span>
  );
}

/** One height on every page: the panel's button where needed, the title, then the page's own acts. */
export function PageHeader({ title, children, back, plain = false }: { title: ReactNode; children?: ReactNode; back?: ReactNode; plain?: boolean }): ReactNode {
  const shell = useShell();
  const lead = (
    <>
      {back}
      {back === undefined && shell.phone && (
        <Inline gap="xs">
          <NavButton onClick={shell.openDrawer} />
          <span aria-hidden="true" />
        </Inline>
      )}
      {!shell.phone && shell.collapsed && shell.hasPanel && <IconButton icon={PanelLeftOpen} label="Show side panel" title={hinted("Show side panel", "panel")} size="nav" onClick={shell.expand} />}
    </>
  );
  return <UiPageHeader lead={lead} title={title} acts={children} plain={plain} />;
}
