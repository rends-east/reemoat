import { Archive, ArchiveRestore, BellOff, CheckCheck, Clock, Mail, MailOpen, MoreHorizontal, Trash2, X } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { isTypingInto } from "../../keys";
import { currentLayers, shortcutsEnabled } from "../../ui/overlay";
import { Button, Dropdown, Empty, FIELD, Icon, IconButton, Menu, menuRow, MENU_HEADING, Skeleton, tabPill } from "../../ui/bits";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { useStored } from "../hooks";
import { filterRows, KIND_NAME, NO_FILTER, noticeWords, ownTime, readFilter, sleepUntil, SLEEP_NAME, wakeWords, type InboxFilter, type Sleep } from "../inbox";
import { rightsOf } from "../roles";
import { requestOfRow } from "../apps/words";
import { runErrorWords } from "../usage/model";
import { inboxKeyOf } from "../shortcuts";
import { ago, Modal } from "../parts";
import { go, href } from "../route";
import type { InboxRow } from "../types";

const RequestDialog = lazy(() => import("../apps/RequestDialog").then((module) => ({ default: module.RequestDialog })));

const TABS = ["Inbox", "Snoozed", "Archive"] as const;
type Tab = (typeof TABS)[number];

/** `limit` keeps the side panel short; the page of its own shows every row. */
export function InboxList({ limit }: { limit?: number }): ReactNode {
  const { store, state } = useApp();
  const [tab, setTab] = useState<Tab>("Inbox");
  const [asked, setAsked] = useState<InboxRow | null>(null);
  const [wished, setWished] = useState<InboxRow | null>(null);
  const missing = tab === "Archive" && state.archived === null;
  useEffect(() => {
    if (missing) void store.box.loadArchive();
  }, [store, missing]);
  const all = tab === "Inbox" ? state.inbox : tab === "Snoozed" ? (state.inbox === null ? null : state.snoozed) : (state.archived?.rows ?? null);
  const [stored, setStored] = useStored(`reemoat.team.inboxFilter.${state.workspace?.id ?? ""}`, "");
  const filter = limit === undefined ? readFilter(stored) : NO_FILTER;
  const setFilter = (patch: Partial<InboxFilter>): void => setStored(JSON.stringify({ ...filter, ...patch }));
  useEffect(() => {
    if (limit === undefined) store.box.narrow(filter);
  }, [store, stored, limit]);
  const projectOf = (taskId: string): string | null => state.tasks.find((one) => one.id === taskId)?.projectId ?? null;
  // The archive comes narrowed by the server already.
  const narrowed = all === null || tab === "Archive" ? all : filterRows(all, filter, projectOf, state.focus?.taskId ?? null);
  const rows = narrowed === null || limit === undefined ? narrowed : narrowed.slice(0, limit);
  const kinds = [...new Set([...(all ?? []).flatMap((row) => [...(row.kind === null ? [] : [row.kind]), ...(row.unreadKinds ?? [])]), ...(filter.kind === "" ? [] : [filter.kind])])];
  const section = useInboxKeys(limit === undefined ? (rows ?? []) : null, tab);
  const anyUnread = state.inbox?.some((row) => row.unread) === true;
  const anyRead = state.inbox?.some((row) => !row.unread) === true;

  return (
    <section aria-label="Inbox" ref={section}>
      <div className="mb-1 flex items-center gap-1 px-1">
        <div role="tablist" aria-label="Inbox" className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overscroll-x-contain">
          {TABS.map((one) => (
            <button key={one} type="button" role="tab" aria-selected={tab === one} onClick={() => setTab(one)} className={`${tabPill(tab === one)} px-2!`}>
              {one}
            </button>
          ))}
        </div>
        {tab === "Inbox" && (
          <Menu align="right" panelClassName="w-52" trigger={(open, toggle) => <IconButton icon={MoreHorizontal} label="Inbox actions" size="sm" expanded={open} onClick={toggle} />}>
            {(close) => (
              <>
                <Act icon={CheckCheck} disabled={!anyUnread} onClick={() => (close(), void store.box.all("read-all"))}>Mark all read</Act>
                <Act icon={Archive} disabled={!anyRead} onClick={() => (close(), void store.box.all("archive-read"))}>Archive read</Act>
                <Act icon={Archive} disabled={(state.inbox?.length ?? 0) === 0} onClick={() => (close(), void store.box.all("archive-all"))}>Archive all</Act>
                <Act icon={Archive} disabled={(state.inbox?.length ?? 0) === 0} onClick={() => (close(), void store.box.all("archive-completed"))}>Archive finished</Act>
              </>
            )}
          </Menu>
        )}
      </div>
      {limit === undefined && (
        <div className="mb-1 flex flex-wrap items-center gap-1 px-1">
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
        </div>
      )}
      {state.undo !== null && (
        <div role="status" className="mb-1 flex items-center gap-2 rounded-md border border-edge-strong py-0.5 pr-1 pl-2 text-xs">
          <span className="min-w-0 flex-1 truncate">{state.undo.words}</span>
          <Button size="sm" tone="ghost" onClick={state.undo.back}>Undo</Button>
          <IconButton icon={X} label="Dismiss" size="sm" onClick={() => store.box.dismissUndo()} />
        </div>
      )}
      {rows === null ? (
        state.inboxFailed ? (
          <Empty failed action={<Button onClick={() => void store.box.load()}>Retry</Button>}>The inbox did not load.</Empty>
        ) : (
          <Skeleton rows={3} />
        )
      ) : (
        <>
          {rows.map((row) => (
            <Row key={row.taskId} row={row} tab={tab} onOwnTime={() => setAsked(row)} onWish={() => setWished(row)} />
          ))}
          {rows.length === 0 && <p className="px-2 py-2 text-xs text-faint">{filter.kind === "" && filter.projectId === "" && !filter.unread ? "Nothing here." : "Nothing matches the filters."}</p>}
          {limit !== undefined && all !== null && all.length > limit && (
            <a href={href.page("work", "inbox")} className="tap flex min-h-8 items-center px-2 text-xs text-muted hover:text-fg">
              {all.length - limit} more in the inbox
            </a>
          )}
          {tab === "Archive" && limit === undefined && state.archived !== null && state.archived.next !== null && (
            <Button size="sm" tone="ghost" onClick={() => void store.box.loadArchive(true)}>Show more</Button>
          )}
        </>
      )}
      {asked !== null && <OwnTime row={asked} onClose={() => setAsked(null)} />}
      {wished !== null && (
        <Suspense fallback={null}>
          <RequestDialog asked={requestOfRow(wished.details)} agentId={wished.agentId ?? ""} onClose={() => setWished(null)} />
        </Suspense>
      )}
    </section>
  );
}

