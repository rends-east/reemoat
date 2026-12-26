import { PanelLeftClose, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Icon, IconButton } from "../../ui/bits";
import { currentLayers, LAYER, shortcutsEnabled, useDismissible } from "../../ui/overlay";
import { useApp } from "../context";
import { useMedia, usePhone, useStored } from "../hooks";
import { REVEAL_EVENT } from "../settings/reveal";
import { go, href, type Route } from "../route";
import { ShellContext } from "./PageHeader";
import { Rail, SECTION_NAME } from "./Rail";
import { SidePanel } from "./SidePanel";
import { Tooltips } from "./Tooltips";

const PANEL_MIN = 200;
const PANEL_MAX = 400;

export function Shell({ route, children }: { route: Route; children: ReactNode }): ReactNode {
  const { store, state } = useApp();
  const phone = usePhone();
  const coarse = useMedia("(pointer: coarse)");
  const [folded, setFolded] = useStored("reemoat.team.panelFolded", "0");
  const [width, setWidth] = useStored("reemoat.team.panelWidth", "248");
  const [drawer, setDrawer] = useState(false);
  const hasPanel = route.section !== "chat";
  const collapsed = folded === "1";
  const toggle = (): void => setFolded(collapsed ? "0" : "1");

  useEffect(() => setDrawer(false), [route.section, route.page, route.id]);
  useDismissible("menu", () => setDrawer(false), drawer);
  // A setting found in the open section changes no address, and the drawer must still get out of its way.
  useEffect(() => {
    const close = (): void => setDrawer(false);
    window.addEventListener(REVEAL_EVENT, close);
    return () => window.removeEventListener(REVEAL_EVENT, close);
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key === "b" && shortcutsEnabled(currentLayers())) {
        event.preventDefault();
        setFolded(collapsed ? "0" : "1");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const drag = useRef<{ x: number; width: number } | null>(null);
  const panelWidth = Math.min(PANEL_MAX, Math.max(PANEL_MIN, Number(width) || 248));
  const offline = state.tasks.filter((task) => task.run?.status === "queued" && state.agents.find((agent) => agent.id === task.run?.agentId)?.online === false).length;

  const panel = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-edge pr-2 pl-4">
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{SECTION_NAME[route.section]}</h2>
        {!phone && <IconButton icon={PanelLeftClose} label="Hide side panel" size="nav" onClick={toggle} />}
      </div>
      <div className="relative min-h-0 flex-1 overflow-y-auto p-2">
        <SidePanel route={route} />
      </div>
    </div>
  );

  return (
    <ShellContext.Provider value={{ phone, collapsed, hasPanel, expand: toggle, openDrawer: () => setDrawer(true) }}>
      {!phone && <Tooltips />}
      <div className="relative flex h-dvh min-h-0 overflow-clip bg-ink pt-[env(safe-area-inset-top)]">
        {!phone && <Rail section={route.section} labelled={false} />}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className={`flex min-h-0 flex-1 overflow-hidden bg-surface ${phone ? "" : "mt-2 mr-2 rounded-lg border border-edge"}`}>
            {!phone && hasPanel && !collapsed && (
              <>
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
              </>
            )}
            <main className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</main>
          </div>
          {!phone && !coarse ? (
            <footer className="flex h-7 shrink-0 items-center gap-3 px-2 text-2xs text-muted">
              {state.live ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-fg" />
                  Live updates
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full border border-edge-strong" />
                  Live updates are down
                  <button type="button" onClick={() => store.reconnect()} className="tap inline-flex items-center gap-1 underline underline-offset-2 hover:text-fg">
                    <Icon as={RefreshCw} size={11} />
                    Reconnect
                  </button>
                </span>
              )}
              {offline > 0 && (
                <button type="button" onClick={() => go(href.section("team"))} className="tap underline underline-offset-2 hover:text-fg">
                  {offline} {offline === 1 ? "run is" : "runs are"} waiting for an offline machine
                </button>
              )}
            </footer>
          ) : (
            <>
              {!state.live && (
                <div className="flex shrink-0 items-center justify-center gap-2 border-t border-edge px-3 py-1 text-xs text-muted">
                  Live updates are down
                  <Button size="sm" tone="ghost" onClick={() => store.reconnect()}>Reconnect</Button>
                </div>
              )}
              {!phone && <span className="h-2 shrink-0" />}
            </>
          )}
        </div>
      </div>
      {phone && drawer && (
        <div className={`fixed inset-0 ${LAYER.overlay} flex`}>
          <div className="animate-drawer flex h-full w-[min(22rem,88vw)] min-w-0 border-r border-edge bg-surface shadow-2xl">
            <div className="pt-safe pb-safe flex shrink-0 bg-ink">
              <Rail section={route.section} labelled />
            </div>
            <div className="pt-safe pb-safe flex min-w-0 flex-1 flex-col">{hasPanel ? panel : <p className="p-4 text-sm text-muted">{SECTION_NAME[route.section]}</p>}</div>
          </div>
          <button type="button" aria-label="Close navigation" onClick={() => setDrawer(false)} className="animate-scrim flex-1 bg-scrim" />
        </div>
      )}
    </ShellContext.Provider>
  );
}
