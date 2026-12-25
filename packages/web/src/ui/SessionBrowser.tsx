import {
  Bell,
  ChevronRight,
  Folder as FolderIcon,
  Layers,
  ListFilter,
  Menu as MenuIcon,
  Pin,
  Plus,
  Search,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import type { MachineId, SessionKey } from "../ids";
import type { MachineState } from "../machine";
import { waitingMachine } from "../deviceAccess";
import { HiddenHere } from "./HiddenHere";
import { AGENT_HOST_OS, installCommand } from "../enrollment";
import { controlPlaneOrigin } from "../native";
import { machineQuotaNotice, mayAddMachine } from "../quota";
import { AgentMark } from "./AgentIcons";
import { ConnectionPill } from "./ConnectionPill";
import { useMachineDrag } from "./machineDrag";
import { useMachineSwipe, type MachineSwipe } from "./machineSwipe";
import { useTabPill, type TabPill } from "./tabPill";
import { navigate, newPath, newTaskPath, sessionPath } from "../router";
import { machineListPath, settingsPath } from "../settings";
import {
  elapsedSince,
  sessionGroups,
  sessionLists,
  store,
  type AppState,
  type SessionGroups,
  type SessionRow,
  type SetupState,
} from "../store";
import { machineDisplayName } from "../machineOrder";
import { humanRequests, resumeStalled } from "../wire";
import {
  Button,
  Dropdown,
  Icon,
  IconButton,
  MachineLabel,
  nicknameLine,
  OFFLINE_TEXT,
  Skeleton,
  Spinner,
  StatusDot,
  resumeFailureText,
  sessionLabel,
  shortDuration,
} from "./bits";
import {
  ALL_FOLDER,
  ALL_MACHINES,
  BOARD,
  PINNED_FOLDER,
  allRows,
  currentFilter,
  currentQuery,
  currentTaskFilter,
  currentView,
  foldersOf,
  groupsVersion,
  listBody,
  machineTabs,
  matching,
  orphansFor,
  pinnedFor,
  selectMachine,
  setFilter,
  setQuery,
  setTaskFilter,
  settingUp,
  subscribeGroups,
  takeRows,
  toggleFolder,
  isFolderCollapsed,
  leadTab,
  type BodyMachine,
  type Filter,
  type Folder,
  type FolderId,
  type ListBody as Body,
  type ListView,
  type MachineTab,
  type TaskFilter,
} from "./groups";
import { TaskListBody, useBoardWaiting, type ActiveTask } from "./board/TaskList";
import { keptScroll } from "./keptScroll";
import { useRowDrag, type RowDrag } from "./rowDrag";
import { ApprovalNotice } from "./ApprovalNotice";
import { CommandLine } from "./CommandLine";
import { isTypingInto } from "../keys";
import { RenameField, SessionMenu, type MenuPoint } from "./SessionMenu";
import { Unreachable } from "./Unreachable";
import { WorkingMark } from "./Mark";

/** Mounted once, in the desktop's aside or in the phone's own layer (Q3.770). */
export function SessionBrowser({
  state,
  activeKey = null,
  activeTask = null,
  onMenu,
}: {
  state: AppState;
  activeKey?: SessionKey | null;
  /** The task whose own page is open, where one is. */
  activeTask?: ActiveTask["task"];
  /** Opens the menu drawer. Drawn only below `lg`; see `SidebarHeader`. */
  onMenu: () => void;
}): ReactNode {
  const groups = sessionGroups(state);
  const drag = useRowDrag(state);
  // Collapse, filter, tab and needle live in `groups.ts`, outside React, so they survive an unmount.
  useSyncExternalStore(subscribeGroups, groupsVersion);
  const view = currentView(groups);

  const tabs = machineTabs(groups, view);
  // The board leads the strip where it is switched on, else All: one page of the same pager either way (Q3.724, Q3.749).
  const lead = leadTab(groups, view, useBoardWaiting(state));
  const pill = useTabPill();
  const swipe = useMachineSwipe({
    tabs: [lead, ...tabs],
    armed: drag.armed,
    pill,
    openMenu: onMenu,
    // The app's own wake path: the registry, every machine re-dialled and re-listed, streams reattached (Q3.658).
    refresh: () => store.resume("pull"),
  });
  const listRef = useCallback(
    (node: HTMLDivElement | null): void => {
      drag.scrollerRef(node);
      swipe.scrollerRef(node);
      keptScroll("list")(node);
    },
    [drag.scrollerRef, swipe.scrollerRef],
  );
  const needle = currentQuery();
  const active: ActiveTask = { session: activeKey, task: activeTask };
  // Reported by the list itself, which has already cut and counted its rows: where its body names what is unreachable the pill says nothing.
  const [speaks, setSpeaks] = useState(false);
  // A retry the reader pressed that worked is said once; its block has unmounted and cannot say it.
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (said === "") return;
    const timer = window.setTimeout(() => setSaid(""), SAID_MS);
    return () => window.clearTimeout(timer);
  }, [said]);
  const connected = useCallback(() => setSaid("Connected"), []);
  // The board's page names nothing as unreachable and reports nothing, so what a machine's page last reported is taken back.
  useEffect(() => {
    if (view.board) setSpeaks(false);
  }, [view.board]);
  // Nothing can be started on a machine nobody has heard from: a registry that was read and is empty opens the sheet that says so,
  // and what this device remembers of an earlier sitting is no answer (Q3.767).
  const nowhere = state.registry !== "known" && state.listed.size === 0;

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <SidebarHeader state={state} machines={state.machines.length} needle={needle} onMenu={onMenu} unchecked={nowhere} board={view.board} />

      {/* Below lg only; above it `MachineColumn` draws the machines as a column. */}
      {state.machines.length > 0 && (
        <div ref={swipe.stripRef} className="lg:hidden">
          <MachineTabs tabs={tabs} lead={lead} canAdd={mayAddMachine(state.me)} pill={pill} />
        </div>
      )}

      {state.setup !== null && <SetupNotice setup={state.setup} />}
      <ApprovalNotice state={state} className="px-3 pt-2 pb-2 lg:pt-0" />

      {/* The pager's window: the list and its neighbours move side by side inside it, and it clips them (Q3.655). */}
      {/* It hears the finger, never the page: a page mid-turn has moved from under it, and a neighbour takes no touch (Q3.667). */}
      <div ref={swipe.windowRef} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* The gap a pull opens above the list; drawn only while there is one, and the refresh's own mark in it. */}
        <div
          ref={swipe.pullRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 hidden h-14 items-center justify-center text-muted"
        >
          <WorkingMark size={20} />
        </div>
        {/* Any horizontal overflow paints a scrollbar here: fix the overflow, never clip it. `relative`: drop slots are measured in this box. */}
        {/* Pan-y plus pinch-zoom: the horizontal axis is the swipe's; refusing every gesture would stop the rail scrolling. */}
        <div
          ref={listRef}
          data-session-list=""
          className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain [touch-action:pan-y_pinch-zoom]"
        >
          {drag.unpinning && (
            <div
              ref={drag.pillRef}
              className="pointer-events-none absolute top-0 left-0 z-30"
            >
              <div className="-translate-x-1/2 -translate-y-[calc(100%+18px)] rounded-md border border-edge-strong bg-surface px-2 py-1 text-2xs font-medium whitespace-nowrap text-danger shadow-sm">
                Release to unpin
              </div>
            </div>
          )}
          {view.board ? (
            <TaskListBody state={state} view={view} active={active} rows={null} />
          ) : (
            <ListBody
              state={state}
              groups={groups}
              view={view}
              activeKey={activeKey}
              drag={drag}
              rows={null}
              onSpeaks={setSpeaks}
              onConnected={connected}
            />
          )}
        </div>
        <BesidePanes swipe={swipe} state={state} groups={groups} view={view} activeKey={activeKey} drag={drag} active={active} />
        {/* Over the list and above the foot's New session, like Telegram's; a row's own target runs its full width. */}
        <ConnectionPill
          state={state}
          openKey={activeKey}
          machines={view.board || view.all ? "all" : view.machine === null ? [] : [view.machine]}
          placement="bottom-3 left-3"
          silent={speaks}
        />
        <p role="status" className="sr-only">
          {said}
        </p>
      </div>

      <SidebarFoot machine={view.machine} disabled={nowhere} board={view.board} />
    </div>
  );
}

