import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Icon, Skeleton } from "../../ui/bits";
import { useApp } from "../context";
import { at, go, type Route } from "../route";
import { PageHeader, useShell } from "../shell/PageHeader";
import { ProcessesPage } from "../processes/ProcessesPage";
import { NewTool, ToolPage, ToolsSection } from "../tools/ToolsPage";
import { AppearancePage } from "./AppearancePage";
import { CodePage } from "../git/CodeSettings";
import { GeneralPage } from "./GeneralPage";
import { LabelsPage } from "./LabelsSection";
import { LimitsPage } from "./LimitsPage";
import { MembersPage } from "./MembersPage";
import { MessagingPage } from "../messengers/MessengersSection";
import { NotificationsSection } from "./NotificationsSection";
import { PreferencesPage } from "./PreferencesPage";
import { QuickActions } from "./QuickActionsSection";
import { ShortcutsPage } from "./ShortcutsPage";
import { SECTION_ICON, SettingsMenu, useViewer } from "./SettingsMenu";
import { resolveSection, type SectionId } from "./sections";

const ProfilePage = lazy(() => import("../account/AccountPage").then((module) => ({ default: module.ProfilePage })));
const AccessPage = lazy(() => import("../account/AccountPage").then((module) => ({ default: module.AccessPage })));
const PeoplePage = lazy(() => import("../account/ServerPage").then((module) => ({ default: module.PeoplePage })));
const ServerSettingsPage = lazy(() => import("../account/ServerPage").then((module) => ({ default: module.ServerSettingsPage })));

const LAST = "reemoat.team.settingsSection";
/** Where each section was left, for as long as the page is open. */
const scrolled = new Map<string, number>();

function lastUsed(): string | null {
  try {
    return window.localStorage.getItem(LAST);
  } catch {
    return null;
  }
}

export function SettingsPage({ route }: { route: Route }): ReactNode {
  const viewer = useViewer();
  const section = resolveSection(route.page, lastUsed(), viewer);
  const tab = section.id === route.page ? route.id : null;
  useEffect(() => {
    try {
      window.localStorage.setItem(LAST, section.id);
    } catch {
      // Not remembered, which costs one press next time.
    }
  }, [section.id]);
  useEffect(() => {
    if (section.id === route.page) return;
    window.history.replaceState(null, "", at(`settings/${section.id}`));
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }, [section.id, route.page]);

  // A process and a tool server are pages of their own, with their own header and way back.
  if (section.id === "processes" && tab !== null) return <ProcessesPage key={tab} id={tab} />;
  if (section.id === "mcp" && tab !== null) return tab === "new" ? <NewTool /> : <ToolPage key={tab} id={tab} />;
  return <Frame key={section.id} id={section.id} label={section.label} tab={tab} />;
}

function Frame({ id, label, tab }: { id: SectionId; label: string; tab: string | null }): ReactNode {
  const { state } = useApp();
  const { phone } = useShell();
  const scroller = useRef<HTMLDivElement | null>(null);
  const [down, setDown] = useState(() => (scrolled.get(id) ?? 0) > 8);
  useLayoutEffect(() => {
    const wanted = scrolled.get(id) ?? 0;
    if (wanted === 0) return;
    const element = scroller.current!;
    let moved = false;
    const touched = (): void => void (moved = true);
    const restore = (): void => {
      if (!moved) element.scrollTop = wanted;
    };
    restore();
    element.addEventListener("wheel", touched);
    element.addEventListener("touchstart", touched);
    // Once more when what loads has given the page its height.
    const later = [150, 600].map((ms) => window.setTimeout(restore, ms));
    return () => later.forEach((one) => window.clearTimeout(one));
  }, [id]);
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-page">
      <PageHeader
        plain={!down && !phone}
        title={
          (down || phone) && (
            <>
              {!phone && <Icon as={SECTION_ICON[id]} size={15} className="text-muted" />}
              <span className="truncate">{label}</span>
            </>
          )
        }
      />
      <div
        ref={scroller}
        data-settings-page={id}
        onScroll={(event) => {
          scrolled.set(id, event.currentTarget.scrollTop);
          setDown(event.currentTarget.scrollTop > 8);
        }}
        className="relative min-h-0 flex-1 overflow-y-auto"
      >
        <Suspense fallback={<div className="mx-auto max-w-3xl px-4 py-6"><Skeleton rows={5} /></div>}>
          <Content key={state.workspace?.id ?? ""} id={id} tab={tab} />
        </Suspense>
      </div>
    </div>
  );
}

function Content({ id, tab }: { id: SectionId; tab: string | null }): ReactNode {
  const { state } = useApp();
  const workspace = state.workspace;
  if (id === "profile") return <ProfilePage />;
  if (id === "preferences") return <PreferencesPage />;
  if (id === "appearance") return <AppearancePage />;
  if (id === "shortcuts") return <ShortcutsPage />;
  if (id === "access") return <AccessPage tab={tab} />;
  if (id === "people") return <PeoplePage />;
  if (id === "server-settings") return <ServerSettingsPage />;
  if (workspace === null) return null;
  if (id === "notifications") return <NotificationsSection />;
  if (id === "general") return <GeneralPage workspace={workspace} />;
  if (id === "members") return <MembersPage tab={tab} />;
  if (id === "limits") return <LimitsPage workspace={workspace} />;
  if (id === "processes") return <ProcessesPage id={null} />;
  if (id === "labels") return <LabelsPage />;
  if (id === "quick-actions") return <QuickActions />;
  if (id === "code") return <CodePage workspace={workspace} />;
  if (id === "messaging") return <MessagingPage />;
  return <ToolsSection />;
}

/** Without a workspace there is no shell, so the menu stands beside the page here. */
export function SettingsAlone({ route }: { route: Route }): ReactNode {
  const { store } = useApp();
  return (
    <div className="flex h-dvh flex-col bg-page">
      <div className="flex justify-between border-b border-edge px-3 py-2">
        <Button size="sm" onClick={() => go("#/")}>Back</Button>
        <Button size="sm" onClick={() => void store.signOut()}>Sign out</Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="max-h-64 shrink-0 overflow-y-auto border-b border-edge p-2 md:max-h-none md:w-62 md:border-r md:border-b-0">
          <SettingsMenu />
        </aside>
        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          <SettingsPage route={route} />
        </main>
      </div>
    </div>
  );
}
