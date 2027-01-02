import { isTypingInto } from "../../keys";
import { chorded, matches } from "../shortcuts";
import { PanelLeftClose } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Panel, useWindow, Within } from "@reemoat/ui";
import { IconButton } from "../../ui/bits";
import { currentLayers, keysFree, LAYER, useDismissible } from "../../ui/overlay";
import { useMedia, usePhone, useStored } from "../hooks";
import { REVEAL_EVENT } from "../settings/reveal";
import type { Route } from "../route";
import { PANEL_WIDTH, ShellContext } from "./PageHeader";
import { Rail, SECTION_NAME } from "./Rail";
import { SidePanel } from "./SidePanel";
import { useSheet } from "./sheet";
import { useApp } from "../context";
import { revealed, setArranging, useArranging } from "../views/arranging";
import { StatusLine } from "./StatusLine";
import { Tooltips } from "./Tooltips";
import { ChatDock, ChatKeys, DockButtons, useDockable } from "../chat/ChatWindow";

const PANEL_MIN = 216;
const PANEL_MAX = 400;

export function Shell({ route, children }: { route: Route; children: ReactNode }): ReactNode {
  const phone = usePhone();
  const coarse = useMedia("(pointer: coarse)");
  const [folded, setFolded] = useStored("reemoat.team.panelFolded", "0");
  const [width, setWidth] = useStored("reemoat.team.panelWidth", String(PANEL_WIDTH));
  const [drawer, setDrawer] = useState(false);
  const hasPanel = route.section !== "chat";
  const dockable = useDockable(route, phone);
  const collapsed = folded === "1";
  const toggle = (): void => setFolded(collapsed ? "0" : "1");
  const slid = useSheet(!collapsed, hasPanel && !phone);
  const press = (): void => {
    slid.pressed();
    toggle();
  };

  useEffect(() => setDrawer(false), [route.section, route.page, route.id]);
  useDismissible("menu", () => setDrawer(false), drawer);
  const arranging = useArranging();
  const workspace = useApp().state.workspace?.id;
  useEffect(() => {
    if (route.section !== "work") setArranging(false);
  }, [route.section]);
  useEffect(() => () => setArranging(false), [workspace]);
  useEffect(() => {
    if (!arranging.reveal || route.section !== "work") return;
    if (phone) setDrawer(true);
    else setFolded("0");
    revealed();
  }, [arranging.reveal, route.section, route.page, phone]);
  const chain = useWindow(phone && drawer);
  useEffect(() => {
    const close = (): void => setDrawer(false);
    window.addEventListener(REVEAL_EVENT, close);
    return () => window.removeEventListener(REVEAL_EVENT, close);
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (matches("panel", event) && (chorded("panel") || !isTypingInto(event.target)) && keysFree(currentLayers())) {
        event.preventDefault();
        setFolded(collapsed ? "0" : "1");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const drag = useRef<{ x: number; width: number } | null>(null);
  const panelWidth = Math.min(PANEL_MAX, Math.max(PANEL_MIN, Number(width) || PANEL_WIDTH));

  const panel = (
    <Panel title={SECTION_NAME[route.section]} action={!phone && <IconButton icon={PanelLeftClose} label="Hide side panel" shortcut="panel" size="nav" onClick={press} />}>
      <SidePanel route={route} />
    </Panel>
  );

  return (
    <ShellContext.Provider value={{ phone, collapsed, hasPanel, expand: press, openDrawer: () => setDrawer(true), panelWidth, motion: slid.motion, lead: slid.lead }}>
      {!phone && <Tooltips />}
      <ChatKeys dockable={dockable} />
      <div className="relative flex h-dvh min-h-0 overflow-clip bg-ink pt-[env(safe-area-inset-top)]">
        {!phone && <Rail section={route.section} labelled={false} />}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className={`flex min-h-0 flex-1 overflow-hidden ${phone ? "" : "pt-2"}`}>
            <div className={`flex min-h-0 min-w-0 flex-1 ${phone ? "" : "mr-2 overflow-hidden rounded-lg border border-edge"}`}>
              {slid.mounted && (
                <div ref={slid.sheet} data-sheet="" inert={slid.motion === "out"} className="flex min-h-0 shrink-0">
                  <aside style={{ width: panelWidth }} className="flex min-h-0 shrink-0 flex-col">
                    {panel}
                  </aside>
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Side panel width"
                    tabIndex={0}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowLeft") setWidth(String(panelWidth - 16));
                      if (event.key === "ArrowRight") setWidth(String(panelWidth + 16));
                    }}
                    onPointerDown={(event) => {
                      event.currentTarget.setPointerCapture(event.pointerId);
                      drag.current = { x: event.clientX, width: panelWidth };
                    }}
                    onPointerMove={(event) => {
                      if (drag.current !== null) setWidth(String(drag.current.width + event.clientX - drag.current.x));
                    }}
                    onPointerUp={() => (drag.current = null)}
                    className="relative w-px shrink-0 cursor-col-resize touch-none bg-edge after:absolute after:inset-y-0 after:-inset-x-1 hover:bg-edge-strong"
                  />
                </div>
              )}
              <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-page">
                <main className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</main>
              </div>
            </div>
          </div>
          <StatusLine phone={phone} coarse={coarse} end={dockable ? <DockButtons /> : undefined} />
        </div>
      </div>
      {dockable && <ChatDock />}
      {phone && drawer && (
        <Within value={chain}>
        <div className={`fixed inset-0 ${LAYER.overlay} flex`}>
          <div className="animate-drawer flex h-full w-[min(22rem,88vw)] min-w-0 border-r border-edge bg-ink shadow-2xl">
            <div className="pt-safe pb-safe flex shrink-0 bg-ink">
              <Rail section={route.section} labelled />
            </div>
            <div className="pt-safe pb-safe flex min-w-0 flex-1 flex-col bg-panel">{hasPanel ? panel : <p className="p-4 text-sm text-muted">{SECTION_NAME[route.section]}</p>}</div>
          </div>
          <button type="button" aria-label="Close navigation" onClick={() => setDrawer(false)} className="animate-scrim flex-1 bg-scrim" />
        </div>
        </Within>
      )}
    </ShellContext.Provider>
  );
}