/** The neighbouring machines' pages while the strip is away from rest: inert, unread, and cut to the rows one screen shows. */
function BesidePanes({
  swipe,
  state,
  groups,
  view,
  activeKey,
  drag,
  active,
}: {
  swipe: MachineSwipe;
  state: AppState;
  groups: SessionGroups;
  view: ListView;
  activeKey: SessionKey | null;
  drag: RowDrag;
  active: ActiveTask;
}): ReactNode {
  const besides = useSyncExternalStore(swipe.subscribe, swipe.beside);
  const pageView = (id: string): ListView => {
    const lead = id === BOARD || id === ALL_MACHINES;
    return { ...view, board: id === BOARD, all: id === ALL_MACHINES, machine: lead ? null : (id as MachineId) };
  };
  return besides.map((beside) => (
    <div
      key={beside.id}
      ref={swipe.paneRef}
      data-beside={beside.index}
      aria-hidden="true"
      inert
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {beside.id === BOARD ? (
        <TaskListBody state={state} view={pageView(beside.id)} active={active} rows={beside.rows} />
      ) : (
        <ListBody state={state} groups={groups} view={pageView(beside.id)} activeKey={activeKey} drag={drag} rows={beside.rows} />
      )}
    </div>
  ));
}

/** One page of the list; the pager draws a second for the neighbour, cut to `rows` so a long machine costs one screen. */
function ListBody({
  state,
  groups,
  view,
  activeKey,
  drag,
  rows,
  onSpeaks,
  onConnected,
}: {
  state: AppState;
  groups: SessionGroups;
  view: ListView;
  activeKey: SessionKey | null;
  drag: RowDrag;
  rows: number | null;
  /** Whether this body names what is unreachable. Absent on a neighbour's page, which is a picture. */
  onSpeaks?: (speaks: boolean) => void;
  onConnected?: () => void;
}): ReactNode {
  // Destructured so the call below reads exactly as webcheck greps for it; never reach past the helper here, not even in prose.
  const { filter } = view;
  const left = { rows: rows ?? Number.POSITIVE_INFINITY };
  // Through the helper and the needle, so the drawn rows are exactly the ones `keyboard.ts` steps through.
  const pinned = takeRows(matching(pinnedFor(groups, view), view.query), left);
  const everything = takeRows(allRows(groups, view), left);
  const folders = foldersOf(groups, view).flatMap((folder) =>
    left.rows <= 0 ? [] : [{ ...folder, rows: takeRows(folder.rows, left, 1) }],
  );
  const orphans = takeRows(matching(orphansFor(groups, filter), view.query), left);
  const needle = currentQuery();
  // Rows the filter alone withholds, so the empty state can offer them.
  const hiddenHere =
    folders.length > 0 || everything.length > 0
      ? 0
      : view.all
        ? allRows(groups, { ...view, filter: "all" }).length
        : foldersOf(groups, { ...view, filter: "all" }).reduce((sum, one) => sum + one.rows.length, 0);
  // A sentence names a machine by its own label, never by what this computer calls itself (Q7.139).
  const selected = view.all ? undefined : state.machines.find((candidate) => candidate.id === view.machine);
  const body = listBody({
    device: state.device,
    server: state.server.state,
    registry: state.registry,
    fleet: state.machines.map((machine) => bodyMachine(state, machine)),
    selected: selected === undefined ? null : bodyMachine(state, selected),
    rows: folders.length + everything.length,
    needle: needle.trim().length > 0,
    hidden: hiddenHere,
    settingUp: settingUp(state.setup),
  });
  const speaks = body.kind === "network" || body.kind === "server" || body.kind === "unreachable";
  useEffect(() => onSpeaks?.(speaks), [onSpeaks, speaks]);

  return (
    <>
    {/* Asked and not answered yet: a shape, and one spoken line, since the shape is hidden from a screen reader. */}
    {body.kind === "skeleton" && pinned.length === 0 && (
      <>
        <Skeleton rows={4} />
        <p role="status" className="sr-only">
          {state.machines.length === 0 ? "Loading your machines" : "Loading sessions"}
        </p>
      </>
    )}

    {/* Only from a registry that answered: no machines would otherwise be a guess. */}
    {body.kind === "no_machines" && state.hidden.length > 0 && (
      <HiddenHere hidden={state.hidden} className="px-4 py-6 text-center" />
    )}
    {body.kind === "no_machines" && state.hidden.length === 0 && (
      <div className="px-4 py-6 text-center">
        <p className="text-sm text-muted">No machines yet.</p>
        {mayAddMachine(state.me) ? (
          <>
            {/* Below lg only: at lg `NothingSelected` draws the command in the pane. */}
            <div className="lg:hidden">
              <p className="mt-3 text-xs text-muted">Run this on the {AGENT_HOST_OS} machine you want to use, and sign in there:</p>
              <div className="text-left">
                <CommandLine command={installCommand(controlPlaneOrigin())} />
              </div>
            </div>
          </>
        ) : (
          <p className="mx-auto mt-2 max-w-xs text-xs text-muted">{machineQuotaNotice(state.me)}</p>
        )}
      </div>
    )}

    {pinned.length > 0 && (
      <GroupSection
        icon={Pin}
        name="Pinned"
        id={PINNED_FOLDER}
        space={drag.spaceFor(PINNED_FOLDER)}
        sliding={drag.sliding}
      >
        {pinned.map((row, index) => (
          <SessionLine
            key={row.key}
            row={row}
            state={state}
            selected={row.key === activeKey}
            indented
            drag={drag.bind(row, PINNED_FOLDER)}
            lifted={drag.dragging === row.key}
            pressed={drag.pressing === row.key && drag.dragging !== row.key}
            sliding={drag.sliding}
            shift={drag.shiftFor(PINNED_FOLDER, index, row.key)}
          />
        ))}
      </GroupSection>
    )}

    {everything.length > 0 && (
      <GroupSection
        icon={Layers}
        name="All chats"
        id={ALL_FOLDER}
        space={drag.spaceFor(ALL_FOLDER)}
        sliding={drag.sliding}
      >
        {everything.map((row, index) => (
          <SessionLine
            key={row.key}
            row={row}
            state={state}
            selected={row.key === activeKey}
            indented
            drag={drag.bind(row, ALL_FOLDER)}
            lifted={drag.dragging === row.key}
            pressed={drag.pressing === row.key && drag.dragging !== row.key}
            sliding={drag.sliding}
            shift={drag.shiftFor(ALL_FOLDER, index, row.key)}
          />
        ))}
      </GroupSection>
    )}

    {folders.map((folder) => (
      <FolderSection
        key={folder.id}
        folder={folder}
        state={state}
        activeKey={activeKey}
        drag={drag}
      />
    ))}

    {/* Shown rather than dropped, on every tab: a vanished session is the worse failure. */}
    {orphans.length > 0 && (
      <Section name="No longer granted" count={orphans.length}>
        {orphans.map((row) => (
          <SessionLine
            key={row.key}
            row={row}
            state={state}
            selected={row.key === activeKey}
            indented
          />
        ))}
      </Section>
    )}

    {/* What was not reached, by name, where there is nothing else to draw; over rows the pill says it (Q3.659, Q3.709). */}
    {body.kind === "network" && <Unreachable cause={{ what: "network" }} split={splits(state, activeKey)} onConnected={onConnected} />}
    {body.kind === "server" && (
      <Unreachable cause={{ what: "server", why: body.why }} split={splits(state, activeKey)} onConnected={onConnected} />
    )}
    {body.kind === "unreachable" && <Unreachable cause={{ what: "machines", names: body.names }} onConnected={onConnected} />}
    {body.kind === "sessions_failed" && <Unreachable cause={{ what: "sessions", name: body.name }} onConnected={onConnected} />}

    {/* Ask the unfiltered question before claiming the machine is empty. */}
    {QUIET.has(body.kind) && (
      <div className="px-4 py-6 text-center">
        {body.kind === "no_match" ? (
          // The only exit from a typo: the needle is not persisted and some browsers draw no native clear.
          <>
            <p className="text-sm text-muted">Nothing matches.</p>
            <Button className="mt-3" onClick={() => setQuery("")}>
              Clear search
            </Button>
          </>
        ) : body.kind === "owner_disabled" ? (
          <p className="text-sm text-muted">
            This machine&rsquo;s owner has been disabled, so it is not being reached.
          </p>
        ) : body.kind === "over_limit" ? (
          <p className="text-sm text-muted">
            This machine is over the machine limit, so it is not being reached.
          </p>
        ) : body.kind === "filtered" ? (
          <>
            <p className="text-sm text-muted">
              {body.hidden === 1 ? "One conversation here" : `${body.hidden} conversations here`}
              {filter === "ended" ? ", none of them ended." : ", all of them ended."}
            </p>
            <Button className="mt-3" onClick={() => setFilter("all")}>
              Show all
            </Button>
          </>
        ) : body.kind === "refused" ? (
          // Asking again changes nothing here: the reason is what somebody acts on.
          <p className="text-sm text-muted">
            {body.name} is unreachable: {OFFLINE_TEXT[body.reason]}
          </p>
        ) : (
          <>
            <p className="text-sm text-muted">No sessions here yet.</p>
            <p className="mx-auto mt-2 max-w-xs text-xs text-muted">
              New session, at the bottom of this list, starts one.
            </p>
          </>
        )}
      </div>
    )}
    </>
  );
}

