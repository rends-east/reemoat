import { Archive } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, DangerButton, SwitchKnob } from "../../ui/bits";
import type { MenuItem } from "../../ui/kit/ActionMenu";
import { Table, type Column } from "../../ui/kit/Table";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { wakeWords } from "../inbox";
import { Modal } from "../parts";
import { go, href } from "../route";
import { onceKey } from "./hooks";
import type { Firing, ListedAutopilot } from "./types";
import { firingReason, FIRING_WORD, groupAutopilots, shortWhen } from "./words";

export function useAutopilotActions(): { items: (one: ListedAutopilot) => MenuItem[]; setStatus: (one: ListedAutopilot, next: "active" | "paused") => void; dialog: ReactNode } {
  const { store, state } = useApp();
  const [archiving, setArchiving] = useState<ListedAutopilot | null>(null);
  const reload = (done: boolean): void => {
    if (done) void store.automation.load();
  };
  const setStatus = (one: ListedAutopilot, next: "active" | "paused"): void => void store.act((w) => store.client.automation.patch(w, one.id, { status: next })).then(reload);
  const run = async (one: ListedAutopilot): Promise<void> => {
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
  const items = (one: ListedAutopilot): MenuItem[] => {
    const writes = one.may.change && one.status !== "archived";
    return [
      ...(writes && one.status === "active" ? [{ kind: "act", label: "Run now", onPick: () => void run(one) } as const] : []),
      { kind: "act", label: writes ? "Edit" : "Open", onPick: () => go(href.autopilot(one.id)) },
      ...(writes ? [{ kind: "act", label: one.status === "active" ? "Pause" : "Resume", onPick: () => setStatus(one, one.status === "active" ? "paused" : "active") } as const] : []),
      ...(writes ? [{ kind: "line" } as const, { kind: "act", label: "Archive…", danger: true, onPick: () => setArchiving(one) } as const] : []),
    ];
  };
  const dialog = archiving !== null && (
    <Modal
      title={`Archive ${archiving.title}?`}
      onClose={() => setArchiving(null)}
      footer={
        <>
          <Button size="sm" onClick={() => setArchiving(null)}>Cancel</Button>
          <DangerButton
            size="sm"
            icon={Archive}
            onClick={() => {
              const one = archiving;
              setArchiving(null);
              void store.act((w) => store.client.automation.archive(w, one.id)).then(reload);
            }}
          >
            Archive
          </DangerButton>
        </>
      }
    >
      <p className="text-sm">It leaves the list and fires no more. {state.workspace?.name} keeps its history, and work already started goes on.</p>
    </Modal>
  );
  return { items, setStatus, dialog };
}

function Agent({ one }: { one: ListedAutopilot }): ReactNode {
  const { state } = useApp();
  const name = one.assignee.type === "squad" ? state.squads.find((squad) => squad.id === one.assignee.id)?.name : state.agents.find((agent) => agent.id === one.assignee.id)?.name;
  return name ?? "An archived agent";
}

/** Active and paused autopilots as one table; the switch pauses or resumes for whoever may change it. */
export function AutopilotTable({ list }: { list: readonly ListedAutopilot[] }): ReactNode {
  const actions = useAutopilotActions();
  const groups = groupAutopilots(list);
  const rows = groups.flatMap((group) => group.items);
  const columns: Column<ListedAutopilot>[] = [
    { id: "name", name: "Name", cell: (one) => <span className="font-medium">{one.title}</span> },
    { id: "agent", name: "Agent", width: "7rem", hideBelow: "md", cell: (one) => <Agent one={one} /> },
    { id: "when", name: "When", width: "11rem", cell: (one) => shortWhen(one) },
    { id: "next", name: "Next run", width: "10.5rem", hideBelow: "md", cell: (one) => (one.status === "active" && one.nextRunAt !== null ? wakeWords(one.nextRunAt) : null) },
    {
      id: "last",
      name: "Last run",
      width: "14rem",
      hideBelow: "lg",
      cell: (one) =>
        one.lastStatus === null ? null : (
          <span className={one.lastStatus === "failed" ? "font-medium text-danger" : ""}>
            {FIRING_WORD[one.lastStatus]}
            {one.lastRunAt === null ? "" : `, ${wakeWords(one.lastRunAt)}`}
          </span>
        ),
    },
    {
      id: "switch",
      name: "On",
      width: "4.5rem",
      hideBelow: "sm",
      cell: (one) => {
        const on = one.status === "active";
        return (
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={`${one.title} is ${on ? "on" : "paused"}`}
            disabled={!one.may.change}
            title={on ? "Pause" : "Resume"}
            onClick={() => actions.setStatus(one, on ? "paused" : "active")}
            className="tap inline-flex min-h-9 items-center disabled:opacity-50 [@media(pointer:coarse)]:min-h-11"
          >
            <SwitchKnob on={on} />
          </button>
        );
      },
    },
  ];
  return (
    <>
      <Table
        label="Autopilots"
        columns={columns}
        rows={rows}
        rowKey={(one) => one.id}
        href={(one) => href.autopilot(one.id)}
        groups={groups.map((group) => ({ key: group.title, name: group.title, count: group.items.length }))}
        groupOf={(one) => (one.status === "paused" ? "Paused" : "Active")}
        actions={actions.items}
        rowName={(one) => one.title}
      />
      {actions.dialog}
    </>
  );
}
