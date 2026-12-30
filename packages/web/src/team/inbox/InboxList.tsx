import { DayTime } from "../DayTime";
import { AlarmClockOff, Archive, ArchiveRestore, BellOff, Bot, CircleCheck, Clock, ExternalLink, FileText, FolderClosed, ListChecks, Mail, MailOpen, Repeat, Trash2 } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { isTypingInto } from "../../keys";
import { currentLayers, keysFree } from "../../ui/overlay";
import { Button, Empty, Skeleton } from "../../ui/bits";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { noticeWords, ownTime, wakeWords } from "../inbox";
import { rightsOf } from "../roles";
import { RowActions } from "../../ui/kit/RowActions";
import type { MenuIcon, MenuItem } from "../../ui/kit/menuModel";
import { toneOf } from "./tone";
import { InboxSwitch } from "./InboxSwitch";
import { boxOf, leadOf, lineOf, rowWords, titled, type Box } from "./words";
import { requestOfRow } from "../apps/words";
import { runErrorWords } from "../usage/model";
import { inboxKeyOf } from "../shortcuts";
import { fromInbox } from "./trail";
import { useInboxFilter } from "./useInboxFilter";
import { useDisplay } from "./display";
import { SnoozeMenu } from "./SnoozeMenu";
import { ago, AgentAvatar, Modal, PersonAvatar, StatusMark } from "../parts";
import { plainLine } from "../plainLine";
import { categoryOf, finished, liveStatuses, statusName } from "../statuses";
import { useNewTab } from "../views/newTab";
import { ActionMenu, Button as KitButton, Face, Icon, Text, Dot, Inline, List, ListRow, PanelDetail, PanelNote, PanelRow, PanelSection, PeekCard, Stack, usePeek, type Peek, type PeekAct } from "@reemoat/ui";
import { at, go, href, useRoute } from "../route";
import type { InboxRow, Task } from "../types";

const RequestDialog = lazy(() => import("../apps/RequestDialog").then((module) => ({ default: module.RequestDialog })));

/** Kept for the life of the page, as the panel is drawn again whenever a screen changes. */
let spread = false;

export const boxHref = (box: Box): string => (box === "inbox" ? href.page("work", "inbox") : at(`work/inbox/${box}`));

/** The rows of one box, and what else they need to be read. */
export function useBox(box: Box): { all: InboxRow[] | null } {
  const { store, state } = useApp();
  const missing = box === "archive" && state.archived === null;
  useEffect(() => {
    if (missing) void store.box.loadArchive();
  }, [store, missing]);
  return { all: box === "inbox" ? state.inbox : box === "snoozed" ? (state.inbox === null ? null : state.snoozed) : (state.archived?.rows ?? null) };
}

/** What a list's rows open over the page: the menu at the pointer, the snooze menu at its row, and their windows. */
export interface RowLayer {
  /** At what was pressed, else at the row itself. */
  snooze(row: InboxRow, from?: HTMLElement): void;
  menu(label: string, items: MenuItem[], at: { x: number; y: number }): void;
  wish(row: InboxRow): void;
  newTab(url: string): void;
  layer: ReactNode;
}

function useRowLayer(list: RefObject<HTMLElement | null>): RowLayer {
  const { store } = useApp();
  const tab = useNewTab();
  const [snoozing, setSnoozing] = useState<{ row: InboxRow; from: Element } | null>(null);
  const [timing, setTiming] = useState<InboxRow | null>(null);
  const [wished, setWished] = useState<InboxRow | null>(null);
  const [menu, setMenu] = useState<{ label: string; items: MenuItem[]; at: { x: number; y: number } } | null>(null);
  return {
    snooze: (row, from) => {
      const found = from ?? list.current?.querySelector(`[data-row="${row.taskId}"]`);
      if (found != null) setSnoozing({ row, from: found });
    },
    menu: (label, items, point) => setMenu({ label, items, at: point }),
    wish: setWished,
    newTab: tab.open,
    layer: (
      <>
        {tab.link}
        {menu !== null && <ActionMenu key={`${menu.at.x},${menu.at.y}`} at={menu.at} label={menu.label} items={menu.items} onClose={() => setMenu(null)} />}
        {snoozing !== null && <SnoozeMenu from={snoozing.from} onPick={(until) => void store.box.snooze(snoozing.row, until)} onOwnTime={() => setTiming(snoozing.row)} onClose={() => setSnoozing(null)} />}
        {timing !== null && <OwnTime onClose={() => setTiming(null)} onSnooze={(until) => void store.box.snooze(timing, until)} />}
        {wished !== null && (
          <Suspense fallback={null}>
            <RequestDialog asked={requestOfRow(wished.details)} agentId={wished.agentId ?? ""} onClose={() => setWished(null)} />
          </Suspense>
        )}
      </>
    ),
  };
}