/** The page's keys over the focused row; `rows` is null where they are not heard. */
function useInboxKeys(rows: readonly InboxRow[] | null, tab: Tab): RefObject<HTMLElement | null> {
  const { store, state } = useApp();
  const section = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (rows === null) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || isTypingInto(event.target) || !shortcutsEnabled(currentLayers())) return;
      const what = inboxKeyOf(event);
      if (what === null) return;
      const element = (id: string | undefined): HTMLElement | null => section.current?.querySelector<HTMLElement>(`[data-row="${id}"]`) ?? null;
      const at = rows.findIndex((one) => element(one.taskId)?.contains(document.activeElement) === true);
      const row = rows[at];
      const focus = (id: string | undefined): void => element(id)?.querySelector<HTMLElement>("[data-open]")?.focus();
      // What takes a row away hands the focus to its neighbour.
      const leave = async (work: () => Promise<unknown>): Promise<void> => {
        const next = (rows[at + 1] ?? rows[at - 1])?.taskId;
        await work();
        window.requestAnimationFrame(() => focus(next));
      };
      if (what === "down" || what === "up") focus(rows[at < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, at + (what === "down" ? 1 : -1)))]?.taskId);
      else if (what === "undo") state.undo?.back();
      else if (row === undefined || tab === "Archive") return;
      else if (what === "archive") void leave(() => store.box.row(row.taskId, "archive"));
      else if (what === "unread") void store.box.row(row.taskId, row.unread ? "read" : "unread");
      else if (what === "snooze") element(row.taskId)?.querySelector<HTMLElement>('[aria-label^="Actions for"]')?.click();
      else {
        const task = state.tasks.find((one) => one.id === row.taskId);
        if (task === undefined) return;
        void leave(async () => {
          if (what === "done") {
            if (!rightsOf(state.workspace?.role).write) return;
            await store.patchTask(task.id, { status: "done" });
          } else if (!(await store.box.subscription(task.id, "unsubscribe"))) return;
          await store.box.row(row.taskId, "archive");
        });
      }
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return section;
}

function Act({ icon, onClick, disabled = false, children }: { icon: typeof Archive; onClick: () => void; disabled?: boolean; children: ReactNode }): ReactNode {
  return (
    <button type="button" role="menuitem" disabled={disabled} onClick={onClick} className={`${menuRow("center")} hover:bg-raised disabled:opacity-40`}>
      <Icon as={icon} size={14} />
      {children}
    </button>
  );
}

