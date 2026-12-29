import { Button, Checkbox, Confirm, Float, FormGroup, FormRow, Icon, Inline, Text, toast } from "@reemoat/ui";
import { Copy, ExternalLink, Pause, Play, Trash2, Zap } from "lucide-react";
import { useState, type MouseEvent, type ReactNode } from "react";
import { menuClick } from "../board/TaskMenu";
import { ActionMenu, type MenuItem } from "../../ui/kit/ActionMenu";
import { Table, type Column } from "../../ui/kit/Table";
import { useApp } from "../context";
import { wakeWords } from "../inbox";
import { ago, copy, day } from "../parts";
import { href, shareable } from "../route";
import { squadValue } from "../squads/words";
import { useNewTab } from "../views/newTab";
import { useSelection } from "../views/selection";
import { useRunner } from "./AutopilotFields";
import { onceKey } from "./hooks";
import { COLUMN_NAME, MODE_NAME, type AutoColumn } from "./list";
import { FIRING_MARK, triggerMark } from "./marks";
import type { Firing, ListedAutopilot } from "./types";
import { firingReason, FIRING_WORD, inWords, shortWhen } from "./words";

type Subject = Pick<ListedAutopilot, "id" | "title" | "status" | "may">;

/** What may be done with one autopilot, and the one question before it is deleted; `onGone` leaves a page whose subject was. */
export function useAutopilotActions(onGone?: () => void): { items: (one: Subject, at?: "row" | "page") => MenuItem[]; setStatus: (one: Subject, next: "active" | "paused") => void; run: (one: Subject) => Promise<void>; dialog: ReactNode } {
  const { store } = useApp();
  const [deleting, setDeleting] = useState<Subject | null>(null);
  const tab = useNewTab();
  const reload = async (id: string): Promise<void> => {
    await Promise.all([store.automation.load(), store.automation.get().details.has(id) ? store.automation.open(id) : undefined]);
  };
  const setStatus = (one: Subject, next: "active" | "paused"): void =>
    void store.act((w) => store.client.automation.patch(w, one.id, { status: next })).then((done) => void (done && reload(one.id)));
  const run = async (one: Subject): Promise<void> => {
    let made: Firing | null = null;
    await store.act(async (w) => {
      made = await store.client.automation.run(w, one.id, onceKey());
    });
    const firing = made as Firing | null;
    if (firing === null) return;
    if (firing.status === "skipped") toast("error", `Skipped: ${firingReason(firing)}`);
    else toast("ok", "Started");
    store.automation.heard({ seq: 0, kind: "autopilot.firing", data: { autopilotId: one.id, fireId: firing.id, status: firing.status } });
  };
  const items = (one: Subject, at: "row" | "page" = "row"): MenuItem[] => {
    const writes = one.may.change && one.status !== "archived";
    const active = one.status === "active";
    return [
      ...(at === "row" ? [{ kind: "act", label: "Open in new tab", icon: ExternalLink, onPick: () => tab.open(shareable(href.autopilot(one.id))) } as const] : []),
      ...(at === "row" && writes && active ? [{ kind: "act", label: "Run now", icon: Zap, onPick: () => void run(one) } as const] : []),
      ...(writes ? [{ kind: "act", label: active ? "Pause" : "Resume", icon: active ? Pause : Play, onPick: () => setStatus(one, active ? "paused" : "active") } as const] : []),
      { kind: "act", label: "Copy link", icon: Copy, onPick: () => copy(shareable(href.autopilot(one.id)), "Link") },
      ...(writes ? [{ kind: "line" } as const, { kind: "act", label: "Delete…", icon: Trash2, danger: true, onPick: () => setDeleting(one) } as const] : []),
    ];
  };
  const dialog = (
    <>
      {tab.link}
      {deleting !== null && (
    <Confirm
      title={`Delete ${deleting.title}?`}
      confirm="Delete"
      danger
      onClose={() => setDeleting(null)}
      onConfirm={() => {
        const one = deleting;
        setDeleting(null);
        void store.act((w) => store.client.automation.archive(w, one.id)).then((done) => {
          if (!done) return;
          void store.automation.load();
          onGone?.();
        });
      }}
    >
      It fires no more. Work already started goes on.
    </Confirm>
      )}
    </>
  );
  return { items, setStatus, run, dialog };
}

function Who({ one }: { one: ListedAutopilot }): ReactNode {
  return useRunner(one.assignee.type === "squad" ? squadValue(one.assignee.id) : one.assignee.id).name;
}