/** What the panel shows while no inbox page is open; kept from page to page, and the inbox after a reload. */
let kept: Box = "inbox";

/** The inbox in the side panel: the switch, then one line to a row. On the inbox page the switch and the page's are one, read from the address. */
export function InboxPanel(): ReactNode {
  const { state } = useApp();
  const route = useRoute();
  const onPage = route.section === "work" && route.page === "inbox";
  const [own, setOwn] = useState<Box>(kept);
  const box = onPage ? boxOf(route.id) : own;
  const [more, setMore] = useState(spread);
  const { all: every } = useBox(box);
  const filtering = useInboxFilter();
  const all = every === null ? null : filtering.rows(every, box);
  const display = useDisplay(state.workspace?.id);
  const list = useRef<HTMLDivElement | null>(null);
  const rowLayer = useRowLayer(list);
  const peek = usePeek<string>();
  const limit = display.rows === 0 ? Number.POSITIVE_INFINITY : display.rows;
  const shown = all === null ? null : more ? all : all.slice(0, limit);
  const spreadTo = (next: boolean): void => {
    spread = next;
    setMore(next);
  };
  const choose = (next: Box): void => {
    if (onPage) go(boxHref(next));
    else setOwn((kept = next));
  };
  const carded = shown?.find((one) => one.taskId === peek.shown?.id);
  return (
    <div ref={list} className="contents">
      <PanelSection label="Inbox" lead={<InboxSwitch box={box} onBox={choose} onPage={onPage} />}>
        {shown === null ? (
          state.inboxFailed ? <PanelNote row role="alert">The inbox did not load.</PanelNote> : <PanelNote row>Loading…</PanelNote>
        ) : shown.length === 0 && filtering.count > 0 ? (
          <>
            <PanelNote row>Nothing matches the filters.</PanelNote>
            <PanelRow faint label="Clear" onPress={filtering.clear} />
          </>
        ) : shown.length === 0 ? (
          <PanelNote row>Nothing here.</PanelNote>
        ) : (
          <>
            {shown.map((row) => (
              <InboxPanelRow key={row.taskId} row={row} box={box} layer={rowLayer} peek={peek} compact={display.compact} />
            ))}
            {all !== null && all.length > limit && <PanelRow faint label={more ? "Show less" : `Show ${all.length - limit} more`} onPress={() => spreadTo(!more)} />}
          </>
        )}
      </PanelSection>
      {carded !== undefined && <RowCard key={carded.taskId} row={carded} box={box} layer={rowLayer} peek={peek} />}
      {rowLayer.layer}
    </div>
  );
}

