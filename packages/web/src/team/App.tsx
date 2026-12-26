import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { provideSignInAuth } from "../signInAuth";
import { SignIn } from "../ui/SignIn";
import { AppLinkContext } from "../ui/runContext";
import { isTypingInto, isBareKey } from "../keys";
import { Button, Empty, Skeleton } from "../ui/bits";
import { currentLayers, shortcutsEnabled } from "../ui/overlay";
import { ToastHost } from "../ui/Toast";
import { TeamContext, type Ui } from "./context";
import { APP_LINKS } from "./LinkedChip";
import { StatusContext } from "./parts";
import { PasswordWall } from "./PasswordWall";
import { rightsOf } from "./roles";
import { useOauthReturn } from "./apps/oauth";
import { useConsent } from "./connections/consent";
import { at, go, href, parseRoute, useRoute, type Route } from "./route";
import { useTeam, type TeamStore } from "./store";
import { SavedViews } from "./views/SavedViews";
import { TasksPage } from "./views/TasksPage";
import { noteRecent, openedBy } from "./views/recent";
import { useStartAsk } from "./comments/StartAsk";
import { NewAgent } from "./board/NewAgent";
import { NewTask } from "./board/NewTask";
import { InboxPage } from "./inbox/InboxPage";
import { ChatPage } from "./chat/ChatPage";
import { AgentPage } from "./agents/AgentPage";
import { AutomationPage } from "./automation/AutomationPage";
import { DocsPage } from "./docs/DocsPage";
import { useSetupReturn } from "./git/setup";
import { SetupPage } from "./git/SetupPage";
import { JoinPage } from "./join/JoinPage";
import { TeamPage } from "./people/TeamPage";
import { MachinePage } from "./machine/MachinePage";
import { ProcessesPage } from "./processes/ProcessesPage";
import { ProjectPage } from "./projects/ProjectPage";
import { ProjectsPage } from "./projects/ProjectsPage";
import { SessionPage } from "./session/SessionPage";
import { NewSquad } from "./squads/NewSquad";
import { SquadPage } from "./squads/SquadPage";
import { SkillPage } from "./skills/SkillPage";
import { NewSkill, SkillsPage } from "./skills/SkillsPage";
import { NewTool, ToolPage, ToolsPage } from "./tools/ToolsPage";
import { SettingsPage } from "./settings/SettingsPage";
import { followSystem } from "./account/appearance";
import { NewWorkspace, WorkspaceForm } from "./shell/NewWorkspace";
import { Help } from "./shell/Help";
import { Palette } from "./shell/Palette";
import { PageHeader } from "./shell/PageHeader";
import { Shell } from "./shell/Shell";
import { TaskPage } from "./task/TaskPage";
import { AnalyticsPage } from "./usage/AnalyticsPage";
import { RuntimesPage } from "./usage/RuntimesPage";

const OauthPage = lazy(() => import("./apps/OauthPage").then((module) => ({ default: module.OauthPage })));
const AppPage = lazy(() => import("./apps/AppPage").then((module) => ({ default: module.AppPage })));
const NewAppPage = lazy(() => import("./apps/AppPage").then((module) => ({ default: module.NewAppPage })));
const AppAccountPage = lazy(() => import("./apps/AppAccount").then((module) => ({ default: module.AppAccountPage })));
const ConsentPage = lazy(() => import("./connections/ConsentPage").then((module) => ({ default: module.ConsentPage })));
const AccountPage = lazy(() => import("./account/AccountPage").then((module) => ({ default: module.AccountPage })));
const ServerPage = lazy(() => import("./account/ServerPage").then((module) => ({ default: module.ServerPage })));

const JUMPS: Record<string, string> = { d: "docs", i: "work/inbox", c: "chat", m: "work/mine", t: "work", p: "work/projects", a: "team" };

/** The app's own sign-in form, served by this page's store: no device is named and the shell's doors do not exist here. */
export function provideSignIn(store: TeamStore): void {
  provideSignInAuth({
    login: (name, password) => store.signIn(name, password),
    pickServer: () => {},
    switchBack: async () => {},
    forgetAccount: async () => {},
  });
}

