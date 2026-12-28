import { DayTime } from "../DayTime";
import { Archive, ArchiveRestore, BellOff, Bot, Clock, FileText, FolderClosed, ListChecks, Mail, MailOpen, Repeat, Trash2, X } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { isTypingInto } from "../../keys";
import { currentLayers, keysFree } from "../../ui/overlay";
import { Button, Dropdown, Empty, Skeleton, tabPill } from "../../ui/bits";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { useStored } from "../hooks";
import { filterRows, KIND_NAME, noticeWords, ownTime, readFilter, sleepUntil, SLEEP_NAME, wakeWords, type InboxFilter, type Sleep } from "../inbox";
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
import { ago, AgentAvatar, Modal, PersonAvatar, StatusMark } from "../parts";
import { plainLine } from "../plainLine";
import { Button as KitButton, Text, Dot, IconButton, Inline, List, ListRow, PanelNote, PanelRow, PanelSection, Stack } from "@reemoat/ui";
import { at, go, href, useRoute } from "../route";
import type { InboxRow } from "../types";

const RequestDialog = lazy(() => import("../apps/RequestDialog").then((module) => ({ default: module.RequestDialog })));

/** Rows the side panel shows before "Show more". */
export const SHOWN_ROWS = 5;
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

/** What a row opens, and the windows its acts ask for. */
export function useRowDialogs(): { asked: InboxRow | null; wished: InboxRow | null; ask: (row: InboxRow) => void; wish: (row: InboxRow) => void; dialogs: ReactNode } {
  const [asked, setAsked] = useState<InboxRow | null>(null);
  const [wished, setWished] = useState<InboxRow | null>(null);
  return {
    asked,
    wished,
    ask: setAsked,
    wish: setWished,
    dialogs: (
      <>
        {asked !== null && <OwnTime row={asked} onClose={() => setAsked(null)} />}
        {wished !== null && (
          <Suspense fallback={null}>
            <RequestDialog asked={requestOfRow(wished.details)} agentId={wished.agentId ?? ""} onClose={() => setWished(null)} />
          </Suspense>
        )}
      </>
    ),
  };
}

export function UndoStrip(): ReactNode {
  const { store, state } = useApp();
  if (state.undo === null) return null;
  return (
    <div role="status" className="flex items-center gap-2 rounded-md py-0.5 pr-1 pl-2 text-xs bg-fill">
      <span className="min-w-0 flex-1 truncate">{state.undo.words}</span>
      <Button size="sm" tone="ghost" onClick={state.undo.back}>Undo</Button>
      <IconButton icon={X} label="Dismiss" size="compact" onClick={() => store.box.dismissUndo()} />
    </div>
  );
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
  const { all } = useBox(box);
  const dialogs = useRowDialogs();
  const shown = all === null ? null : more ? all : all.slice(0, SHOWN_ROWS);
  const spreadTo = (next: boolean): void => {
    spread = next;
    setMore(next);
  };
  const choose = (next: Box): void => {
    if (onPage) go(boxHref(next));
    else setOwn((kept = next));
  };
  return (
    <>
      <PanelSection label="Inbox" lead={<InboxSwitch box={box} onBox={choose} onPage={onPage} />}>
        {shown === null ? (
          state.inboxFailed ? <PanelNote row role="alert">The inbox did not load.</PanelNote> : <PanelNote row>Loading…</PanelNote>
        ) : shown.length === 0 ? (
          <PanelNote row>Nothing here.</PanelNote>
        ) : (
          <>
            {shown.map((row) => (
              <InboxPanelRow key={row.taskId} row={row} box={box} onOwnTime={() => dialogs.ask(row)} onWish={() => dialogs.wish(row)} />
            ))}
            {all !== null && all.length > SHOWN_ROWS && <PanelRow faint label={more ? "Show less" : `Show ${all.length - SHOWN_ROWS} more`} onPress={() => spreadTo(!more)} />}
          </>
        )}
      </PanelSection>
      <UndoStrip />
      {dialogs.dialogs}
    </>
  );
}