/** The page: every row with its words, time and Try again, narrowed by its filters. */
export function InboxList({ box }: { box: Box }): ReactNode {
  const { store, state } = useApp();
  const { all } = useBox(box);
  const filtering = useInboxFilter();
  const rows = all === null ? null : filtering.rows(all, box);
  const section = useRef<HTMLElement | null>(null);
  const rowLayer = useRowLayer(section);
  useInboxKeys(section, rows ?? [], box, rowLayer);
  return (
    <section aria-label="Inbox" ref={section}>
      <Stack gap="s">
      {filtering.chips !== null && (
        <Inline gap="2xs" wrap>
          {filtering.chips}
        </Inline>
      )}
      {rows === null ? (
        state.inboxFailed ? (
          <Empty failed action={<Button size="sm" onClick={() => void store.box.load()}>Retry</Button>}>The inbox did not load.</Empty>
        ) : (
          <Skeleton rows={3} />
        )
      ) : rows.length === 0 ? (
        filtering.count === 0 ? (
          <PanelNote>Nothing here.</PanelNote>
        ) : (
          <Empty action={<Button size="sm" onClick={filtering.clear}>Clear</Button>}>Nothing matches the filters.</Empty>
        )
      ) : (
        <List label="Inbox rows">
          {rows.map((row) => (
            <InboxPageRow key={row.taskId} row={row} box={box} layer={rowLayer} />
          ))}
        </List>
      )}
      {box === "archive" && rows !== null && state.archived !== null && state.archived.next !== null && (
        <Button size="sm" tone="ghost" onClick={() => void store.box.loadArchive(true)}>Show more</Button>
      )}
      </Stack>
      {filtering.menu}
      {rowLayer.layer}
    </section>
  );
}

/** The page a row leads to. */
export function destOf(row: InboxRow): string {
  if (row.kind === "project_owner_joined" && row.projectId) return href.project(row.projectId);
  return row.docId ? href.doc(row.docId) : row.autopilotId ? href.autopilot(row.autopilotId) : row.agentId ? href.agentWaiting(row.agentId) : href.task(row.taskId);
}

/** A row whose page is its task's. */
export const onTask = (row: InboxRow): boolean => destOf(row) === href.task(row.taskId) && row.kind !== "app_request" && row.kind !== "quick_task_failed";

/** What can be done with a row beyond reading it, asked the same way by its menu, its card, the head and the keys. */
export function useRowWork(): { task: (row: InboxRow) => Task | undefined; canFinish: (row: InboxRow) => boolean; finish: (row: InboxRow) => Promise<void>; unfollow: (row: InboxRow) => Promise<void> } {
  const { store, state } = useApp();
  const to = liveStatuses(state.statuses).find((one) => one.category === "done")?.key;
  const task = (row: InboxRow): Task | undefined => state.tasks.find((one) => one.id === row.taskId);
  const canFinish = (row: InboxRow): boolean => {
    const found = task(row);
    return found !== undefined && to !== undefined && rightsOf(state.workspace?.role).write && !finished(categoryOf(found));
  };
  return {
    task,
    canFinish,
    finish: async (row) => {
      const found = task(row);
      if (found !== undefined && to !== undefined && canFinish(row)) await store.box.finish(found.id, to, found.status);
    },
    unfollow: async (row) => {
      if (task(row) !== undefined) await store.box.unfollow(row.taskId);
    },
  };
}

/** The keys that take a row away or change it; `leave` runs the work and moves to the neighbour. */
export function useRowKeys(): (what: "archive" | "done" | "unfollow" | "unread", row: InboxRow, leave: (work: () => Promise<unknown>) => Promise<void>) => void {
  const { store } = useApp();
  const work = useRowWork();
  return (what, row, leave) => {
    if (what === "archive") return void leave(() => store.box.row(row.taskId, "archive"));
    if (what === "unread") return void store.box.row(row.taskId, row.unread ? "read" : "unread");
    if (what === "done" ? work.canFinish(row) : work.task(row) !== undefined) void leave(() => (what === "done" ? work.finish(row) : work.unfollow(row)));
  };
}

/** The page's keys over the focused row; `rows` is null where they are not heard. */
function useInboxKeys(section: RefObject<HTMLElement | null>, rows: readonly InboxRow[] | null, box: Box, layer: RowLayer): void {
  const { state } = useApp();
  const work = useRowKeys();
  useEffect(() => {
    if (rows === null) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || isTypingInto(event.target) || !keysFree(currentLayers())) return;
      const what = inboxKeyOf(event);
      if (what === null) return;
      const element = (id: string | undefined): HTMLElement | null => section.current?.querySelector<HTMLElement>(`[data-row="${id}"]`) ?? null;
      const at = rows.findIndex((one) => element(one.taskId)?.contains(document.activeElement) === true);
      const row = rows[at];
      const focus = (id: string | undefined): void => element(id)?.querySelector<HTMLElement>("a[href], [data-open], button")?.focus();
      // What takes a row away hands the focus to its neighbour.
      const leave = async (run: () => Promise<unknown>): Promise<void> => {
        const next = (rows[at + 1] ?? rows[at - 1])?.taskId;
        await run();
        window.requestAnimationFrame(() => focus(next));
      };
      if (what === "down" || what === "up") focus(rows[at < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, at + (what === "down" ? 1 : -1)))]?.taskId);
      else if (what === "undo") state.undo?.back();
      else if (row === undefined || box === "archive") return;
      else if (what === "snooze") layer.snooze(row);
      else work(what, row, leave);
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
}

