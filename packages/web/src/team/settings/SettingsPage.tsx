import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { Page } from "@reemoat/ui";
import { Button, Icon, IconButton, Skeleton } from "../../ui/bits";
import { useApp } from "../context";
import { at, go, href, redirect, type Route } from "../route";
import { PageHeader, useShell } from "../shell/PageHeader";
import { ProcessesPage } from "../processes/ProcessesPage";
import { NewTool, ToolPage, ToolsSection } from "../tools/ToolsPage";
import { splitSetting } from "./address";
import { AppearancePage } from "./AppearancePage";
import { reveal } from "./reveal";
import { MakeAppPage } from "../git/AppMaking";
import { AllowPage } from "../account/GitAllow";
import { CodePage } from "../git/CodeSettings";
import { GeneralPage } from "./GeneralPage";
import { LabelsPage } from "./LabelsSection";
import { PropertyPage } from "./PropertiesSection";
import { LimitsPage } from "./LimitsPage";
import { MembersPage } from "./MembersPage";
import { MessagingPage, MessagingSub } from "../messengers/MessengersSection";
import { NotificationsSection } from "./NotificationsSection";
import { PreferencesPage } from "./PreferencesPage";
import { QuickActionPage, QuickActions } from "./QuickActionsSection";
import { ShortcutsPage } from "./ShortcutsPage";
import { SECTION_ICON, SettingsMenu, useViewer } from "./SettingsMenu";
import { resolveSection, type SectionId } from "./sections";

const ProfilePage = lazy(() => import("../account/AccountPage").then((module) => ({ default: module.ProfilePage })));
const AccessPage = lazy(() => import("../account/AccountPage").then((module) => ({ default: module.AccessPage })));
const NewKeyPage = lazy(() => import("../account/AccountPage").then((module) => ({ default: module.NewKeyPage })));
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
  const { phone } = useShell();
  const { state } = useApp();
  const section = resolveSection(route.page, lastUsed(), viewer);
  const { tab, row } = splitSetting(section.id, section.id === route.page ? route.id : null, route.sub);
  /** On a phone the bare address is the list of sections, a page of its own. */
  const list = phone && route.page === "";
  useEffect(() => {
    if (row !== null) reveal(section.id, row);
  }, [section.id, row]);
  useEffect(() => {
    if (list) return;
    try {
      window.localStorage.setItem(LAST, section.id);
    } catch {
      // Not remembered, which costs one press next time.
    }
  }, [section.id, list]);
  useEffect(() => {
    if (list || section.id === route.page) return;
    window.history.replaceState(null, "", at(`settings/${section.id}`));
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }, [section.id, route.page, list]);

  // Where the App used to be made.
  const moved = route.page === "code" && route.id === "github";
  useEffect(() => {
    if (moved) redirect(viewer.admin ? href.setting("server-settings", "github") : href.setting("code"));
  }, [moved, viewer.admin]);

  if (moved) return null;
  if (list) return <MenuPage />;
  // A process and a tool server are pages of their own, with their own header and way back.
  if (section.id === "access" && tab === "keys" && route.sub === "new") return <Suspense fallback={<Skeleton rows={5} />}><NewKeyPage /></Suspense>;
  if (section.id === "processes" && tab !== null) return <ProcessesPage key={tab} id={tab} sub={route.sub ?? null} />;
  if (section.id === "quick-actions" && tab !== null) return <QuickActionPage key={tab} id={tab} />;
  if (section.id === "labels" && tab !== null && tab.startsWith("p-")) return <PropertyPage key={tab} which={tab.slice(2)} />;
  if (section.id === "code" && tab !== null && state.workspace !== null) return <CodePage key={`${tab}/${route.sub ?? ""}`} workspace={state.workspace} tab={tab} sub={route.sub} />;
  if (section.id === "server-settings" && tab === "github") return <MakeAppPage />;
  if (section.id === "server-settings" && tab === "git") return <AllowPage />;
  if (section.id === "messaging" && tab !== null) return <MessagingSub key={`${tab}/${route.sub ?? ""}`} tab={tab} sub={route.sub} />;
  if (section.id === "mcp" && tab !== null) return tab === "new" ? <NewTool /> : <ToolPage key={tab} id={tab} />;
  return <Frame key={section.id} id={section.id} label={section.label} tab={tab} named={row !== null} />;
}

function MenuPage(): ReactNode {
  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <PageHeader title="Settings" />
      <Page scroll>
        <SettingsMenu />
      </Page>
    </div>
  );
}

function Frame({ id, label, tab, named }: { id: SectionId; label: string; tab: string | null; /** The address names a row, which decides where the page stands. */ named: boolean }): ReactNode {
  const { state } = useApp();
  const { phone } = useShell();
  const scroller = useRef<HTMLDivElement | null>(null);
  const [down, setDown] = useState(() => (scrolled.get(id) ?? 0) > 8);
  useLayoutEffect(() => {
    const wanted = scrolled.get(id) ?? 0;
    if (wanted === 0 || named) return;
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
        {...(phone && { back: <IconButton icon={ChevronLeft} label="Settings" size="bar" onClick={() => go(href.section("settings"))} /> })}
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
        <Suspense fallback={<div className="mx-auto max-w-3xl px-bar-4 py-6"><Skeleton rows={5} /></div>}>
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
  if (id === "labels") return <LabelsPage tab={tab} />;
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
        <aside className="max-h-64 shrink-0 overflow-y-auto border-b border-edge p-bar-2 md:max-h-none md:w-62 md:border-r md:border-b-0">
          <SettingsMenu />
        </aside>
        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          <SettingsPage route={route} />
        </main>
      </div>
    </div>
  );
}