/** How long a spoken "Connected" stands before the region empties again. */
const SAID_MS = 4_000;

/** The bodies that state something calmly and offer at most a way to widen the view. */
const QUIET: ReadonlySet<Body["kind"]> = new Set<Body["kind"]>([
  "no_match",
  "owner_disabled",
  "over_limit",
  "filtered",
  "refused",
  "no_sessions",
]);

function bodyMachine(state: AppState, machine: MachineState): BodyMachine {
  return {
    name: machine.name,
    reach: machine.reach,
    offlineReason: machine.offlineReason,
    ownerDisabled: machine.ownerDisabled,
    overLimit: !machine.ownerDisabled && machine.overLimit,
    sessions: state.listed.has(machine.id) ? "known" : state.sessionsFailed.has(machine.id) ? "failed" : "unknown",
    doubted: state.doubted.has(machine.id),
    // A row just created is not this computer's yet for a moment, so one not enrolled counts too.
    settingUp: settingUp(state.setup) && (machine.id === state.localMachineId || !machine.enrolled),
  };
}

/** With no machine held and no conversation open, the pane at `lg` carries the control and the accounts, as it carries the installer's command. */
function splits(state: AppState, activeKey: SessionKey | null): boolean {
  return state.machines.length === 0 && activeKey === null;
}