/** What a row does when it is pressed, and the acts of its menu; the panel, the page and the card share them. */
function useRowActs(row: InboxRow, box: Box, layer: RowLayer) {
  const { store, state, ui } = useApp();
  const work = useRowWork();
  const title = state.tasks.find((task) => task.id === row.taskId)?.title ?? row.title;
  const failed = row.kind === "task_failed" ? state.tasks.find((task) => task.id === row.taskId)?.run?.error : undefined;
  const unfiled = row.kind === "quick_task_failed" ? ((row.details ?? {}) as { words?: string; asked?: string }) : null;
  const retry = (): void => ui.newTask({ ask: unfiled?.asked ?? "", ...(row.agentId != null && { agentId: row.agentId }) });
  const open = (): void => {
    fromInbox(onTask(row) ? row.taskId : null);
    if (unfiled !== null) retry();
    else if (row.kind === "app_request") layer.wish(row);
    else go(destOf(row));
    void store.box.open(row);
  };
  const more = row.snoozedUntil !== null ? `Until ${wakeWords(row.snoozedUntil)}` : failed != null ? runErrorWords(failed, row.actor?.type === "agent" ? (state.agents.find((one) => one.id === row.actor!.id)?.name ?? "The agent") : "The agent") : unfiled?.words !== undefined && unfiled.words !== "" ? unfiled.words : plainLine(row.excerpt ?? "");
  const call = (run: () => Promise<void>) => (): void => void run();
  const toggleRead = { icon: row.unread ? MailOpen : Mail, label: row.unread ? "Mark read" : "Mark unread", onPress: call(() => store.box.row(row.taskId, row.unread ? "read" : "unread")) };
  const archive =
    box === "archive"
      ? { icon: ArchiveRestore, label: "Move to inbox", onPress: call(() => store.box.row(row.taskId, "unarchive")) }
      : { icon: Archive, label: "Archive", onPress: call(() => store.box.row(row.taskId, "archive")) };
  const snooze = box === "archive" ? null : { icon: Clock, label: box === "snoozed" ? "Change time" : "Snooze", onPress: (from?: HTMLElement) => layer.snooze(row, from) };
  const unfollow = box !== "archive" && work.task(row) !== undefined ? { icon: BellOff, label: "Unfollow and archive", onPress: call(() => work.unfollow(row)) } : null;
  const items = (): MenuItem[] => {
    const act = (label: string, icon: MenuIcon, run: () => void): MenuItem => ({ kind: "act", label, icon, onPick: run });
    const same = (one: { label: string; icon: MenuIcon; onPress: () => void }): MenuItem => act(one.label, one.icon, one.onPress);
    const out: MenuItem[] = [act("Open in new tab", ExternalLink, () => layer.newTab(destOf(row))), { kind: "line" }];
    if (box === "inbox") out.push(same(toggleRead));
    if (box === "inbox" && work.canFinish(row)) out.push(act("Done and archive", CircleCheck, call(() => work.finish(row))));
    out.push(same(archive));
    if (unfollow !== null) out.push(same(unfollow));
    if (snooze !== null) out.push(act(`${snooze.label}…`, Clock, () => snooze.onPress()));
    if (box === "snoozed") out.push(act("Stop snoozing", AlarmClockOff, call(() => store.box.unsnooze(row))));
    out.push({ kind: "line" }, { kind: "act", label: "Delete", icon: Trash2, danger: true, onPick: call(() => store.box.remove(row, box === "archive")) });
    return out;
  };
  return { title, unfiled, retry, open, items, more, toggleRead, archive, snooze, unfollow, menuLabel: `Actions for ${row.key === "" ? title : row.key}` };
}

