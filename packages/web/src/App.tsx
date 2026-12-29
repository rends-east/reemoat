import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode, type RefObject } from "react";
import { clearRevokedKeyNotice, peekRevokedKeyNotice } from "./account";
import { legalPublishable } from "./legal";
import { inNativeShell } from "./native";
import { isSheet, sheetTitle, sheetUpLabel, upFrom } from "./nav";
import { navigate, parsePath, useOrigin, usePathname, useRoute, useUnder, type Route } from "./router";
import { sessionGroups, sessionLists, store } from "./store";
import { AppShell, NothingSelected } from "./ui/AppShell";
import { backDrawn, subscribeBack } from "./ui/backSwipe";
import { ChooseServer } from "./ui/ChooseServer";
import { chunk, warm } from "./ui/chunk";
import { ForcedPasswordChange } from "./ui/ForcedPasswordChange";
import { MenuDrawer } from "./ui/MenuDrawer";
import { StartSheet } from "./ui/NewSession";
import { ScreenStack, type Over } from "./ui/ScreenStack";
import { Sheet } from "./ui/Sheet";
import { SessionBrowser } from "./ui/SessionBrowser";
import { SignIn } from "./ui/SignIn";
import { ToastHost } from "./ui/Toast";
import { registryUnread } from "./ui/Unreachable";
import { Button, Empty, SHEET_SCROLL, Spinner } from "./ui/bits";
import { currentView, groupsVersion, subscribeGroups } from "./ui/groups";
// Not lazy: the board is the first page's home at lg, and a chunk fetched on the first switch kept the pane blank (Q3.729).
import { Board } from "./ui/board/Board";
import { useWide } from "./ui/wide";
import { columnTitle } from "./board";
import { board } from "./boardStore";

// Lazy, to keep the markdown pipeline and Settings off the sign-in path.
const sessionChunk = chunk(async () => (await import("./ui/SessionView")).SessionView);
const settingsChunk = chunk(async () => (await import("./ui/settings/Settings")).Settings);
// A task's page and the form behind `+` are off the first paint, as every screen but the list and the board is.
const taskChunk = chunk(async () => (await import("./ui/board/TaskScreen")).TaskScreen);
const newTaskChunk = chunk(async () => (await import("./ui/board/NewTask")).NewTask);
const boardChatChunk = chunk(async () => (await import("./ui/board/BoardChat")).BoardChat);
const pluginChunk = chunk(async () => (await import("./ui/PluginScreen")).PluginScreen);
const pluginsChunk = chunk(async () => (await import("./ui/plugins/PluginsSheet")).PluginsSheet);
const legalChunk = chunk(async () => (await import("./ui/legal/LegalScreen")).LegalScreen);
const { Screen: SessionView } = sessionChunk;
const { Screen: Settings } = settingsChunk;
const { Screen: TaskScreen } = taskChunk;
const { Screen: NewTask } = newTaskChunk;
const { Screen: BoardChat } = boardChatChunk;
const { Screen: PluginScreen } = pluginChunk;
const { Screen: PluginsSheet } = pluginsChunk;
const { Screen: LegalScreen } = legalChunk;

/** The conversation a launch opens into, so its first commit is that and not a stand-in for it (Q3.768). */
export async function openingScreen(): Promise<void> {
  if (parsePath(window.location.pathname).name !== "session") return;
  await Promise.all([sessionChunk.load(), store.recalled()]);
}

/** In the order they are likely to be pressed. */
function warmScreens(): void {
  void warm([sessionChunk, settingsChunk, newTaskChunk, taskChunk, pluginChunk, pluginsChunk, boardChatChunk]);
}

const PAGE_TITLE = "Reemoat";