/** The sr-only h1 is the only heading on the phone's primary screen. */
function SidebarHeader({
  state,
  machines,
  needle,
  onMenu,
  unchecked,
  board,
}: {
  state: AppState;
  machines: number;
  needle: string;
  onMenu: () => void;
  /** Nothing has been read yet, so nothing can be said of what is waiting. */
  unchecked: boolean;
  board: boolean;
}): ReactNode {
  const waiting = sessionLists(state).blocked;
  // A device asking to be let in to a machine waits on the same person, and has no session row to say so on.
  const cards = state.asking.length > 0;
  // One its card answers for is let in to every machine by it, so no machine's own list is offered beside it; a card about agents answers for no device (Q1.668).
  const answered = state.asking.some((ask) => ask.kind !== "machine");
  const asking = waiting.length === 0 && !answered ? waitingMachine(state.machines, state.devicesWaiting) : null;
  return (
    <div className="pt-safe flex shrink-0 items-center gap-1.5 px-3 pb-2">
      <h1 className="sr-only">Reemoat</h1>
      <IconButton icon={MenuIcon} label="Menu" size="bar" onClick={onMenu} className="-ml-1.5 lg:hidden" />
      {machines > 0 && <ChatSearch value={needle} board={board} />}
      {/* To the longest-waiting session; the dot is a sibling because `IconButton` takes no children, hence `pointer-events-none`. */}
      <span className="relative ml-auto inline-flex shrink-0">
        <IconButton
          icon={Bell}
          label={
            unchecked
              ? "Not checked yet"
              : waiting.length > 0
                ? `${waiting.length} waiting on you`
                : asking !== null || cards
                  ? "A device is waiting to be let in"
                  : "Nothing is waiting on you"
          }
          size="chip"
          disabled={waiting.length === 0 && asking === null && !cards}
          onClick={() => {
            const first = waiting[0];
            if (first !== undefined) navigate(sessionPath(first.ref));
            else if (asking !== null) navigate(machineListPath(asking, "devices"));
            else if (cards) navigate(settingsPath("devices"));
          }}
        />
        {(waiting.length > 0 || asking !== null || cards) && (
          <span className="pointer-events-none absolute top-1 right-1 h-2 w-2 rounded-full bg-brand ring-2 ring-ink" />
        )}
      </span>
    </div>
  );
}