function InboxPanelRow({ row, box, layer, peek, compact }: { row: InboxRow; box: Box; layer: RowLayer; peek: Peek<string>; compact: boolean }): ReactNode {
  const { state } = useApp();
  const route = useRoute();
  const names = useNames();
  const { title, open, items, more, archive, snooze, menuLabel } = useRowActs(row, box, layer);
  const tone = toneOf(row.kind);
  const fresh = row.unread && box !== "snoozed";
  const task = state.tasks.find((one) => one.id === row.taskId);
  const lead = leadOf(row, task !== undefined);
  const notice = noticeWords(row, names, state.me?.id, row.kind === "task_failed" ? state.tasks.find((task) => task.id === row.taskId)?.run?.error?.code : null);
  const line = lineOf({ ...row, title }, task !== undefined, notice);
  const own = titled(row, task !== undefined);
  const words = rowWords({ title: line, notice: own ? notice : "", more, ago: ago(row.at), unread: row.unread });
  const face =
    lead === "status" && task !== undefined ? <StatusMark status={task.status} size={12} />
    : lead === "agent" ? <AgentAvatar agent={state.agents.find((one) => one.id === row.actor?.id)} size={16} />
    : lead === "person" && row.actor != null ? <PersonAvatar id={row.actor.id} name={names.person(row.actor.id)} size={16} />
    : undefined;
  const icon = lead === "document" ? FileText : lead === "autopilot" ? Repeat : lead === "project" ? FolderClosed : lead === "agent-waiting" ? Bot : ListChecks;
  const who = own ? notice : row.actor != null && row.actor.type === "person" ? names.person(row.actor.id) : "";
  const second = compact ? undefined : <PanelDetail>{[who, ago(row.at)].filter((one) => one !== "").join(" · ")}</PanelDetail>;
  return (
    <PanelRow
      rowKey={row.taskId}
      onPress={open}
      labelAria={words}
      active={route.page === "task" && route.id === row.taskId}
      {...(face !== undefined ? { slim: true, face } : { icon })}
      mark={fresh || (tone === "request" && box !== "archive") ? <Dot /> : undefined}
      label={line}
      strong={fresh}
      detail={second}
      hover={peek.over(row.taskId)}
      onContext={(point) => (peek.close(), layer.menu(menuLabel, items(), point))}
      act={{ icon: archive.icon, label: archive.label, onPress: archive.onPress, touch: false }}
      {...(snooze !== null && { also: snooze })}
      actions={<RowActions label={menuLabel} items={items} />}
    />
  );
}

/** What stands at a panel row's side while the pointer rests on it. */
function RowCard({ row, box, layer, peek }: { row: InboxRow; box: Box; layer: RowLayer; peek: Peek<string> }): ReactNode {
  const { state } = useApp();
  const names = useNames();
  const { title, open, more, toggleRead, archive, snooze, unfollow, menuLabel } = useRowActs(row, box, layer);
  const task = state.tasks.find((one) => one.id === row.taskId);
  const notice = noticeWords(row, names, state.me?.id, row.kind === "task_failed" ? state.tasks.find((task) => task.id === row.taskId)?.run?.error?.code : null);
  const own = titled(row, task !== undefined);
  const of = row.docId ? "Document" : row.autopilotId ? "Autopilot" : row.kind === "project_owner_joined" ? "Project" : row.agentId ? "Agent" : null;
  const line = task !== undefined ? `${task.key} · ${statusName(state.statuses, task.status)}` : of;
  const face =
    row.actor?.type === "agent" ? <AgentAvatar agent={state.agents.find((one) => one.id === row.actor?.id)} size={20} />
    : row.actor != null && row.actor.type !== "system" ? <PersonAvatar id={row.actor.id} name={names.person(row.actor.id)} size={20} />
    : undefined;
  const element = peek.shown?.anchor;
  const acts: PeekAct[] = [
    ...(box === "snoozed" ? [] : [toggleRead]),
    ...(snooze === null ? [] : [{ ...snooze, onPress: () => snooze.onPress(element) }]),
    archive,
    ...(unfollow === null ? [] : [unfollow]),
  ];
  return (
    <PeekCard
      peek={peek}
      label={menuLabel}
      {...(face !== undefined && { face })}
      who={own ? notice : row.actor != null && row.actor.type === "person" ? names.person(row.actor.id) : row.title}
      when={ago(row.at)}
      title={lineOf({ ...row, title }, task !== undefined, notice)}
      {...(task !== undefined && { mark: <StatusMark status={task.status} size={12} /> })}
      {...(line !== null && { line })}
      excerpt={more}
      open={{ label: "Open", onPress: open }}
      acts={acts}
    />
  );
}