export function App(): ReactNode {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  // Peek in the initialiser and clear in an effect, so the notice survives StrictMode and later re-renders.
  const [revoked] = useState<string | null>(() => {
    try {
      return peekRevokedKeyNotice(window.sessionStorage);
    } catch {
      return null;
    }
  });
  useEffect(() => {
    try {
      clearRevokedKeyNotice(window.sessionStorage);
    } catch {
      // Storage unavailable: nothing to clear.
    }
  }, []);
  const route = useRoute();
  const under = useUnder();
  const origin = useOrigin();
  // Every hook stays above the early returns: a branch that skips one crashes React.
  const up = upFrom(route, under, origin);

  // Not on the sign-in path, which none of them is on.
  const inside = state.phase !== "signed_out" && (state.host !== null || !inNativeShell());
  useEffect(() => {
    if (inside) warmScreens();
  }, [inside]);

  // Stable, and its state is the menu's own: a press draws the drawer and nothing of the app behind it (Q3.771).
  const opener = useRef<() => void>(() => {});
  const openMenu = useCallback(() => opener.current(), []);

  const blocked = sessionLists(state).blocked.length;
  useEffect(() => {
    document.title = blocked === 0 ? PAGE_TITLE : `(${blocked}) ${PAGE_TITLE}`;
    return () => {
      document.title = PAGE_TITLE;
    };
  }, [blocked]);

  if (state.bootFailed) return <StartFailed />;

  // Native only: no server chosen yet, or somebody asked to change it. Unreachable in a browser.
  if (state.host !== null && (state.host.server === null || state.pickingServer)) return <ChooseServer />;

  // Documents rank above every phase, so they are readable signed out and while loading.
  if (route.name === "legal") {
    // Wait for config: either answer drawn early would show the wrong screen (Q1.638).
    if (state.config === null) return <Waiting />;
    // Claimed and finished: an unfinished document must not render.
    if (state.config.legal && legalPublishable()) {
      return (
        <Suspense fallback={<Waiting />}>
          <LegalScreen doc={route.doc} up={up} signedIn={state.phase === "ready" && state.me !== null} />
        </Suspense>
      );
    }
  }

  if (state.phase === "signed_out") {
    return <SignIn notice={state.authError ?? revoked} config={state.config} />;
  }

  // Only before the host has named an account is there nothing to draw the shell from: once a credential is held the shell
  // is drawn at once, loading or not, so the menu and its accounts are never out of reach (Q3.708).
  if (state.phase === "loading" && state.host === null && inNativeShell()) return <Starting />;

  // Strictly true: ready with no me happens during an outage, and must not lock anybody into this form.
  if (state.me?.mustChangePassword === true) return <ForcedPasswordChange me={state.me} />;

  const overlay = isSheet(route);
  const background = overlay ? parsePath(under) : route;

  return (
    <>
      <AppShell state={state} route={background} onMenu={openMenu}>
        <Screens state={state} route={background} onMenu={openMenu} />
      </AppShell>
      {overlay && <OverlaySheet state={state} route={route} />}
      <Menu state={state} opener={opener} />
      <ToastHost />
    </>
  );
}

/** One Sheet for every overlay route, so moving between them never remounts the panel (Q3.484). */
function OverlaySheet({
  state,
  route,
}: {
  state: ReturnType<typeof store.getSnapshot>;
  route: Route;
}): ReactNode {
  const under = useUnder();
  const [reported, setReported] = useState<string | null>(null);
  const account = useSyncExternalStore(board.subscribe, board.getSnapshot).board.board;
  const titled = sheetTitle(route, (column) => columnTitle(account, column));
  // Both take the origin, or the label names somewhere the up button does not go.
  const origin = useOrigin();
  const upLabel = sheetUpLabel(route, origin);
  const up = upLabel === null ? null : upFrom(route, under, origin);

  const spinner = (
    <div className="flex min-h-0 flex-1 items-center justify-center">
      <LateSpinner />
    </div>
  );
  // A machine the list does not hold is gone only if the list was read; until then the screen waits rather than saying so (Q3.709).
  const pluginUnread =
    route.name === "plugin" && !state.machines.some((machine) => machine.id === route.machineId) ? registryUnread(state) : null;

  return (
    <Sheet
      title={titled ?? reported ?? ""}
      screen={screenOf(route)}
      up={up === null ? undefined : () => navigate(up, true)}
      upLabel={upLabel ?? undefined}
    >
      {route.name === "settings" && (
        <Suspense fallback={spinner}>
          <Settings state={state} route={route} />
        </Suspense>
      )}
      {(route.name === "new" || route.name === "agent") && (
        <StartSheet state={state} route={route} />
      )}
      {route.name === "newTask" && (
        <Suspense fallback={spinner}>
          <NewTask state={state} machineId={route.machineId} column={route.column} />
        </Suspense>
      )}
      {route.name === "plugins" && (
        <Suspense fallback={spinner}>
          <PluginsSheet state={state} route={route} />
        </Suspense>
      )}
      {route.name === "plugin" && pluginUnread !== null && <div className={SHEET_SCROLL}>{pluginUnread}</div>}
      {route.name === "plugin" && pluginUnread === null && (
        <Suspense fallback={spinner}>
          <div className={SHEET_SCROLL}>
            <PluginScreen
              key={`${route.machineId}:${route.pluginId}`}
              machineId={route.machineId}
              pluginId={route.pluginId}
              onTitle={setReported}
            />
          </div>
        </Suspense>
      )}
    </Sheet>
  );
}