/** The selected tab's own pill is this span's ground, so it rides a scroll, a reorder or a resize with its tab (Q3.656). */
function TabLabel({ tab }: { tab: MachineTab }): ReactNode {
  return (
    <span data-tab-pill={tab.id} className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 ${tab.selected ? "bg-raised" : ""}`}>
      {tab.name}
      {tab.blockedCount > 0 && (
        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-2xs font-semibold text-on-brand [@media(pointer:coarse)]:h-5 [@media(pointer:coarse)]:min-w-5">
          {tab.blockedCount}
        </span>
      )}
    </span>
  );
}

// Order is the store's, never activity or reachability, which flicker on the poll.
function MachineTabs({
  tabs,
  lead,
  canAdd,
  pill,
}: {
  tabs: MachineTab[];
  /** The board or All, whichever leads (Q3.749). */
  lead: MachineTab;
  canAdd: boolean;
  pill: TabPill;
}): ReactNode {
  const lone = tabs.length === 1;
  const selected = tabs.find((tab) => tab.selected)?.id ?? null;
  const stripRef = useRef<HTMLDivElement | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const drag = useMachineDrag({ axis: "x", tabs });
  // One stable callback ref: an inline arrow would re-attach on every poll render.
  const hold = useCallback(
    (node: HTMLDivElement | null): void => {
      scroller.current = node;
      drag.scrollerRef(node);
      pill.scrollerRef(node);
    },
    [drag.scrollerRef, pill.scrollerRef],
  );
  const holdStrip = useCallback(
    (node: HTMLDivElement | null): void => {
      stripRef.current = node;
      pill.stripRef(node);
    },
    [pill.stripRef],
  );
  // Before paint: the new tab's own pill is hidden until the traveller reaches it, so a tap never teleports it.
  const current = lead.selected ? lead.id : selected;
  const shown = useRef(current);
  useLayoutEffect(() => {
    const previous = shown.current;
    shown.current = current;
    if (previous === null || current === null || previous === current || pill.turning()) return;
    pill.moveTo(previous, current);
  }, [current]);
  const fade = useRef<HTMLDivElement | null>(null);
  // Keyed on the selection, not an inline ref, which re-scrolled on every render and yanked a dragged strip back.
  // A travelling pill scrolls the strip itself, on its own curve; this is for a change nothing animated.
  useEffect(() => {
    if (lone || selected === null || pill.travelling()) return;
    stripRef.current
      ?.querySelector(`[data-machine="${CSS.escape(selected)}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected, lone]);

  // One pixel of slack for rounded scroll metrics; keyed on `lone` because the fade ref is null with one machine.
  useEffect(() => {
    const box = scroller.current;
    const edge = fade.current;
    if (box === null || edge === null) return;
    const layout = (): void => {
      const rail = box.clientWidth;
      const room = box.scrollWidth - rail;
      edge.classList.toggle("is-cut", rail > 0 && box.scrollLeft < room - 1);
    };
    const sizes = new ResizeObserver(layout);
    sizes.observe(box);
    const row = box.firstElementChild;
    if (row !== null) sizes.observe(row);
    box.addEventListener("scroll", layout, { passive: true });
    return () => {
      sizes.disconnect();
      box.removeEventListener("scroll", layout);
    };
  }, [lone]);

  return (
    <div
      ref={holdStrip}
      className="relative flex shrink-0 items-center border-b border-edge px-1.5"
    >
      {/* The pill between tabs, first so every label paints over it; three pieces so its ends stay round at any width. */}
      <span ref={pill.travellerRef} aria-hidden="true" className="pointer-events-none absolute top-0 left-0 hidden">
        <span className="absolute top-0 left-0 h-8 w-8 rounded-full bg-raised" />
        <span className="absolute top-0 left-0 h-8 w-16 origin-left bg-raised" />
        <span className="absolute top-0 left-0 h-8 w-8 rounded-full bg-raised" />
      </span>

      {/* The leading tab stays outside the scroller so it can never scroll away. */}
      <button
        type="button"
        onClick={() => selectMachine(lead.id)}
        aria-pressed={lead.selected}
        className={`tap relative flex min-h-11 shrink-0 items-center px-1 text-xs whitespace-nowrap ${
          lead.selected ? "text-fg" : "text-muted hover:text-fg"
        }`}
      >
        <TabLabel tab={lead} />
      </button>

      {/* Outside the scroller: an absolute child of an overflow box travels with its content. */}
      <div className="relative min-w-0 flex-1">
        <div
          ref={hold}
          className={lone ? "" : "no-scrollbar overflow-x-auto overscroll-x-contain"}
        >
          <div className={`flex ${lone ? "w-full" : "w-max"}`}>
            {tabs.map((tab, index) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => selectMachine(tab.id)}
                aria-pressed={tab.selected}
                style={
                  drag.shiftFor(index) === 0
                    ? undefined
                    : { transform: `translateX(${String(drag.shiftFor(index))}px)` }
                }
                // A hold reorders and a flick does not: the slop that tells the swipe it is horizontal already killed the hold.
                {...drag.bind(tab.id, index)}
                className={`tap relative flex min-h-11 items-center px-1 text-xs whitespace-nowrap ${
                  lone ? "flex-1 justify-center" : "min-w-22 shrink-0 justify-center"
                } ${tab.selected ? "text-fg" : "text-muted hover:text-fg"} ${
                  // `slides`, not a transition utility: the unlayered `.tap` resets the transition property.
                  drag.sliding && drag.dragging !== tab.id ? "slides" : ""
                } ${drag.dragging === tab.id ? "z-10 bg-ink shadow-lg will-change-transform" : ""}`}
              >
                <TabLabel tab={tab} />
              </button>
            ))}
          </div>
        </div>
        {/* `pointer-events-none` so the half-visible tab under the fade stays selectable. */}
        {!lone && (
          <div
            ref={fade}
            aria-hidden="true"
            className="edge-fade pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-ink/70 to-transparent"
          />
        )}
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {drag.announcement}
      </p>

      {canAdd && (
      <button
        type="button"
        onClick={() => navigate(settingsPath("machines"))}
        aria-label="Add a machine"
        title="Add a machine"
        className="tap flex min-h-11 shrink-0 items-center justify-center px-4 text-muted hover:text-fg"
      >
        <Icon as={Plus} size={14} />
      </button>
      )}
    </div>
  );
}

