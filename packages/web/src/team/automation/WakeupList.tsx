import { Confirm, Dialog, DialogBody, DialogHead, Empty, Inline, List, ListRow, MoreMenu, QuietPick, SearchInput, Stack, Switch, Tabs, toast } from "@reemoat/ui";
import { ArrowLeft, Plus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { errorText } from "../../http";
import { Button as SmallButton, Empty as Failed, IconButton, Skeleton } from "../../ui/bits";
import { ActionMenu, type MenuItem } from "../../ui/kit/ActionMenu";
import { Table, type Column } from "../../ui/kit/Table";
import { menuClick } from "../board/TaskMenu";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { usePhone } from "../hooks";
import { PageBody } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { closed } from "../ties";
import type { WakeQuery } from "./api";
import { WorkspaceChildDone } from "./ChildDone";
import { useAuto } from "./hooks";
import type { Wakeup } from "./types";
import { WakeForm } from "./WakeForm";
import { Runs } from "./Wakeups";
import { undoable, untilWords, wakeWhat } from "./words";

const PAGE = 50;
type View = "active" | "paused" | "ended" | "all";
const VIEWS: Record<View, { name: string; state: WakeQuery["state"] }> = {
  active: { name: "Active", state: "active" },
  paused: { name: "Paused", state: "paused" },
  ended: { name: "Ended", state: "ended,disabled" },
  all: { name: "All", state: "" },
};
const KINDS = { "": "Any kind", event: "When something happens", at: "Once", recurring: "Repeated" } as const;
const SOURCES = { "": "Set by anybody", member: "Set by a person", agent: "Set by an agent" } as const;

function Chosen<T extends string>({ label, value, items, onChange }: { label: string; value: T; items: readonly { value: T; label: string }[]; onChange: (next: T) => void }): ReactNode {
  return <QuietPick label={label} value={value} items={items} onChange={onChange} look="chip" trigger={<span>{items.find((one) => one.value === value)?.label}</span>} />;
}

const named = <T extends string>(names: Record<T, string>): { value: T; label: string }[] => (Object.keys(names) as T[]).map((value) => ({ value, label: names[value] }));

export function endsWords(rule: Wakeup): string {
  const { at = null, left = null } = rule.ends ?? {};
  const words = [at === null ? "" : untilWords(at), left === null ? "" : `${left} ${left === 1 ? "time" : "times"} left`].filter((one) => one !== "").join(", ");
  return words === "" ? "With the task" : words;
}

/** Every task's wake-ups in one place. */
export function WakeupList(): ReactNode {
  const { store, state } = useApp();
  const auto = useAuto();
  const phone = usePhone();
  const names = useNames();
  const w = state.workspace?.id ?? "";
  const writes = rightsOf(state.workspace?.role).write;
  const [view, setView] = useState<View>("active");
  const [query, setQuery] = useState<WakeQuery>({ state: "active", kind: "", source: "", agentId: "", q: "", limit: PAGE, offset: 0 });
  const [found, setFound] = useState<{ wakeups: Wakeup[]; total: number } | { error: string } | null>(null);
  const [form, setForm] = useState<{ taskId: string; old: Wakeup | null } | null>(null);
  const [picking, setPicking] = useState(false);
  const [at, setAt] = useState<{ rule: Wakeup; x: number; y: number } | null>(null);
  const [deleting, setDeleting] = useState<Wakeup | null>(null);
  const [runs, setRuns] = useState<Wakeup | null>(null);
  const [tick, setTick] = useState(0);
  const add = useRef<HTMLButtonElement | null>(null);
  const narrow = (patch: Partial<WakeQuery>): void => setQuery((held) => ({ ...held, offset: 0, ...patch }));
  const reload = (): void => setTick((held) => held + 1);
  useEffect(() => {
    let live = true;
    store.client.automation.allWakeups(w, query).then(
      (read) => live && setFound(read),
      (cause) => live && setFound({ error: errorText(cause) }),
    );
    return () => {
      live = false;
    };
  }, [store, w, query, tick, auto.ticks]);
  const list = found !== null && "wakeups" in found ? found : null;
  const taskOf = (rule: Wakeup): (typeof state.tasks)[number] | undefined => state.tasks.find((one) => one.id === rule.taskId);
  const agentOf = (rule: Wakeup): string => state.agents.find((one) => one.id === rule.agentId)?.name ?? "An archived agent";
  const what = (rule: Wakeup): string => wakeWhat(rule, { ...names, label: (id) => state.labels.find((one) => one.id === id)?.name ?? "a label" });
  const titleOf = (rule: Wakeup): string => {
    const task = taskOf(rule);
    return task !== undefined ? `${task.key} ${task.title}` : (rule.task?.title ?? "A task");
  };
  const open = (rule: Wakeup): boolean => {
    const task = taskOf(rule);
    return task !== undefined && !closed(task);
  };
  const act = (work: (w: string) => Promise<unknown>): void => void store.act(work).then(reload);
  const api = store.client.automation;
  const turn = (rule: Wakeup, on: boolean): void => {
    if (!on) return act((w) => api.disableWakeup(w, rule.id));
    // A single time that has passed needs a new one.
    if (rule.kind === "at" && (rule.at ?? 0) <= Date.now()) return setForm({ taskId: rule.taskId, old: rule });
    act((w) => api.enableWakeup(w, rule.id, { revision: rule.revision, ...(!rule.repeat && rule.fires > 0 && { rearm: true }) }));
  };
  const items = (rule: Wakeup): MenuItem[] => {
    const may = rule.may.change && writes;
    return [
      { kind: "act", label: "Open the task", onPick: () => go(href.task(rule.taskId)) },
      ...(may && open(rule) && rule.disabledAt === null && rule.pausedReason !== "loop" ? [{ kind: "act" as const, label: "Wake now", onPick: () => act((w) => api.wakeNow(w, rule.id).then(() => toast("ok", "Woken"))) }] : []),
      { kind: "act", label: "Last runs", onPick: () => setRuns(rule) },
      ...(may && open(rule) && undoable(rule, state.me?.id, Date.now()) ? [{ kind: "act" as const, label: "Undo", onPick: () => act((w) => api.restoreWakeup(w, rule.id)) }] : []),
      ...(may && open(rule) ? [{ kind: "act" as const, label: "Edit", onPick: () => setForm({ taskId: rule.taskId, old: rule }) }] : []),
      ...(may ? [{ kind: "line" as const }, { kind: "act" as const, label: "Delete…", danger: true, onPick: () => setDeleting(rule) }] : []),
    ];
  };
  const toggle = (rule: Wakeup): ReactNode => (
    <Switch label={`${rule.enabled ? "Turn off" : "Turn on"} the wake-up of ${titleOf(rule)}`} on={rule.enabled} disabled={!rule.may.change || !writes || (!rule.enabled && !open(rule))} onChange={(on) => turn(rule, on)} />
  );
  const columns: Column<Wakeup>[] = [
    { id: "task", name: "Task", cell: (rule) => <span className="font-medium">{titleOf(rule)}</span> },
    { id: "agent", name: "Agent", width: "7rem", hideBelow: "md", cell: agentOf },
    { id: "what", name: "Waits for", width: "11rem", cell: what },
    { id: "ends", name: "Ends", width: "10rem", hideBelow: "lg", cell: endsWords },
    { id: "runs", name: "Runs, 7 days", width: "6.5rem", align: "right", hideBelow: "lg", cell: (rule) => String(rule.runs7 ?? 0) },
    { id: "on", name: "On", width: "4.5rem", cell: toggle },
  ];
  const tasks: MenuItem[] = state.tasks.filter((one) => !closed(one)).map((one) => ({ kind: "act", label: `${one.key} ${one.title}`, onPick: () => setForm({ taskId: one.id, old: null }) }));
  const formTask = form === null ? undefined : state.tasks.find((one) => one.id === form.taskId);

  return (
    <>
      <PageHeader title="Wake-ups" back={<IconButton icon={ArrowLeft} label="All autopilots" size="nav" onClick={() => go(href.section("automations"))} />}>
        {writes && (
          <>
            <IconButton ref={add} icon={Plus} label="New wake-up" size="nav" expanded={picking} haspopup="menu" onClick={() => setPicking(!picking)} />
            {picking && <ActionMenu anchor={add} label="Wake-up on which task" search items={tasks} onClose={() => setPicking(false)} />}
          </>
        )}
      </PageHeader>
      <PageBody wide>
        <Stack gap="s">
          <WorkspaceChildDone />
          <Tabs<View>
            label="Which wake-ups"
            items={(Object.keys(VIEWS) as View[]).map((value) => ({ value, label: VIEWS[value].name }))}
            value={view}
            onChange={(next) => {
              setView(next);
              setFound(null);
              narrow({ state: VIEWS[next].state });
            }}
          />
          <Inline gap="xs" wrap>
            <Chosen label="Agent" value={query.agentId} items={[{ value: "", label: "Any agent" }, ...state.agents.map((one) => ({ value: one.id, label: one.name }))]} onChange={(agentId) => narrow({ agentId })} />
            <Chosen label="Kind" value={query.kind} items={named(KINDS)} onChange={(kind) => narrow({ kind })} />
            <Chosen label="Source" value={query.source} items={named(SOURCES)} onChange={(source) => narrow({ source })} />
            <SearchInput label="Find in instructions" placeholder="Find in instructions" value={query.q} onChange={(q) => narrow({ q })} />
          </Inline>
          {found !== null && "error" in found ? (
            <Failed failed action={<SmallButton size="sm" onClick={reload}>Retry</SmallButton>}>{found.error}</Failed>
          ) : list === null ? (
            <Skeleton rows={4} />
          ) : list.wakeups.length === 0 ? (
            <Empty>No wake-up is like that.</Empty>
          ) : (
            <>
              {phone ? (
                // The table's own phone rows would put the switch among the words.
                <List label="Wake-ups">
                  {list.wakeups.map((rule) => (
                    <ListRow key={rule.id} title={titleOf(rule)} note={what(rule)} href={href.task(rule.taskId)}>
                      {toggle(rule)}
                      <MoreMenu label={`Actions for ${titleOf(rule)}`} items={() => items(rule)} />
                    </ListRow>
                  ))}
                </List>
              ) : (
              <Table
                label="Wake-ups"
                columns={columns}
                rows={list.wakeups}
                rowKey={(rule) => rule.id}
                href={(rule) => href.task(rule.taskId)}
                actions={items}
                rowName={titleOf}
                onRowMenu={(rule, event) => menuClick(event, (point) => setAt({ rule, ...point }))}
              />
              )}
              {list.total > PAGE && (
                <Inline gap="s">
                  <SmallButton size="sm" tone="ghost" disabled={query.offset === 0} onClick={() => narrow({ offset: Math.max(0, query.offset - PAGE) })}>Previous</SmallButton>
                  <span>{query.offset + 1}–{query.offset + list.wakeups.length} of {list.total}</span>
                  <SmallButton size="sm" tone="ghost" disabled={query.offset + PAGE >= list.total} onClick={() => narrow({ offset: query.offset + PAGE })}>Next</SmallButton>
                </Inline>
              )}
            </>
          )}
        </Stack>
      </PageBody>
      {at !== null && <ActionMenu at={at} label="Wake-up actions" items={items(at.rule)} onClose={() => setAt(null)} />}
      {runs !== null && (
        <Dialog title="Last runs" width="md" onClose={() => setRuns(null)}>
          <DialogHead />
          <DialogBody>
            <Runs rule={runs} />
          </DialogBody>
        </Dialog>
      )}
      {deleting !== null && (
        <Confirm
          title="Delete this wake-up?"
          confirm="Delete"
          danger
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            const rule = deleting;
            setDeleting(null);
            act((w) => api.deleteWakeup(w, rule.id));
          }}
        />
      )}
      {form !== null && formTask !== undefined && (
        <WakeForm
          task={formTask}
          old={form.old}
          onClose={() => {
            setForm(null);
            reload();
          }}
        />
      )}
    </>
  );
}