export function AutopilotTable({ rows, shown }: { rows: readonly ListedAutopilot[]; shown: readonly AutoColumn[] }): ReactNode {
  const { store, state } = useApp();
  const actions = useAutopilotActions();
  const writes = rows.some((one) => one.may.change);
  const selection = useSelection(new Set(rows.map((one) => one.id)), writes);
  selection.order.current = () => rows.map((one) => one.id);
  const [at, setAt] = useState<{ one: ListedAutopilot; x: number; y: number } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const chosen = selection.chosen;

  const cells: Record<AutoColumn, Omit<Column<ListedAutopilot>, "id" | "name">> = {
    assignee: { width: "7rem", hideBelow: "md", cell: (one) => <Who one={one} /> },
    trigger: {
      width: "13rem",
      cell: (one) => (
        <Inline gap="xs" wrap={false}>
          <Icon as={triggerMark(one)} size={14} />
          <span className="min-w-0 truncate">{shortWhen(one)}</span>
        </Inline>
      ),
    },
    lastRun: {
      width: "7.5rem",
      hideBelow: "md",
      cell: (one) =>
        one.lastStatus === null ? null : (
          <span title={`${FIRING_WORD[one.lastStatus]}${one.lastRunAt === null ? "" : `, ${wakeWords(one.lastRunAt)}`}`}>
            <Inline gap="xs" wrap={false}>
              <Icon as={FIRING_MARK[one.lastStatus]} size={14} />
              <span className="sr-only">{FIRING_WORD[one.lastStatus]}</span>
              <Text {...(one.lastStatus === "failed" && { tone: "danger" })}>{one.lastRunAt === null ? "" : ago(one.lastRunAt)}</Text>
            </Inline>
          </span>
        ),
    },
    nextRun: {
      width: "6.5rem",
      hideBelow: "md",
      cell: (one) => (one.status === "active" && one.nextRunAt !== null ? <span title={wakeWords(one.nextRunAt)}>{inWords(one.nextRunAt)}</span> : one.status === "paused" ? "Paused" : null),
    },
    mode: { width: "7.5rem", hideBelow: "lg", cell: (one) => MODE_NAME[one.mode] },
    createdBy: { width: "7rem", hideBelow: "lg", cell: (one) => state.members.find((member) => member.userId === one.createdBy)?.name || "Somebody" },
    created: { width: "6rem", hideBelow: "lg", cell: (one) => (one.createdAt === undefined ? null : day(one.createdAt)) },
  };
  const columns: Column<ListedAutopilot>[] = [
    { id: "name", name: "Name", cell: (one) => <span className="font-medium">{one.title}</span> },
    ...shown.map((id) => ({ id, name: COLUMN_NAME[id], ...cells[id] })),
  ];

  const press = (event: MouseEvent): void => {
    const target = event.target as Element;
    if (target.closest("button, input, label, [role=menu], [role=dialog]") !== null) return;
    if (chosen === null && !event.metaKey && !event.ctrlKey && !event.shiftKey) return;
    const link = target.closest("tr, li")?.querySelector<HTMLAnchorElement>("a[data-open]");
    const id = rows.find((one) => link?.getAttribute("href") === href.autopilot(one.id))?.id;
    if (id === undefined || !writes) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.shiftKey && chosen !== null) selection.extend(id);
    else selection.toggle(id);
  };

  const batch = (action: "pause" | "resume" | "archive"): void => {
    const ids = [...(chosen ?? [])];
    let refused = 0;
    void store
      .act(async (w) => {
        refused = (await store.client.automation.batch(w, ids.slice(0, 100), action)).refused.length;
      })
      .then((done) => {
        if (!done) return;
        if (refused > 0) toast("error", `${refused} of ${ids.length} could not be changed`);
        selection.done();
        void store.automation.load();
      });
  };

  const menuOf = (one: ListedAutopilot): MenuItem[] => [...actions.items(one), ...(writes && chosen === null ? [{ kind: "line" } as const, { kind: "act", label: "Select", onPick: () => selection.add([one.id]) } as const] : [])];

  return (
    <div onClickCapture={press}>
      <Table
        label="Autopilots"
        columns={columns}
        rows={rows}
        rowKey={(one) => one.id}
        href={(one) => href.autopilot(one.id)}
        actions={menuOf}
        rowName={(one) => one.title}
        onRowMenu={(one, event) => menuClick(event, (point) => setAt({ one, ...point }))}
        {...(chosen !== null && { lead: (one: ListedAutopilot) => <Checkbox hideLabel tight label={`Select ${one.title}`} checked={chosen.has(one.id)} onChange={() => selection.toggle(one.id)} /> })}
      />
      {at !== null && <ActionMenu at={at} label={`Actions for ${at.one.title}`} items={menuOf(at.one)} onClose={() => setAt(null)} />}
      {chosen !== null && (
        <Float>
          <FormGroup>
            <FormRow long label={`${chosen.size} selected`}>
              <Inline gap="xs" justify="end">
                <Button size="sm" kind="quiet" disabled={chosen.size === 0} onClick={() => batch("pause")}>Pause</Button>
                <Button size="sm" kind="quiet" disabled={chosen.size === 0} onClick={() => batch("resume")}>Resume</Button>
                <Button size="sm" kind="danger" disabled={chosen.size === 0} onClick={() => setDeleting(true)}>Delete</Button>
                <Button size="sm" kind="quiet" onClick={selection.done}>Done</Button>
              </Inline>
            </FormRow>
          </FormGroup>
        </Float>
      )}
      {deleting && chosen !== null && (
        <Confirm
          title={`Delete ${chosen.size} ${chosen.size === 1 ? "autopilot" : "autopilots"}?`}
          confirm="Delete"
          danger
          onClose={() => setDeleting(false)}
          onConfirm={() => {
            setDeleting(false);
            batch("archive");
          }}
        >
          They fire no more. Work already started goes on.
        </Confirm>
      )}
      {actions.dialog}
    </div>
  );
}