const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "ended", label: "Ended" },
  { value: "all", label: "All" },
];

const TASK_FILTERS: readonly { value: TaskFilter; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "all", label: "All" },
];

function ChatSearch({ value, board }: { value: string; board: boolean }): ReactNode {
  const filter = currentFilter();
  const taskFilter = currentTaskFilter();
  return (
    <>
      <span className="relative min-w-0 flex-1">
        <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-faint">
          <Icon as={Search} size={13} />
        </span>
        {/* Autofill opt-outs: a password manager once filled this box with the account's email. */}
        <input
          type="search"
          name="session-filter"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          data-1p-ignore=""
          data-lpignore="true"
          value={value}
          onChange={(event) => setQuery(event.target.value)}
          aria-label={board ? "Search tasks" : "Search sessions"}
          placeholder={board ? "Search tasks" : "Search"}
          className="w-full rounded-md border border-edge-strong bg-ink py-2 pr-2.5 pl-8 text-sm outline-none"
        />
      </span>
      {/* Lit only when the filter is off its default, since the default already withholds ended rows. */}
      {board ? (
        // Tasks done more than a day ago are withheld by default, so the control that widens it sits where the session filter does.
        <Dropdown
          variant="icon"
          icon={ListFilter}
          label={`Showing ${TASK_FILTERS.find((item) => item.value === taskFilter)?.label ?? "All"}`}
          lit={taskFilter !== "open"}
          align="right"
          className="shrink-0"
          items={TASK_FILTERS}
          value={taskFilter}
          onChange={setTaskFilter}
        />
      ) : (
        <Dropdown
          variant="icon"
          icon={ListFilter}
          label={`Showing ${FILTERS.find((item) => item.value === filter)?.label ?? "All"}`}
          lit={filter !== "active"}
          align="right"
          className="shrink-0"
          items={FILTERS}
          value={filter}
          onChange={setFilter}
        />
      )}
    </>
  );
}

function GroupSection({
  icon,
  name,
  id,
  children,
  space = 0,
  sliding = false,
}: {
  icon: typeof Pin;
  name: string;
  id: FolderId;
  children: ReactNode;
  // The group joined takes a row's height and the one left gives it back; translating rows alone would overlap what follows.
  space?: number;
  sliding?: boolean;
}): ReactNode {
  // A query overrides collapse, as `foldersOf` does.
  const collapsed = currentQuery().trim().length === 0 && isFolderCollapsed(id);
  return (
    // Animated on the rows' clock while dragging, off at rest so a reflowed layout does not animate back.
    <section
      className={sliding ? "transition-[margin-bottom]" : ""}
      style={space === 0 ? undefined : { marginBottom: `${space}px` }}
    >
      <h2>
        <button
          type="button"
          onClick={() => toggleFolder(id)}
          aria-expanded={!collapsed}
          className="tap flex min-h-9 w-full items-center gap-1.5 py-1.5 pr-2 pl-3 text-left hover:bg-raised"
        >
          <Icon as={icon} size={12} className="shrink-0 text-faint" />
          <span className="min-w-0 truncate text-xs text-faint">{name}</span>
          <span className={`shrink-0 text-muted transition-transform ${collapsed ? "" : "rotate-90"}`}>
            <Icon as={ChevronRight} size={13} />
          </span>
        </button>
      </h2>
      {!collapsed && children}
    </section>
  );
}