/** The drawer is built closed once a launch has settled, so its first opening only slides it. */
const MENU_AFTER_MS = 1_000;

function Menu({ state, opener }: { state: ReturnType<typeof store.getSnapshot>; opener: RefObject<() => void> }): ReactNode {
  // React state, not a module store: the drawer must close when the path changes, which is also how Back closes it.
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useLayoutEffect(() => {
    opener.current = () => setOpen(true);
  }, [opener]);
  const close = useCallback(() => setOpen(false), []);
  const ready = useOutlasted(MENU_AFTER_MS);
  return <MenuDrawer state={state} open={open} ready={ready} onClose={close} />;
}

/** Changes only when the screen does, not with state kept in the URL; Sheet re-focuses on it. */
function screenOf(route: Route): string {
  switch (route.name) {
    case "settings":
      // The strip flag and the sign-in harness each make a separate screen (Q3.640).
      return `settings/${route.section ?? ""}/${route.machineId ?? ""}/${route.system ?? ""}/${
        route.agents ? "agents" : ""
      }/${route.signin ?? ""}`;
    case "new":
      return "new";
    case "newTask":
      return "task/new";
    case "task":
      return `task/${route.machineId}/${route.taskId}`;
    case "boardConfig":
      return "board";
    case "agent":
      return `agent/${route.step ?? ""}/${route.preset ?? ""}/${route.harness ?? ""}`;
    case "plugins":
      return `plugins/${route.tab}/${route.entry ?? ""}/${route.settings.length > 0 ? "settings" : ""}`;
    case "plugin":
      return `plugin/${route.machineId}/${route.pluginId}`;
    case "home":
    case "gate":
    case "session":
      return route.name;
    case "legal":
      return `legal/${route.doc}`;
  }
}

/** Whether this has been on screen for `ms`. */
function useOutlasted(ms: number): boolean {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setPast(true), ms);
    return () => window.clearTimeout(timer);
  }, [ms]);
  return past;
}

/** A launch answers well inside this, and a circle for a moment reads as trouble (Q3.764). */
const STARTING_SPINNER_MS = 1_000;

/** Past this the one wait with nothing known says what it is waiting on. */
const STARTING_WORDS_MS = 2_000;

/** The host has not answered its boot call yet: no network is involved, only this device's credential store. */
function Starting(): ReactNode {
  const waited = useOutlasted(STARTING_SPINNER_MS);
  const slow = useOutlasted(STARTING_WORDS_MS);
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-3 p-6">
      <span className={waited ? "" : "invisible"}>
        <Spinner />
      </span>
      {/* Its line is reserved, so the words arriving move nothing. */}
      <p role="status" className="h-4 text-xs text-muted">
        {slow ? "Reading your sign-in from this device…" : ""}
      </p>
    </div>
  );
}

/** A boot call the host rejected is a failure, never a signed-out answer: nothing here knows whose app this is. */
function StartFailed(): ReactNode {
  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <Empty
        failed
        action={
          <Button size="sm" onClick={() => window.location.reload()}>
            Try again
          </Button>
        }
      >
        Reemoat couldn’t start
      </Empty>
    </div>
  );
}

