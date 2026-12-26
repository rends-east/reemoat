import { Archive, ArchiveRestore, BellOff, CheckCheck, Clock, Mail, MailOpen, MoreHorizontal, X } from "lucide-react";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Button, Empty, FIELD, Icon, IconButton, Menu, menuRow, MENU_HEADING, Skeleton, tabPill } from "../../ui/bits";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { noticeWords, ownTime, sleepUntil, SLEEP_NAME, wakeWords, type Sleep } from "../inbox";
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
  const rows = all === null || limit === undefined ? all : all.slice(0, limit);
  const anyUnread = state.inbox?.some((row) => row.unread) === true;
  const anyRead = state.inbox?.some((row) => !row.unread) === true;

  return (
    <section aria-label="Inbox">
      <div className="mb-1 flex items-center gap-1 px-1">
        <div role="tablist" aria-label="Inbox" className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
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
              </>
            )}
          </Menu>
        )}
      </div>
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
          {rows.length === 0 && <p className="px-2 py-2 text-xs text-faint">Nothing here.</p>}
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
          <RequestDialog row={wished} onClose={() => setWished(null)} />
        </Suspense>
      )}
    </section>
  );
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
  const { store, state } = useApp();
  const names = useNames();
  const title = state.tasks.find((task) => task.id === row.taskId)?.title ?? row.title;
  const fresh = row.unread && tab !== "Snoozed";
  const open = (): void => {
    if (row.kind === "app_request") onWish();
    else go(row.docId ? href.doc(row.docId) : row.autopilotId ? href.autopilot(row.autopilotId) : row.agentId ? href.agentWaiting(row.agentId) : href.task(row.taskId));
    void store.box.open(row);
  };
  return (
    <div className="relative flex items-start gap-2 rounded-md py-1.5 pr-1 pl-2 hover:bg-raised">
      <button type="button" onClick={open} aria-label={`Open ${row.docId ? "document" : row.autopilotId ? "autopilot" : row.agentId ? "agent" : row.key} ${title}${row.unread ? ", unread" : ""}`} className="tap absolute inset-0 rounded-md" />
      <span aria-hidden="true" className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${fresh ? "bg-brand" : ""}`} />
      <span className="pointer-events-none min-w-0 flex-1">
        <span className={`block truncate text-xs ${fresh ? "font-semibold" : ""}`}>{title}</span>
        <span className={`block truncate text-2xs ${row.level === "action_required" ? "text-danger" : "text-muted"}`}>{noticeWords(row, names, state.me?.id)}</span>
        {row.excerpt !== null && row.excerpt !== "" && <span className="block truncate text-2xs text-faint">{row.excerpt}</span>}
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