// Not collapsible: these rows explain a disappearance.
function Section({ name, count, children }: { name: string; count: number; children: ReactNode }): ReactNode {
  return (
    <section>
      <h2 className="flex items-center gap-1.5 px-3 pt-3 pb-1 text-xs text-faint">
        <span className="min-w-0 truncate">{name}</span>
        <span className="ml-auto">{count}</span>
      </h2>
      {children}
    </section>
  );
}

function FolderSection({
  folder,
  state,
  activeKey,
  drag,
}: {
  folder: Folder;
  state: AppState;
  activeKey: SessionKey | null;
  drag: RowDrag;
}): ReactNode {
  return (
    <section
      className={drag.sliding ? "transition-[margin-bottom]" : ""}
      style={{ marginBottom: `${drag.spaceFor(folder.id)}px` }}
    >
      <h2>
        {/* Two controls rather than one button: a button inside a button is invalid HTML. */}
        <div className="group/folder flex min-h-9 items-center pr-2 hover:bg-raised">
          <button
            type="button"
            onClick={() => toggleFolder(folder.id)}
            aria-expanded={!folder.collapsed}
            title={folder.path.length > 0 ? folder.path : undefined}
            className="tap flex min-w-0 flex-1 items-center gap-1.5 py-1.5 pl-3 text-left"
          >
          <Icon as={FolderIcon} size={12} className="shrink-0 text-faint" />
          <span className="min-w-0 truncate text-xs text-faint">{folder.name}</span>
            <span
              className={`shrink-0 text-muted transition-transform ${folder.collapsed ? "" : "rotate-90"}`}
            >
              <Icon as={ChevronRight} size={13} />
            </span>
          </button>
          {/* `chip` grows vertically only, so its 44px target stays off the collapse button beside it. */}
          <IconButton
            icon={Plus}
            label={`New session in ${folder.name}`}
            size="chip"
            onClick={() => navigate(newPath(folder.machineId, folder.path))}
            className="ml-1 opacity-0 group-hover/folder:opacity-100 focus-visible:opacity-100 [@media(pointer:coarse)]:opacity-100"
          />
        </div>
      </h2>
      {!folder.collapsed &&
        folder.rows.map((row, index) => (
          <SessionLine
            key={row.key}
            row={row}
            state={state}
            selected={row.key === activeKey}
            folderPath={folder.path}
            indented
            drag={drag.bind(row, folder.id)}
            lifted={drag.dragging === row.key}
            pressed={drag.pressing === row.key && drag.dragging !== row.key}
            sliding={drag.sliding}
            shift={drag.shiftFor(folder.id, index, row.key)}
          />
        ))}
    </section>
  );
}