/** A screen's own code is on this device, so its circle is for the load that turned out slow. */
const WAITING_SPINNER_MS = 300;

function Waiting(): ReactNode {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <LateSpinner />
    </div>
  );
}

function LateSpinner(): ReactNode {
  return useOutlasted(WAITING_SPINNER_MS) ? <Spinner /> : null;
}

/** The screen over the list, and null on the list itself. */
function overOf(state: ReturnType<typeof store.getSnapshot>, route: Route): Over | null {
  switch (route.name) {
    case "session":
      return { key: "session", node: <SessionView state={state} sessionRef={route.ref} /> };
    case "task":
      return { key: "task", node: <TaskScreen state={state} machineId={route.machineId} taskId={route.taskId} /> };
    case "boardConfig":
      return { key: "board", node: <BoardChat state={state} pane={route.pane} /> };
    default:
      return null;
  }
}

function Screens({
  state,
  route,
  onMenu,
}: {
  state: ReturnType<typeof store.getSnapshot>;
  route: Route;
  onMenu: () => void;
}): ReactNode {
  const wide = useWide();
  const over = overOf(state, route);
  return (
    <ScreenStack
      over={over === null ? null : { key: over.key, node: <Suspense fallback={<Waiting />}>{over.node}</Suspense> }}
      list={(at) => !wide && <PhoneList state={state} onMenu={onMenu} {...at} />}
      beside={wide && <HomePane state={state} />}
    />
  );
}

/** The pane beside the list with nothing open in it: the board, wherever the list stands (Q3.721, stage 7). */
function HomePane({ state }: { state: ReturnType<typeof store.getSnapshot> }): ReactNode {
  useSyncExternalStore(subscribeGroups, groupsVersion);
  // A fleet with no machine has no board to draw, and the pane still owes what it says then.
  if (currentView(sessionGroups(state)).board && state.machines.length > 0) {
    return (
      <div className="hidden min-h-0 flex-1 flex-col lg:flex">
        <Board state={state} />
      </div>
    );
  }
  return (
    <div className="hidden flex-1 lg:block">
      <NothingSelected state={state} />
    </div>
  );
}

/** How far behind the list may fall while a conversation covers it: it is drawn again at most this often. */
const COVERED_MS = 2_000;

/** A launch into a conversation draws it first and the list under it after. */
const LIST_AFTER_MS = 600;

/**
 * The phone's list, one element for as long as the app stands: under a conversation it is kept, unseen, so going back shows it
 * where it was left and mounts nothing (Q3.770). Covered or moving it is the picture last drawn.
 */
function PhoneList({
  state,
  onMenu,
  covered,
  seen,
  moving,
  ref,
}: {
  state: ReturnType<typeof store.getSnapshot>;
  onMenu: () => void;
  covered: boolean;
  seen: boolean;
  moving: boolean;
  ref: (node: HTMLElement | null) => void;
}): ReactNode {
  const dragged = useSyncExternalStore(subscribeBack, backDrawn);
  const waited = useOutlasted(LIST_AFTER_MS);
  const live = <SessionBrowser state={state} onMenu={onMenu} />;
  const drawn = useRef<{ node: ReactElement; at: number } | null>(null);
  const due = drawn.current === null || (!moving && !dragged && (!covered || performance.now() - drawn.current.at >= COVERED_MS));
  const node = due ? live : (drawn.current?.node ?? live);
  const mounted = !covered || dragged || moving || waited || drawn.current !== null;
  useLayoutEffect(() => {
    if (mounted && drawn.current?.node !== node) drawn.current = { node, at: performance.now() };
  });
  if (!mounted) return null;
  return (
    <div
      ref={ref}
      data-back-under={covered ? "" : undefined}
      aria-hidden={covered || undefined}
      // Unseen it is neither painted, focused nor hit, and showing it restyles none of it, as `inert` or `visibility` would.
      className={`absolute inset-0 bg-ink lg:hidden ${seen || dragged ? "" : "[content-visibility:hidden]"}`}
    >
      {node}
    </div>
  );
}