function Row({ row, tab, onOwnTime, onWish }: { row: InboxRow; tab: Tab; onOwnTime: () => void; onWish: () => void }): ReactNode {
  const { store, state, ui } = useApp();
  const names = useNames();
  const title = state.tasks.find((task) => task.id === row.taskId)?.title ?? row.title;
  const fresh = row.unread && tab !== "Snoozed";
  const failed = row.kind === "task_failed" ? state.tasks.find((task) => task.id === row.taskId)?.run?.error : undefined;
  const unfiled = row.kind === "quick_task_failed" ? ((row.details ?? {}) as { words?: string; asked?: string }) : null;
  const retry = (): void => ui.newTask({ ask: unfiled?.asked ?? "", ...(row.agentId != null && { agentId: row.agentId }) });
  const open = (): void => {
    if (unfiled !== null) retry();
    else if (row.kind === "app_request") onWish();
    else if (row.kind === "project_owner_joined" && row.projectId) go(href.project(row.projectId));
    else go(row.docId ? href.doc(row.docId) : row.autopilotId ? href.autopilot(row.autopilotId) : row.agentId ? href.agentWaiting(row.agentId) : href.task(row.taskId));
    void store.box.open(row);
  };
  return (
    <div data-row={row.taskId} className="relative flex items-start gap-2 rounded-md py-1.5 pr-1 pl-2 hover:bg-raised">
      <button type="button" data-open onClick={open} aria-label={`Open ${row.docId ? "document" : row.autopilotId ? "autopilot" : row.agentId ? "agent" : row.kind === "project_owner_joined" ? "project" : row.key} ${title}${row.unread ? ", unread" : ""}`} className="tap absolute inset-0 rounded-md" />
      <span aria-hidden="true" className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${fresh ? "bg-brand" : ""}`} />
      <span className="pointer-events-none min-w-0 flex-1">
        <span className={`block truncate text-xs ${fresh ? "font-semibold" : ""}`}>{title}</span>
        <span className={`block truncate text-2xs ${row.level === "action_required" ? "text-danger" : "text-muted"}`}>{noticeWords(row, names, state.me?.id)}</span>
        {row.excerpt !== null && row.excerpt !== "" && <span className="block truncate text-2xs text-faint">{row.excerpt}</span>}
        {unfiled?.words !== undefined && unfiled.words !== "" && <span className="line-clamp-3 text-2xs text-muted wrap-anywhere">{unfiled.words}</span>}
        {unfiled !== null && rightsOf(state.workspace?.role).write && (
          <span className="pointer-events-auto relative mt-1 block">
            <Button size="sm" onClick={() => (retry(), void store.box.open(row))}>Try again</Button>
          </span>
        )}
        {failed != null && <span className="block truncate text-2xs text-faint">{runErrorWords(failed)}</span>}
        {row.snoozedUntil !== null && <span className="block truncate text-2xs text-faint">Until {wakeWords(row.snoozedUntil)}</span>}
      </span>
      <span className="flex shrink-0 flex-col items-end">
        <span className="pointer-events-none text-2xs text-faint">{ago(row.at)}</span>
        <span className="relative flex">
          <Menu align="right" panelClassName="w-52" trigger={(shown, toggle) => <IconButton icon={MoreHorizontal} label={`Actions for ${row.key === "" ? title : row.key}`} size="sm" expanded={shown} onClick={toggle} />}>
            {(close) => {
              const act = (work: () => Promise<void>) => (): void => {
                close();
                void work();
              };
              return (
                <>
                  {tab !== "Snoozed" && (
                    <Act icon={row.unread ? MailOpen : Mail} onClick={act(() => store.box.row(row.taskId, row.unread ? "read" : "unread"))}>{row.unread ? "Mark read" : "Mark unread"}</Act>
                  )}
                  {tab === "Archive" ? (
                    <Act icon={ArchiveRestore} onClick={act(() => store.box.row(row.taskId, "unarchive"))}>Move to inbox</Act>
                  ) : (
                    <>
                      <Act icon={Archive} onClick={act(() => store.box.row(row.taskId, "archive"))}>Archive</Act>
                      {tab === "Snoozed" && <Act icon={BellOff} onClick={act(() => store.box.unsnooze(row))}>Stop snoozing</Act>}
                      <p className={MENU_HEADING}>Snooze</p>
                      {(Object.keys(SLEEP_NAME) as Sleep[]).map((one) => (
                        <Act key={one} icon={Clock} onClick={act(() => store.box.snooze(row, sleepUntil(one, Date.now())))}>{SLEEP_NAME[one]}</Act>
                      ))}
                      <Act icon={Clock} onClick={() => (close(), onOwnTime())}>Pick a time…</Act>
                    </>
                  )}
                  <Act icon={Trash2} onClick={act(() => store.box.remove(row, tab === "Archive"))}>Delete</Act>
                </>
              );
            }}
          </Menu>
        </span>
      </span>
    </div>
  );
}

function OwnTime({ row, onClose }: { row: InboxRow; onClose: () => void }): ReactNode {
  const { store } = useApp();
  const [value, setValue] = useState("");
  const at = ownTime(value, Date.now());
  return (
    <Modal
      title="Snooze until"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone="primary" disabled={at === null} onClick={() => (onClose(), void store.box.snooze(row, at!))}>Snooze</Button>
        </>
      }
    >
      <input type="datetime-local" aria-label="Time" value={value} onChange={(event) => setValue(event.target.value)} className={`w-full ${FIELD}`} />
      <p className={`mt-1 text-xs ${value !== "" && at === null ? "text-danger" : "text-faint"}`}>A time within the next year.</p>
    </Modal>
  );
}