function SessionLine({
  row,
  state,
  selected,
  folderPath = null,
  indented = false,
  drag,
  lifted = false,
  pressed = false,
  sliding = false,
  shift = 0,
}: {
  row: SessionRow;
  state: AppState;
  selected: boolean;
  folderPath?: string | null;
  indented?: boolean;
  drag?: Record<string, unknown>;
  lifted?: boolean;
  pressed?: boolean;
  sliding?: boolean;
  shift?: number;
}): ReactNode {
  const at = row.snapshot.turnStartedAt ?? row.snapshot.lastEventAt ?? row.snapshot.createdAt;
  const waiting = humanRequests(row.snapshot).length;
  const roots = state.rootsByMachine.get(row.ref.machineId) ?? [];
  const label = sessionLabel(row, roots);
  const machine = machineDisplayName({ id: row.ref.machineId, name: row.machineName }, state.localMachineId);
  const nickname = nicknameLine(row.snapshot);
  // Only when the daemon gave up; a session still resuming is an ordinary row.
  const stalled = resumeStalled(row.snapshot)
    ? resumeFailureText(
        row.snapshot.resume?.error?.code ?? "no_agent_session_id",
        row.snapshot.resume?.error?.message ?? "",
        row.snapshot.agent,
        row.machineName,
      )
    : null;
  const [renaming, setRenaming] = useState(false);
  const openMenu = useRef<((at: MenuPoint) => void) | null>(null);
  const dragContextMenu = drag?.onContextMenu as ((event: ReactMouseEvent<HTMLElement>) => void) | undefined;

  return (
    <div
      {...drag}
      // Anywhere on the row opens its own menu at the pointer (Q3.759); a press the drag holds, or a field's own menu, is left alone.
      onContextMenu={(event) => {
        dragContextMenu?.(event);
        if (event.defaultPrevented || !event.currentTarget.contains(event.target as Node) || isTypingInto(event.target)) return;
        if (openMenu.current === null) return;
        event.preventDefault();
        openMenu.current({ x: event.clientX, y: event.clientY });
      }}
      style={shift === 0 ? undefined : { transform: `translateY(${shift}px)` }}
      // Transition only while a drag is live and never on the row under the pointer, or rows overshoot on drop and crawl after the finger. No `.press` here.
      className={`group relative flex items-center ${sliding ? "select-none" : ""} ${
        sliding && !lifted ? "transition-transform" : ""
      } ${
        lifted
          ? "z-10 bg-surface shadow-lg will-change-transform"
          : pressed
            ? // A shadow, never a scale: `measure` reads this row's height when it arms.
              "z-10 bg-raised shadow-md"
            : selected
              ? "bg-raised"
              : "hover:bg-raised/50"
      }`}
    >
      <button
        onClick={() => navigate(sessionPath(row.ref))}
        aria-current={selected ? "page" : undefined}
        className={`tap flex min-w-0 flex-1 items-center gap-2 py-3.5 pr-3 text-left lg:py-2.5 ${
          indented || folderPath !== null ? "pl-8" : "pl-3"
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {/* A row remembered from an earlier sitting says nothing of now: its slot is kept, and the dot lands with the answer (Q3.767). */}
            {state.listed.has(row.ref.machineId) ? <StatusDot session={row.snapshot} /> : <span className="h-2.5 w-2.5 shrink-0" />}
            {renaming ? (
              // `data-no-drag`: otherwise selecting in the field arms the row drag.
              <span data-no-drag className="flex min-w-0 flex-1">
                <RenameField
                  sessionRef={row.ref}
                  current={row.snapshot.title ?? null}
                  placeholder={label}
                  onDone={() => setRenaming(false)}
                  className="-mx-1"
                />
              </span>
            ) : (
              <span
                onDoubleClick={() => setRenaming(true)}
                className={`min-w-0 truncate text-sm ${waiting > 0 ? "font-semibold" : ""}`}
              >
                {label}
              </span>
            )}
          </div>
          {/* A waiting row says so with its weight and its dot and keeps this line: what it is asking is the card's (Q3.691). */}
          {stalled !== null ? (
            <div className="mt-0.5 truncate text-xs text-danger">{stalled}</div>
          ) : (
            // Sans at `text-2xs` (web-typography.md): the nickname, the harness's mark and the machine, one gap apart; no path.
            // In em, so the gap grows with the step a finger gets (Q3.681, Q3.691).
            <div className="mt-0.5 flex min-w-0 items-center gap-[2em] text-2xs text-muted">
              {nickname !== null && <span className="shrink-0">{nickname}</span>}
              <AgentMark agent={row.snapshot.agent} />
              <MachineLabel name={machine} />
            </div>
          )}
        </div>
        {/* A fixed slot: the age changes width on the poll, which would move every name's truncation. */}
        <span className="w-9 shrink-0 text-right text-xs text-muted tabular-nums">
          {shortDuration(elapsedSince(row, at))}
        </span>
      </button>

      {/* `mr-2.5` so the kebab's grown tap pad ends at the scroller's edge rather than overflowing it. */}
      {/* `data-no-drag`: a mouse drag would otherwise retarget the kebab's click to the row. */}
      <span data-no-drag className="mr-2.5">
        <SessionMenu sessionRef={row.ref} state={state} size="sm" onRename={() => setRenaming(true)} opener={openMenu} />
      </span>
    </div>
  );
}

function SidebarFoot({ machine, disabled, board }: { machine: MachineId | null; disabled: boolean; board: boolean }): ReactNode {
  return (
    // `pb-2` inside, not beside `pb-safe`, which is unlayered and would win.
    <div className="pb-safe shrink-0 px-3 pt-3">
      <div className="pb-2">
        {board ? (
          <Button size="sm" className="w-full" disabled={disabled} onClick={() => navigate(newTaskPath())}>
            <Icon as={Plus} size={16} />
            New task
          </Button>
        ) : (
          <Button
            size="sm"
            className="w-full"
            disabled={disabled}
            onClick={() => navigate(machine === null ? newPath() : newPath(machine))}
          >
            <Icon as={Plus} size={16} />
            New session
          </Button>
        )}
      </div>
      {/* No plugin rows in the rail: where a row sits is its reader's, and nothing else may move one (Q3.674). */}
    </div>
  );
}

/** `said` keeps its newlines: one host refusal ends with a command somebody retypes. */
export function SetupNotice({ setup }: { setup: SetupState }): ReactNode {
  const [busy, setBusy] = useState(false);
  const retry = (): void => {
    setBusy(true);
    void store.retrySetUp().finally(() => setBusy(false));
  };
  if (setup.step !== "failed") {
    return (
      <div className="mx-3 mb-2 shrink-0 rounded-md border border-edge-strong bg-raised px-3 py-2 text-xs text-fg">
        {setup.step === "creating" ? "Setting this computer up…" : "Starting the daemon on this computer…"}
      </div>
    );
  }
  return (
    <div className="mx-3 mb-2 shrink-0 rounded-md border border-edge-strong bg-raised px-3 py-2 text-xs text-fg">
      <p>This computer could not be set up.</p>
      {setup.said !== null && (
        <p className="mt-1 whitespace-pre-line break-words text-muted">{setup.said}</p>
      )}
      <Button size="sm" onClick={retry} disabled={busy} ariaLabel="Try again" className="mt-2 min-w-20">
        {busy ? <Spinner /> : "Try again"}
      </Button>
    </div>
  );
}