export function App({ store }: { store: TeamStore }): ReactNode {
  const state = useTeam(store);
  const route = useRoute();
  const [creating, setCreating] = useState<Parameters<Ui["newTask"]>[0] | null>(null);
  const [founding, setFounding] = useState(false);
  const [searching, setSearching] = useState(false);
  const [agent, setAgent] = useState(false);
  const [helping, setHelping] = useState(false);
  const starts = useStartAsk(store);
  const returned = useSetupReturn();
  const signedInto = useOauthReturn();
  const asked = useConsent();
  const ui = useMemo<Ui>(
    () => ({ change: starts.change, newTask: (preset) => setCreating(preset ?? {}), search: () => setSearching(true), help: () => setHelping(true), newAgent: () => setAgent(true), newWorkspace: () => setFounding(true) }),
    [starts.change],
  );
  const value = useMemo(() => ({ store, ui }), [store, ui]);

  const writes = rightsOf(state.workspace?.role).write;
  const here = state.workspace;
  useEffect(() => {
    const opened = openedBy(route);
    if (opened !== null && state.phase === "ready" && here !== null) noteRecent(window.localStorage, here.id, opened);
  }, [state.phase, here?.id, route.section, route.page, route.id]);
  // A link to one comment scrolls to it.
  useEffect(() => {
    if (state.phase === "ready" && route.section === "work" && route.page === "task" && route.id !== null && route.sub !== undefined) store.box.look(route.id, route.sub);
  }, [state.phase, here?.id, route.section, route.page, route.id, route.sub]);
  // The address leads: naming another workspace opens it, and one naming none is given the open one's.
  const elsewhere = route.outside === null && here !== null && route.slug !== null && route.slug !== here.slug;
  const named = elsewhere ? state.workspaces.find((one) => one.slug === route.slug) : undefined;
  useEffect(() => {
    if (named !== undefined) void store.open(named);
  }, [store, named?.id]);
  useEffect(() => {
    if (state.phase !== "ready" || here === null || asked !== null || route.outside !== null || route.slug !== null) return;
    const rest = window.location.hash.replace(/^#\/?/, "") || "work";
    // The effect runs again before the new address is read, and must not name the workspace twice.
    if (parseRoute(window.location.hash).slug !== null) return;
    window.history.replaceState(null, "", at(rest, here.slug));
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }, [state.phase, here?.slug, route]);

  useEffect(followSystem, []);

  // Asked when the page opens, when its tab is shown again, and every minute while shown.
  useEffect(() => {
    if (state.phase !== "ready") return;
    const ask = (): void => {
      if (document.visibilityState === "visible") void store.box.loadSummary();
    };
    ask();
    const timer = window.setInterval(ask, 60_000);
    document.addEventListener("visibilitychange", ask);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [store, state.phase]);

  // A socket can be dead without saying so after the network or a sleep.
  useEffect(() => {
    let hidden: number | null = null;
    const online = (): void => store.wake();
    const shown = (): void => {
      if (document.visibilityState === "hidden") hidden = Date.now();
      else if (!store.get().live || (hidden !== null && Date.now() - hidden > 45_000)) store.wake();
    };
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", shown);
    return () => {
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", shown);
    };
  }, [store]);

  // Unsaved words are sent when the tab is hidden, and closing it with some asks first.
  useEffect(() => {
    const send = (): void => void (document.visibilityState === "hidden" && store.docs.flush());
    const ask = (event: BeforeUnloadEvent): void => {
      if (!store.docs.unsaved()) return;
      void store.docs.flush();
      event.preventDefault();
    };
    document.addEventListener("visibilitychange", send);
    window.addEventListener("beforeunload", ask);
    return () => {
      document.removeEventListener("visibilitychange", send);
      window.removeEventListener("beforeunload", ask);
    };
  }, [store]);

  // A guest has no chats, documents, automation, squads, skills, tools or usage, so the address of one leads to the board.
  const barred = state.phase === "ready" && ((route.section === "chat" && !rightsOf(here?.role).chat) || ((route.section === "docs" || route.section === "automations" || (route.section === "team" && (route.page === "squads" || route.page === "skills" || route.page === "tools" || route.page === "apps" || route.page === "runtimes" || route.page === "analytics"))) && !rightsOf(here?.role).write));
  useEffect(() => {
    if (!barred) return;
    window.history.replaceState(null, "", href.board);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }, [barred]);

  useEffect(() => {
    let prefix = 0;
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key === "k") {
        event.preventDefault();
        setSearching(true);
        return;
      }
      if (!isBareKey(event) || isTypingInto(event.target) || !shortcutsEnabled(currentLayers())) return;
      const key = event.key.toLowerCase();
      if (Date.now() - prefix < 1500 && JUMPS[key] !== undefined) {
        prefix = 0;
        event.preventDefault();
        go(at(JUMPS[key]));
      } else if (key === "g") {
        prefix = Date.now();
      } else if (event.key === "?") {
        setHelping(true);
      } else if ((key === "j" || key === "k") && !event.defaultPrevented && document.activeElement === document.body) {
        // A board or list with nothing focused: the keys start at its first task.
        document.querySelector<HTMLElement>("main [data-card] [data-open]")?.focus();
      } else if (key === "c" && writes) {
        event.preventDefault();
        setCreating({});
      }
    };
    // Ahead of the pages' own keys, which leave alone what this one has taken.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [writes]);

  return (
    <TeamContext.Provider value={value}>
    <AppLinkContext.Provider value={APP_LINKS}>
      <StatusContext.Provider value={state.statuses}>
        {state.passwordOwed ? (
          <PasswordWall store={store} />
        ) : asked !== null && (state.phase === "ready" || state.phase === "noworkspace") ? (
          <Suspense fallback={<Loading />}>
            <ConsentPage asked={asked} />
          </Suspense>
        ) : returned !== null && (state.phase === "ready" || state.phase === "noworkspace" || state.phase === "signedout") ? (
          <SetupPage returned={returned} />
        ) : signedInto !== null && (state.phase === "ready" || state.phase === "noworkspace") ? (
          <Suspense fallback={<Loading />}>
            <OauthPage arrival={signedInto} />
          </Suspense>
        ) : route.outside !== null ? (
          <JoinPage key={route.outside.code} outside={route.outside} />
        ) : elsewhere && state.phase === "ready" ? (
          // Nothing is drawn under another workspace's address: its pages would ask the open one for them.
          named === undefined ? <Unknown own={here.slug} /> : <Loading />
        ) : state.phase === "noworkspace" && route.section === "settings" && route.page === "account" ? (
          // Your own account needs no workspace.
          <div className="flex h-dvh flex-col bg-surface">
            <div className="flex justify-between px-3 pt-2">
              <Button size="sm" onClick={() => go("#/")}>Back</Button>
              <Button size="sm" onClick={() => void store.signOut()}>Sign out</Button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col">
              <Page route={route} />
            </div>
          </div>
        ) : state.phase === "ready" ? (
          <Shell route={route}>
            {barred ? null : <Page route={route} />}
          </Shell>
        ) : (
          <Gate store={store} notice={asked === null ? null : "Sign in, and you are asked about the program that sent you here."} />
        )}
        {starts.dialog}
        {founding && <NewWorkspace onClose={() => setFounding(false)} />}
        {creating !== null && creating !== undefined && writes && state.phase === "ready" && <NewTask preset={creating} onClose={() => setCreating(null)} />}
        {searching && state.phase === "ready" && <Palette onClose={() => setSearching(false)} />}
        {agent && state.phase === "ready" && <NewAgent onClose={() => setAgent(false)} />}
        {helping && state.phase === "ready" && <Help onClose={() => setHelping(false)} />}
        <ToastHost />
      </StatusContext.Provider>
    </AppLinkContext.Provider>
    </TeamContext.Provider>
  );
}

function Page({ route }: { route: Route }): ReactNode {
  const { section, page, id } = route;
  if (section === "work" && page === "") return <TasksPage place={{ kind: "view", id: "all" }} />;
  if (section === "work" && page === "mine") return <TasksPage place={{ kind: "mine", tab: id }} />;
  if (section === "work" && page === "views" && id !== null) return <TasksPage place={{ kind: "view", id }} />;
  if (section === "work" && page === "of" && id !== null) return <TasksPage place={{ kind: "project", id }} />;
  if (section === "work" && page === "saved") return <SavedViews />;
  if (section === "work" && page === "task" && id !== null) return <TaskPage key={id} id={id} />;
  if (section === "work" && page === "inbox") return <InboxPage />;
  if (section === "work" && page === "session" && id !== null && route.sub !== undefined) return <SessionPage machineId={id} sessionId={route.sub} />;
  if (section === "work" && page === "projects") return id === null ? <ProjectsPage /> : <ProjectPage key={id} id={id} />;
  if (section === "team" && (page === "" || page === "people")) return <TeamPage person={page === "people" ? id : null} />;
  if (section === "team" && page === "agents" && id !== null) return <AgentPage key={`${id}/${route.sub ?? ""}`} id={id} />;
  if (section === "team" && page === "machines" && id !== null) return <MachinePage key={id} id={id} />;
  if (section === "team" && page === "squads" && id !== null) return id === "new" ? <NewSquad /> : <SquadPage key={id} id={id} />;
  if (section === "team" && page === "skills") return id === null ? <SkillsPage /> : id === "new" ? <NewSkill /> : <SkillPage key={id} id={id} />;
  if (section === "team" && page === "tools") return id === null ? <ToolsPage /> : id === "new" ? <NewTool /> : <ToolPage key={id} id={id} />;
  if (section === "team" && page === "apps" && id !== null) {
    const shown = id === "new" ? <NewAppPage /> : route.sub === undefined ? <AppPage key={id} id={id} /> : <AppAccountPage key={route.sub} serverId={id} accountId={route.sub} />;
    return <Suspense fallback={<Skeleton rows={5} />}>{shown}</Suspense>;
  }
  if (section === "team" && page === "processes") return <ProcessesPage key={id ?? ""} id={id} />;
  if (section === "team" && page === "runtimes") return <RuntimesPage />;
  if (section === "team" && page === "analytics") return <AnalyticsPage key={id ?? ""} machineId={id} />;
  if (section === "settings" && (page === "" || page === "limits")) return <SettingsPage limits={page === "limits"} />;
  if (section === "settings" && (page === "account" || page === "server")) {
    return <Suspense fallback={<Skeleton rows={5} />}>{page === "account" ? <AccountPage /> : <ServerPage />}</Suspense>;
  }
  if (section === "chat") return <ChatPage id={id} />;
  if (section === "docs") return <DocsPage id={page === "d" ? id : null} />;
  if (section === "automations") return <AutomationPage page={page} id={id} />;
  return (
    <>
      <PageHeader title="Not found" />
      <Empty action={<Button onClick={() => go(href.board)}>Back to the board</Button>}>There is no such page.</Empty>
    </>
  );
}

function Unknown({ own }: { own: string }): ReactNode {
  return (
    <div className="flex h-dvh flex-col items-center justify-center gap-3 bg-ink p-6 text-center">
      <h1 className="text-lg font-semibold">No such workspace</h1>
      <p className="max-w-sm text-sm text-muted">It does not exist, or you are not a member of it. Ask its owner for an invitation.</p>
      <Button onClick={() => go(href.workspace(own))}>Open your workspace</Button>
    </div>
  );
}

function Loading(): ReactNode {
  return (
    <div aria-busy="true" className="flex h-dvh gap-2 bg-ink p-2">
      <div className="hidden w-12 md:block" />
      <div className="flex-1 overflow-hidden rounded-lg border border-edge bg-surface">
        <Skeleton rows={5} />
      </div>
    </div>
  );
}

/** Everything before the workspace is on screen. */
function Gate({ store, notice }: { store: TeamStore; notice: string | null }): ReactNode {
  const state = useTeam(store);
  if (state.phase === "signedout") {
    return (
      <div className="h-dvh overflow-y-auto bg-ink">
        <SignIn notice={notice} config={null} />
      </div>
    );
  }
  if (state.phase === "loading") return <Loading />;
  return (
    <div className="flex h-dvh flex-col items-center justify-center bg-ink p-4">
      <div className="w-full max-w-sm rounded-xl border border-edge bg-surface p-6 shadow-lg">
        {state.phase === "error" && (
          <Empty failed action={<Button onClick={() => void store.start()}>Retry</Button>}>{state.error}</Empty>
        )}
        {state.phase === "noworkspace" && (
          <>
            <h1 className="text-lg font-semibold">{state.mayCreate ? "Create a workspace" : "No workspace yet"}</h1>
            <p className="mt-1 mb-3 text-sm text-muted">{state.mayCreate ? "A workspace holds your tasks and the agents that do them." : "Ask somebody who has a workspace to invite you."}</p>
            {state.invitations.map((one) => (
              <Button key={one.id} className="mb-2 w-full" onClick={() => go(href.invite(one.id))}>
                See the invitation to {one.workspace.name}
              </Button>
            ))}
            {state.mayCreate && <WorkspaceForm onDone={() => {}} />}
            <div className="mt-3 flex justify-between gap-2">
              <Button size="sm" onClick={() => go(href.account)}>Your account</Button>
              <Button size="sm" onClick={() => void store.signOut()}>Sign out</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