function InboxPageRow({ row, box, layer }: { row: InboxRow; box: Box; layer: RowLayer }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const { title, unfiled, retry, open, items, more, archive, snooze, menuLabel } = useRowActs(row, box, layer);
  const tone = toneOf(row.kind);
  const fresh = row.unread && box !== "snoozed";
  const retryable = unfiled !== null && rightsOf(state.workspace?.role).write;
  const dest = destOf(row);
  const marked = fresh || (tone === "request" && box !== "archive");
  const notice = noticeWords(row, names, state.me?.id, row.kind === "task_failed" ? state.tasks.find((task) => task.id === row.taskId)?.run?.error?.code : null);
  const own = titled(row, state.tasks.some((one) => one.id === row.taskId));
  const line = lineOf({ ...row, title }, own, notice);
  const bare = !own;
  const task = state.tasks.find((one) => one.id === row.taskId);
  const of = leadOf(row, task !== undefined);
  const plain = of === "document" ? FileText : of === "autopilot" ? Repeat : of === "project" ? FolderClosed : of === "agent-waiting" ? Bot : ListChecks;
  // A row nobody wrote keeps a face's place, so every title starts at one line.
  const lead =
    row.actor?.type === "agent" ? <AgentAvatar agent={state.agents.find((one) => one.id === row.actor?.id)} size={28} />
    : row.actor != null && row.actor.type !== "system" ? <PersonAvatar id={row.actor.id} name={names.person(row.actor.id)} size={28} />
    : <Face name={null} size={28} glyph={task !== undefined ? <StatusMark status={task.status} size={14} /> : <Icon as={plain} size={16} />} />;
  return (
    <ListRow
      rowKey={row.taskId}
      lead={lead}
      title={bare ? <Text as="span" tone={tone === "failed" ? "danger" : "fg"} weight={500}>{line}</Text> : title}
      href={dest}
      onOpen={open}
      note={
        <>
          {!bare && <Text as="span" role="small" tone={tone === "failed" ? "danger" : "muted"}>{notice}</Text>}
          {more !== "" && <span className="block" title={more}>{more}</span>}
          {retryable && <KitButton kind="secondary" size="sm" flush="start" onClick={() => (retry(), void store.box.open(row))}>Try again</KitButton>}
        </>
      }
      aside={ago(row.at)}
      {...(marked && { mark: <Dot /> })}
      quick={[...(snooze === null ? [] : [snooze]), archive]}
      onContext={(point) => layer.menu(menuLabel, items(), point)}
      menu={<RowActions label={menuLabel} items={items} />}
    />
  );
}

export function OwnTime({ onClose, onSnooze }: { onClose: () => void; onSnooze: (until: number) => void }): ReactNode {
  const [value, setValue] = useState("");
  const at = ownTime(value, Date.now());
  return (
    <Modal
      title="Snooze until"
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" tone="finish" disabled={at === null} onClick={() => (onClose(), onSnooze(at!))}>Snooze</Button>
        </>
      }
    >
      <DayTime label="Time" value={value} onChange={setValue} />
      <p className={`mt-1 text-xs ${value !== "" && at === null ? "text-danger" : "text-faint"}`}>A time within the next year.</p>
    </Modal>
  );
}
