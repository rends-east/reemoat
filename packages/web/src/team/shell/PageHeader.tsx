import { Inline, UnreadCount } from "@reemoat/ui";
import { useChats } from "../chat/box";
import { useDisplay } from "../inbox/display";
import { countFigure, navCounts } from "./counts";
import { Menu as MenuGlyph, PanelLeftOpen } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";
import { IconButton } from "../../ui/bits";
import { PageHeader as UiPageHeader } from "@reemoat/ui";
import { useApp } from "../context";
import type { Sheet } from "./sheet";

export const PANEL_WIDTH = 268;

export interface ShellState {
  phone: boolean;
  collapsed: boolean;
  hasPanel: boolean;
  expand(): void;
  motion?: Sheet;
  lead?(element: HTMLElement | null): (() => void) | undefined;
  openDrawer(): void;
  panelWidth?: number;
}

export const ShellContext = createContext<ShellState>({ phone: false, collapsed: false, hasPanel: false, expand: () => {}, openDrawer: () => {} });

export const useShell = (): ShellState => useContext(ShellContext);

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
      {!shell.phone && (shell.collapsed || shell.motion === "in") && shell.hasPanel && (
        <span ref={shell.lead} inert={shell.motion === "in"} className={`flex shrink-0 justify-end ${shell.motion ? "overflow-clip" : ""}`}>
          <IconButton icon={PanelLeftOpen} label="Show side panel" shortcut="panel" size="nav" onClick={shell.expand} />
        </span>
      )}
    </>
  );
  return <UiPageHeader lead={lead} title={title} acts={children} plain={plain} />;
}