/** The page: every row with its words, time and Try again, narrowed by its filters. */
export function InboxList({ box }: { box: Box }): ReactNode {
  const { store, state } = useApp();
  const { all } = useBox(box);
  const dialogs = useRowDialogs();
  const [stored, setStored] = useStored(`reemoat.team.inboxFilter.${state.workspace?.id ?? ""}`, "");
  const filter = readFilter(stored);
  const setFilter = (patch: Partial<InboxFilter>): void => setStored(JSON.stringify({ ...filter, ...patch }));
  useEffect(() => {
    store.box.narrow(filter);
  }, [store, stored]);
  const projectOf = (taskId: string): string | null => state.tasks.find((one) => one.id === taskId)?.projectId ?? null;
  // The archive comes narrowed by the server already.
  const rows = all === null || box === "archive" ? all : filterRows(all, filter, projectOf, state.focus?.taskId ?? null);
  const kinds = [...new Set([...(all ?? []).flatMap((row) => [...(row.kind === null ? [] : [row.kind]), ...(row.unreadKinds ?? [])]), ...(filter.kind === "" ? [] : [filter.kind])])];
  const section = useInboxKeys(rows ?? [], box);
  return (
    <section aria-label="Inbox" ref={section}>
      <Stack gap="s">
      <Inline gap="2xs" wrap>
        <Dropdown
          variant="chip"
          label="Kind"
          items={[{ value: "", label: "Any kind" }, ...kinds.map((one) => ({ value: one, label: KIND_NAME[one] ?? one }))]}
          value={filter.kind}
          onChange={(kind) => setFilter({ kind })}
          trigger={<span className="truncate">{filter.kind === "" ? "Any kind" : (KIND_NAME[filter.kind] ?? filter.kind)}</span>}
        />
        <Dropdown
          variant="chip"
          label="Project"
          items={[{ value: "", label: "Any project" }, ...state.projects.map((one) => ({ value: one.id, label: one.name }))]}
          value={filter.projectId}
          onChange={(projectId) => setFilter({ projectId })}
          trigger={<span className="truncate">{state.projects.find((one) => one.id === filter.projectId)?.name ?? "Any project"}</span>}
        />
        <button type="button" aria-pressed={filter.unread} onClick={() => setFilter({ unread: !filter.unread })} className={`${tabPill(filter.unread)} px-2!`}>
          Unread only
        </button>
      </Inline>
      <UndoStrip />
      {rows === null ? (
        state.inboxFailed ? (
          <Empty failed action={<Button size="sm" onClick={() => void store.box.load()}>Retry</Button>}>The inbox did not load.</Empty>
        ) : (
          <Skeleton rows={3} />
        )
      ) : rows.length === 0 ? (
        <PanelNote>{filter.kind === "" && filter.projectId === "" && !filter.unread ? "Nothing here." : "Nothing matches the filters."}</PanelNote>
      ) : (
        <List label="Inbox rows">
          {rows.map((row) => (
            <InboxPageRow key={row.taskId} row={row} box={box} onOwnTime={() => dialogs.ask(row)} onWish={() => dialogs.wish(row)} />
          ))}
        </List>
      )}
      {box === "archive" && rows !== null && state.archived !== null && state.archived.next !== null && (
        <Button size="sm" tone="ghost" onClick={() => void store.box.loadArchive(true)}>Show more</Button>
      )}
      </Stack>
      {dialogs.dialogs}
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

/** The keys that take a row away or change it; `leave` runs the work and moves to the neighbour. */
export function useRowKeys(): (what: "archive" | "done" | "unfollow" | "unread", row: InboxRow, leave: (work: () => Promise<unknown>) => Promise<void>) => void {
  const { store, state } = useApp();
  return (what, row, leave) => {
    if (what === "archive") return void leave(() => store.box.row(row.taskId, "archive"));
    if (what === "unread") return void store.box.row(row.taskId, row.unread ? "read" : "unread");
    const task = state.tasks.find((one) => one.id === row.taskId);
    if (task === undefined) return;
    void leave(async () => {
      if (what === "done") {
        if (!rightsOf(state.workspace?.role).write) return;
        await store.patchTask(task.id, { status: "done" });
      } else if (!(await store.box.subscription(task.id, "unsubscribe"))) return;
      await store.box.row(row.taskId, "archive");
    });
  };
}

/** The page's keys over the focused row; `rows` is null where they are not heard. */
function useInboxKeys(rows: readonly InboxRow[] | null, box: Box): RefObject<HTMLElement | null> {
  const { state } = useApp();
  const section = useRef<HTMLElement | null>(null);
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
      else if (what === "snooze") element(row.taskId)?.querySelector<HTMLElement>('[aria-label^="Actions for"]')?.click();
      else work(what, row, leave);
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return section;
}

/** What a row does when it is pressed, and the acts of its menu; the panel and the page share them. */
function useRowActs(row: InboxRow, box: Box, onOwnTime: () => void, onWish: () => void): { title: string; unfiled: { words?: string; asked?: string } | null; retry: () => void; open: () => void; items: () => MenuItem[]; more: string; failed: boolean } {
  const { store, state, ui } = useApp();
  const title = state.tasks.find((task) => task.id === row.taskId)?.title ?? row.title;
  const failed = row.kind === "task_failed" ? state.tasks.find((task) => task.id === row.taskId)?.run?.error : undefined;
  const unfiled = row.kind === "quick_task_failed" ? ((row.details ?? {}) as { words?: string; asked?: string }) : null;
  const retry = (): void => ui.newTask({ ask: unfiled?.asked ?? "", ...(row.agentId != null && { agentId: row.agentId }) });
  const open = (): void => {
    fromInbox(onTask(row) ? row.taskId : null);
    if (unfiled !== null) retry();
    else if (row.kind === "app_request") onWish();
    else go(destOf(row));
    void store.box.open(row);
  };
  const more = row.snoozedUntil !== null ? `Until ${wakeWords(row.snoozedUntil)}` : failed != null ? runErrorWords(failed) : unfiled?.words !== undefined && unfiled.words !== "" ? unfiled.words : plainLine(row.excerpt ?? "");
  const items = (): MenuItem[] => {
    const act = (label: string, icon: MenuIcon, work: () => void): MenuItem => ({ kind: "act", label, icon, onPick: work });
    const call = (work: () => Promise<void>) => (): void => void work();
    const out: MenuItem[] = [];
    if (box !== "snoozed") out.push(act(row.unread ? "Mark read" : "Mark unread", row.unread ? MailOpen : Mail, call(() => store.box.row(row.taskId, row.unread ? "read" : "unread"))));
    if (box === "archive") out.push(act("Move to inbox", ArchiveRestore, call(() => store.box.row(row.taskId, "unarchive"))));
    else {
      out.push(act("Archive", Archive, call(() => store.box.row(row.taskId, "archive"))));
      if (box === "snoozed") out.push(act("Stop snoozing", BellOff, call(() => store.box.unsnooze(row))));
      out.push({ kind: "line" }, { kind: "heading", label: "Snooze" });
      for (const one of Object.keys(SLEEP_NAME) as Sleep[]) out.push(act(SLEEP_NAME[one], Clock, call(() => store.box.snooze(row, sleepUntil(one, Date.now())))));
      out.push(act("Pick a time…", Clock, onOwnTime));
    }
    out.push({ kind: "line" }, { kind: "act", label: "Delete", icon: Trash2, danger: true, onPick: call(() => store.box.remove(row, box === "archive")) });
    return out;
  };
  return { title, unfiled, retry, open, items, more, failed: failed != null };
}

function InboxPanelRow({ row, box, onOwnTime, onWish }: { row: InboxRow; box: Box; onOwnTime: () => void; onWish: () => void }): ReactNode {
  const { store, state } = useApp();
  const route = useRoute();
  const names = useNames();
  const { title, open, items, more } = useRowActs(row, box, onOwnTime, onWish);
  const tone = toneOf(row.kind);
  const fresh = row.unread && box !== "snoozed";
  const task = state.tasks.find((one) => one.id === row.taskId);
  const lead = leadOf(row, task !== undefined);
  const notice = noticeWords(row, names, state.me?.id);
  const line = lineOf({ ...row, title }, task !== undefined, notice);
  const words = rowWords({ title: line, notice: titled(row, task !== undefined) ? notice : "", more, ago: ago(row.at), unread: row.unread });
  const face =
    lead === "status" && task !== undefined ? <StatusMark status={task.status} size={12} />
    : lead === "agent" ? <AgentAvatar agent={state.agents.find((one) => one.id === row.actor?.id)} size={16} />
    : lead === "person" && row.actor != null ? <PersonAvatar id={row.actor.id} name={names.person(row.actor.id)} size={16} />
    : undefined;
  const icon = lead === "document" ? FileText : lead === "autopilot" ? Repeat : lead === "project" ? FolderClosed : lead === "agent-waiting" ? Bot : ListChecks;
  return (
    <PanelRow
      rowKey={row.taskId}
      onPress={open}
      labelAria={words}
      title={words}
      active={route.page === "task" && route.id === row.taskId}
      {...(face !== undefined ? { slim: true, face } : { icon })}
      mark={fresh || (tone === "request" && box !== "archive") ? <Dot /> : undefined}
      label={line}
      strong={fresh}
      act={
        box === "archive"
          ? { icon: ArchiveRestore, label: "Move to inbox", onPress: () => void store.box.row(row.taskId, "unarchive"), touch: false }
          : { icon: Archive, label: "Archive", onPress: () => void store.box.row(row.taskId, "archive"), touch: false }
      }
      actions={<RowActions label={`Actions for ${row.key === "" ? title : row.key}`} items={items} />}
    />
  );
}

function InboxPageRow({ row, box, onOwnTime, onWish }: { row: InboxRow; box: Box; onOwnTime: () => void; onWish: () => void }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const { title, unfiled, retry, open, items, more } = useRowActs(row, box, onOwnTime, onWish);
  const tone = toneOf(row.kind);
  const fresh = row.unread && box !== "snoozed";
  const retryable = unfiled !== null && rightsOf(state.workspace?.role).write;
  const dest = destOf(row);
  const marked = fresh || (tone === "request" && box !== "archive");
  const notice = noticeWords(row, names, state.me?.id);
  const own = titled(row, state.tasks.some((one) => one.id === row.taskId));
  const line = lineOf({ ...row, title }, own, notice);
  const bare = !own;
  return (
    <ListRow
      rowKey={row.taskId}
      lead={row.actor?.type === "agent" ? <AgentAvatar agent={state.agents.find((one) => one.id === row.actor?.id)} size={28} /> : row.actor != null && row.actor.type !== "system" ? <PersonAvatar id={row.actor.id} name={names.person(row.actor.id)} size={28} /> : undefined}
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
      menu={<RowActions label={`Actions for ${row.key === "" ? title : row.key}`} items={items} />}
    />
  );
}

export function OwnTime({ row, onClose, onSnooze }: { row: InboxRow; onClose: () => void; onSnooze?: (until: number) => void }): ReactNode {
  const { store } = useApp();
  const [value, setValue] = useState("");
  const at = ownTime(value, Date.now());
  return (
    <Modal
      title="Snooze until"
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" tone="finish" disabled={at === null} onClick={() => (onClose(), onSnooze === undefined ? void store.box.snooze(row, at!) : onSnooze(at!))}>Snooze</Button>
        </>
      }
    >
      <DayTime label="Time" value={value} onChange={setValue} />
      <p className={`mt-1 text-xs ${value !== "" && at === null ? "text-danger" : "text-faint"}`}>A time within the next year.</p>
    </Modal>
  );
}
