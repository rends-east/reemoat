import { BarChart3, Bot, Copy, MoreHorizontal, PencilLine, RefreshCw, ArrowUpRight, Monitor } from "lucide-react";
import { clockWords } from "../prefs";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AGENT_HOST_OS, enrollmentExpiryText, installCommand } from "../../enrollment";
import { ApiError, errorText } from "../../http";
import { Empty, Button as KitButton, Dialog, DialogBody, DialogFoot, DialogHead, Form as KitForm, FormGroup, FormRow, Input, Skeleton, Text, useSettled, Bin, Faces as KitFaces } from "@reemoat/ui";
import { Button, DangerButton, Dot, FIELD, Icon, Spinner } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { toast } from "../../ui/Toast";
import { ActionMenu, type MenuItem } from "../../ui/kit/ActionMenu";
import { visibleColumns, type ColumnShape } from "../../ui/kit/tableModel";
import { Table, type Column } from "../../ui/kit/Table";
import { RuntimeMark } from "../agents/new/StepWhere";
import { useApp } from "../context";
import { keeper, useKept } from "../kept";
import type { TeamStore } from "../store";
import { lacksRuntime, NO_RUNTIME } from "../machine/model";
import { useReady } from "../machine/ready";
import { AgentAvatar, copy, day, Modal, PersonAvatar } from "../parts";
import { personWords } from "../properties/model";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { Scene } from "../scene/Scene";
import type { Enrollment, Machine, OwnMachine } from "../types";
import { askAnalytics, keptAnalytics } from "../usage/hooks";
import { tokenWords, type Numbers } from "../usage/model";
import { linkStep, removalWords } from "./machineWords";
import { DISK_HELD, sizeFree } from "../reasons";

const WAIT_MS = 3000;
const LOOK_MS = 15_000;
const SHOWN_RUNTIMES = 4;
const SHOWN_FACES = 3;
const SHAPE = {
  machine: { id: "machine" },
  runtimes: { id: "runtimes", width: "8rem", hideBelow: "sm" },
  access: { id: "access", width: "7rem", hideBelow: "sm" },
  agents: { id: "agents", width: "6rem", hideBelow: "lg" },
  runs: { id: "runs", width: "8rem", hideBelow: "lg" },
  tokens: { id: "tokens", width: "5rem", hideBelow: "lg" },
  free: { id: "free", width: "6rem", hideBelow: "sm" },
  state: { id: "state", width: "10.5rem" },
} as const satisfies Record<string, ColumnShape & { width?: string }>;
const SHAPES = Object.values(SHAPE);

interface Minted {
  name: string;
  ticket: Enrollment;
}

export interface MachineRow {
  id: string;
  name: string;
  mine: boolean;
  own: OwnMachine | null;
  seen: Machine | null;
}

export interface Standing {
  text: string;
  danger: boolean;
}

export function standing(row: { own: Pick<OwnMachine, "enrolled" | "overLimit"> | null; seen: Pick<Machine, "online" | "offlineSince"> | null }): Standing {
  if (row.own?.overLimit === true) return { text: "Over your machine limit", danger: true };
  if (row.seen?.online === true) return { text: "Online", danger: false };
  if (row.own !== null && !row.own.enrolled) return { text: "Not set up yet", danger: false };
  return { text: row.seen?.offlineSince != null ? `Offline since ${day(row.seen.offlineSince)}` : "Offline", danger: false };
}

export const moreWords = (total: number, shown: number): string | null => (total > shown ? `+${total - shown}` : null);

export function rowsOf(own: readonly OwnMachine[] | null, team: readonly Machine[]): { yours: MachineRow[]; others: MachineRow[] } {
  return {
    yours:
      own === null
        ? team.filter((one) => one.mine).map((one) => ({ id: one.id, name: one.name, mine: true, own: null, seen: one }))
        : own.map((one) => ({ id: one.id, name: one.name, mine: true, own: one, seen: team.find((each) => each.id === one.id) ?? null })),
    others: team.filter((one) => !one.mine).map((one) => ({ id: one.id, name: one.name, mine: false, own: null, seen: one })),
  };
}

type Month = Numbers | "failed";

const ownKey = (w: string): string => `machines ${w}`;
const monthQuery = (machineId: string): { days: number; machineId: string } => ({ days: 30, machineId });

export async function askBoard(store: TeamStore, w: string): Promise<void> {
  const keep = keeper();
  keep(ownKey(w), (await store.client.ownMachines()).filter((one) => one.hidden !== true));
}

export async function askMonths(store: TeamStore, w: string): Promise<void> {
  const { machines, workspace } = store.get();
  const people = rightsOf(workspace?.role).people;
  for (const one of machines) if (one.mine || people) await askAnalytics(store, w, monthQuery(one.id));
}

function useMonths(ids: readonly string[], drawn: boolean): Record<string, Month> {
  const { store, state } = useApp();
  const w = state.workspace?.id;
  const [held, setHeld] = useState<Record<string, Month>>({});
  const wanted = ids.join();
  const [seen, setSeen] = useState(() => document.visibilityState === "visible");
  useEffect(() => {
    const look = (): void => setSeen(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  const tick = state.runTick;
  useEffect(() => {
    if (w === undefined || wanted === "" || !drawn || !seen) return;
    let live = true;
    for (const id of wanted.split(",")) {
      askAnalytics(store, w, monthQuery(id)).then(
        (data) => live && setHeld((was) => ({ ...was, [id]: data.totals })),
        () => live && setHeld((was) => ({ ...was, [id]: "failed" })),
      );
    }
    return () => {
      live = false;
    };
  }, [store, w, wanted, drawn, seen, tick]);
  const out: Record<string, Month> = {};
  for (const id of ids) {
    const month = held[id] ?? (w === undefined ? undefined : keptAnalytics(w, monthQuery(id))?.totals);
    if (month !== undefined) out[id] = month;
  }
  return out;
}

export function useMachineActs({ reload, rename, removed, renamed }: { reload: () => void; rename?: (id: string) => void; removed?: () => void; renamed?: (name: string) => void }): {
  items: (machine: { id: string; name: string; enrolled: boolean }, open: boolean) => MenuItem[];
  nodes: ReactNode;
} {
  const { store } = useApp();
  const [minted, setMinted] = useState<Minted | null>(null);
  const [removing, setRemoving] = useState<OwnMachine | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const items = (machine: { id: string; name: string; enrolled: boolean }, open: boolean): MenuItem[] => [
    ...(open ? [{ kind: "act" as const, label: "Open", icon: ArrowUpRight, onPick: () => go(href.machine(machine.id)) }] : []),
    { kind: "act", label: "Analytics", icon: BarChart3, onPick: () => go(href.analytics(machine.id)) },
    { kind: "act", label: "Add an agent", icon: Bot, onPick: () => go(href.newAgent({ on: machine.id })) },
    { kind: "act", label: "Rename", icon: PencilLine, onPick: () => (rename !== undefined ? rename(machine.id) : setRenaming({ id: machine.id, name: machine.name })) },
    {
      kind: "act",
      label: "Set up again…",
      icon: RefreshCw,
      onPick: () => void store.act(async () => setMinted({ name: machine.name, ticket: await store.client.enrollMachine(machine.id) })),
    },
    { kind: "line" },
    { kind: "act", label: "Remove…", icon: Bin, danger: true, onPick: () => setRemoving({ id: machine.id, name: machine.name, enrolled: machine.enrolled, overLimit: false }) },
  ];
  const nodes = (
    <>
      {minted !== null && (
        <MachineDialog
          minted={minted}
          onClose={() => {
            setMinted(null);
            reload();
          }}
        />
      )}
      {removing !== null && (
        <Remove
          machine={removing}
          onClose={() => setRemoving(null)}
          onDone={() => {
            setRemoving(null);
            reload();
            removed?.();
          }}
        />
      )}
      {renaming !== null && (
        <RenameDialog
          machine={renaming}
          onClose={() => setRenaming(null)}
          onDone={(name) => {
            setRenaming(null);
            reload();
            renamed?.(name);
          }}
        />
      )}
    </>
  );
  return { items, nodes };
}

export function MachineMenu({ id, name, enrolled, onRenamed }: { id: string; name: string; enrolled: boolean; onRenamed: (name: string) => void }): ReactNode {
  const { store } = useApp();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const acts = useMachineActs({
    reload: () => void store.refreshMachines(),
    removed: () => go(href.page("team", "runtimes")),
    renamed: onRenamed,
  });
  const label = `Actions for ${name}`;
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        onClick={() => setOpen((was) => !was)}
        className="tap press inline-flex min-h-9 min-w-9 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg aria-expanded:bg-chosen aria-expanded:text-fg [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
      >
        <Icon as={MoreHorizontal} size={16} />
      </button>
      {open && <ActionMenu anchor={button} label={label} items={acts.items({ id, name, enrolled }, false)} onClose={() => setOpen(false)} />}
      {acts.nodes}
    </>
  );
}

export function useMachineBoard(): { view: ReactNode; add: () => void } {
  const { store, state } = useApp();
  const [own, setOwn] = useKept<OwnMachine[]>(ownKey(state.workspace?.id ?? ""));
  const [failed, setFailed] = useState<string | null>(null);
  const [unheard, setUnheard] = useState(false);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const linked = state.machines.filter((one) => one.mine).map((one) => `${one.id}:${String(one.online)}`).join();

  const load = useCallback(async (): Promise<void> => {
    try {
      const team = store.get().machines;
      const list = await store.client.ownMachines();
      setOwn(list.filter((one) => one.hidden !== true));
      setFailed(null);
      setUnheard(!(await store.tellMachines(team, list)));
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setFailed(errorText(cause));
    }
  }, [store]);
  useEffect(() => void load(), [load, linked]);
  useEffect(() => {
    void store.refreshMachines();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void store.refreshMachines().then(load);
    }, LOOK_MS);
    return () => window.clearInterval(timer);
  }, [store, load, state.workspace?.id]);

  const add = useCallback(() => setAdding(true), []);
  const acts = useMachineActs({ reload: () => void load(), rename: setRenaming });
  const rights = rightsOf(state.workspace?.role);
  const { yours, others } = rowsOf(own, state.machines);
  const lent = others.filter((one) => one.seen?.usable === true);
  const rest = others.filter((one) => one.seen?.usable !== true);
  const rows = [...yours, ...lent, ...rest];
  const settled = useSettled(!(own === null && failed === null));
  const measured = (row: MachineRow): boolean => row.mine ? row.seen !== null : row.seen !== null && rights.people;
  const holder = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const box = holder.current;
    if (box === null) return;
    const read = (): void => setWidth(box.getBoundingClientRect().width);
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(box);
    return () => watcher.disconnect();
  }, []);
  const drawn = width > 0 && visibleColumns(SHAPES, width + 24, true).some((one) => one.id === "runs" || one.id === "tokens");
  const months = useMonths(rows.filter(measured).map((row) => row.id), drawn);
  const mine = (row: MachineRow): boolean => row.mine;
  const where = (row: MachineRow): string => href.machine(row.id);

  const month = (row: MachineRow, pick: (of: Numbers) => ReactNode): ReactNode => {
    if (!measured(row)) return null;
    const read = months[row.id];
    if (read === undefined) return <span aria-busy="true" className="text-faint">…</span>;
    return read === "failed" ? <span title="Usage did not load.">—</span> : pick(read);
  };

  const columns: Column<MachineRow>[] = [
    {
      ...SHAPE.machine,
      name: "Machine",
      cell: (row) =>
        renaming === row.id && row.mine ? (
          <RenameIn machine={row.own ?? { id: row.id, name: row.name, enrolled: true, overLimit: false }} onDone={() => { setRenaming(null); void load(); }} />
        ) : (
          <span className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate">{row.name}</span>
            {!row.mine && row.seen?.ownerName != null && <span className="min-w-0 truncate text-xs font-normal text-muted">{row.seen.ownerName}’s</span>}
            <Dot tone={row.seen?.online === true ? "on" : "off"} />
          </span>
        ),
    },
    { ...SHAPE.runtimes, name: "Runtimes", cell: (row) => ((row.seen?.harnesses.length ?? 0) === 0 && !(row.mine && row.seen?.online === true) ? null : <Runtimes row={row} />) },
    ...(yours.some((row) => (row.seen?.access?.mode ?? "private") !== "private") ? [{ ...SHAPE.access, name: "Shared with", cell: (row: MachineRow) => <SharedWith machine={row.seen} /> }] : []),
    { ...SHAPE.agents, name: "Agents", cell: (row) => <Faces machineId={row.id} mine={row.mine} /> },
    { ...SHAPE.runs, name: "Runs in 30 days", cell: (row) => month(row, (of) => String(of.runs)) },
    { ...SHAPE.tokens, name: "Tokens", cell: (row) => month(row, (of) => (of.tokens === null ? <span title="Tokens not reported">—</span> : tokenWords(of.tokens))) },
    ...(rows.some((row) => row.seen?.disk != null) ? [{ ...SHAPE.free, name: "Disk", cell: (row: MachineRow) => (row.seen?.disk == null ? null : <Text tone={row.seen.disk.held ? "danger" : "fg"}>{sizeFree(row.seen.disk.free)}</Text>) }] : []),
    {
      ...SHAPE.state,
      name: "State",
      cell: (row) => {
        const one = standing(row);
        if (row.seen?.disk?.held === true) return <span className="block whitespace-normal"><Text tone="danger">{DISK_HELD}</Text></span>;
        return <span className={one.danger ? "text-danger" : ""}>{one.text}</span>;
      },
    },
  ];

  const actions = (row: MachineRow): MenuItem[] =>
    row.mine
      ? acts.items({ id: row.id, name: row.name, enrolled: row.own?.enrolled ?? true }, true)
      : [
          ...(row.seen?.usable === true && rights.write ? [{ kind: "act" as const, label: "Add an agent", icon: Bot, onPick: () => go(href.newAgent({ on: row.id })) }] : []),
          ...(measured(row) ? [{ kind: "act" as const, label: "Analytics", icon: BarChart3, onPick: () => go(href.analytics(row.id)) }] : []),
        ];

  const none = own !== null && yours.length === 0;
  const view = (
    <div ref={holder}>
      {unheard && (
        <p role="status" className="mb-2 text-sm text-danger">
          The team server has not heard of a removal or a new name yet. It will be told again.
        </p>
      )}
      {failed !== null && (
        <p role="status" className="mb-2 text-sm text-danger">
          {failed} <Button size="sm" onClick={() => void load()}>Retry</Button>
        </p>
      )}
      {!settled ? (
        <Skeleton rows={4} />
      ) : rows.length === 0 ? (
        own !== null && <Empty page scene={<Scene name="machines" onPress={add} />} act={{ icon: Monitor, label: "Add a machine", onPress: add }}>Run agents on your own computer</Empty>
      ) : (
        <>
          {none && (
            <p className="mb-2 text-sm text-muted">
              None of yours yet. <Button size="sm" tone="ghost" onClick={() => setAdding(true)}>Add a machine</Button>
            </p>
          )}
          <Table
            label="Machines"
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            href={where}
            onOpen={(row) => {
              if (renaming !== row.id) go(where(row));
            }}
            groups={
              others.length > 0
                ? [
                    { key: "yours", name: "Yours", count: yours.length },
                    ...(lent.length > 0 ? [{ key: "lent", name: "Shared with you", count: lent.length }] : []),
                    ...(rest.length > 0 ? [{ key: "others", name: "Others in this workspace", count: rest.length }] : []),
                  ]
                : undefined
            }
            groupOf={(row) => (mine(row) ? "yours" : row.seen?.usable === true ? "lent" : "others")}
            actions={actions}
            rowName={(row) => row.name}
          />
        </>
      )}
      {adding && (
        <MachineDialog
          onClose={() => {
            setAdding(false);
            void load();
          }}
        />
      )}
      {acts.nodes}
    </div>
  );
  return { view, add };
}

function Runtimes({ row }: { row: MachineRow }): ReactNode {
  const listed = row.seen?.harnesses ?? [];
  const lacking = useReadyLack(row);
  if (lacking) return <span className="text-xs">{NO_RUNTIME}</span>;
  if (listed.length === 0) return null;
  const more = moreWords(listed.length, SHOWN_RUNTIMES);
  return (
    <span className="flex items-center gap-1" title={listed.map((one) => one.name).join(", ")}>
      {listed.slice(0, SHOWN_RUNTIMES).map((one) => <RuntimeMark key={one.id} id={one.id} name={one.name} size={18} />)}
      {more !== null && <span className="text-xs tabular-nums">{more}</span>}
    </span>
  );
}

function useReadyLack(row: MachineRow): boolean {
  const online = row.mine && row.seen?.online === true;
  const ready = useReady(row.id, online);
  return row.mine && lacksRuntime(ready, online, row.seen?.harnesses.length ?? 0);
}

function SharedWith({ machine }: { machine: Machine | null }): ReactNode {
  const { state } = useApp();
  const access = machine?.access;
  if (access === undefined || access.mode === "private") return null;
  if (access.mode === "everyone") return <>Everybody</>;
  return <KitFaces faces={access.userIds.map((id) => ({ key: id, name: personWords(state.members, id), face: <PersonAvatar id={id} name={personWords(state.members, id)} size={20} /> }))} />;
}

function Faces({ machineId, mine }: { machineId: string; mine: boolean }): ReactNode {
  const { state } = useApp();
  const here = state.agents.filter((one) => one.machineId === machineId && one.archived !== true && (mine || rightsOf(state.workspace?.role).people || one.owner?.id === state.me?.id));
  if (here.length === 0) return null;
  const more = moreWords(here.length, SHOWN_FACES);
  return (
    <span className="flex items-center" title={here.map((one) => one.name).join(", ")}>
      <span className="flex -space-x-1.5">
        {here.slice(0, SHOWN_FACES).map((one) => (
          <span key={one.id} className="rounded-full ring-2 ring-surface">
            <AgentAvatar agent={one} size={20} />
          </span>
        ))}
      </span>
      {more !== null && <span className="ml-1.5 text-xs tabular-nums">{more}</span>}
    </span>
  );
}

export function MachineDialog({ minted, onClose, onAgent }: { minted?: Minted; onClose: () => void; onAgent?: (machineId: string) => void }): ReactNode {
  const [shown, setShown] = useState<Minted | null>(minted ?? null);
  const [linked, setLinked] = useState<string | null>(null);
  const title = shown === null ? "Add a machine" : linked === shown.ticket.code ? `${shown.name} is connected` : `Set up ${shown.name}`;
  return (
    <Dialog title={title} width={shown === null ? "sm" : "md"} onClose={onClose}>
      <DialogHead />
      {shown === null ? (
        <NameIt onMade={setShown} />
      ) : (
        <Waiting key={shown.ticket.code} minted={shown} onAgain={setShown} onLinked={() => setLinked(shown.ticket.code)} onAgent={(machineId) => {
          onClose();
          if (onAgent !== undefined) onAgent(machineId);
          else go(href.newAgent({ on: machineId }));
        }} onClose={onClose} />
      )}
    </Dialog>
  );
}

function NameIt({ onMade }: { onMade: (made: Minted) => void }): ReactNode {
  const { store } = useApp();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (): Promise<void> => {
    if (name.trim() === "" || busy) return;
    setBusy(true);
    setError(null);
    try {
      onMade({ name: name.trim(), ticket: await store.client.addMachine(name.trim()) });
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(errorText(cause));
      setBusy(false);
    }
  };
  return (
    <KitForm onSubmit={() => void submit()}>
      <DialogBody>
        <FormGroup note={error ?? undefined}>
          <FormRow label="Machine name" field={<Input bare verbatim autoFocus label="Machine name" placeholder="Name this machine…" value={name} onChange={setName} />} />
        </FormGroup>
      </DialogBody>
      <DialogFoot>
        <KitButton kind="primary" type="submit" busy={busy} disabled={name.trim() === ""}>Get the command</KitButton>
      </DialogFoot>
    </KitForm>
  );
}

function Waiting({ minted, onAgain, onLinked, onAgent, onClose }: { minted: Minted; onAgain: (next: Minted) => void; onLinked: () => void; onAgent: (machineId: string) => void; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const { ticket, name } = minted;
  const machine = state.machines.find((one) => one.id === ticket.machineId);
  const online = machine?.online === true;
  const [wasOnline] = useState(online);
  const away = useRef(!online);
  const [linked, setLinked] = useState(false);
  const ready = useReady(ticket.machineId, linked && online);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const next = linkStep(away.current, online);
    away.current = next.away;
    if (!next.linked) return;
    setLinked(true);
    onLinked();
    void store.refreshAgents();
  }, [online, store]);
  useEffect(() => {
    if (linked) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
      void store.refreshMachines();
    }, WAIT_MS);
    return () => window.clearInterval(timer);
  }, [linked, store]);

  const command = installCommand(window.location.origin, ticket.code);
  const expired = now >= ticket.expiresAt;
  const agents = machine?.harnesses.map((one) => one.name).join(", ") ?? "";

  if (linked) {
    const bare = lacksRuntime(ready, online, machine?.harnesses.length ?? 0);
    const setUp = (): void => {
      onClose();
      go(href.machine(ticket.machineId));
    };
    const act = bare ? (
      <Button size="sm" tone="primary" autoFocus onClick={setUp}>Set up an agent</Button>
    ) : rightsOf(state.workspace?.role).write ? (
      <Button size="sm" tone="primary" autoFocus onClick={() => onAgent(ticket.machineId)}>Add an agent</Button>
    ) : undefined;
    return (
      <>
        <DialogBody>
          <p role="status" className="text-sm">
            {bare ? `${NO_RUNTIME} yet. Install one and sign it in.` : agents === "" ? "No agent program was found on it yet." : `It can run: ${agents}.`}
          </p>
        </DialogBody>
        {act !== undefined && <DialogFoot>{act}</DialogFoot>}
      </>
    );
  }
  return (
    <DialogBody>
      {expired ? (
        <div className="flex flex-col items-start gap-3">
          <p role="status" className="text-sm">This code has expired.</p>
          <Button size="sm" onClick={() => void store.act(async () => onAgain({ name, ticket: await store.client.enrollMachine(ticket.machineId) }))}>Make a new code</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm">Run this on the {AGENT_HOST_OS} computer.</p>
          <pre tabIndex={0} aria-label="Install command" className="rounded-md bg-raised p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere select-all">{command}</pre>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button size="sm" autoFocus onClick={() => copy(command, "Command")}>
              <Icon as={Copy} size={13} />
              Copy
            </Button>
            <span className="text-xs text-muted">
              Single use, good until {clockWords(ticket.expiresAt)} ({enrollmentExpiryText(ticket.expiresAt, now)}). Shown once.
            </span>
          </div>
          <p role="status" className="flex items-center gap-2 text-sm text-muted">
            <Spinner />
            {wasOnline ? "It is connected now. Waiting for it to link again…" : "Waiting for it…"}
          </p>
        </div>
      )}
    </DialogBody>
  );
}

function RenameIn({ machine, onDone }: { machine: OwnMachine; onDone: () => void }): ReactNode {
  const { store } = useApp();
  const [value, setValue] = useState(machine.name);
  const field = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const busy = useRef(false);
  const settled = useRef(false);
  const finish = (): void => {
    if (settled.current) return;
    settled.current = true;
    onDone();
  };
  const save = async (): Promise<void> => {
    const next = value.trim();
    if (settled.current || busy.current) return;
    if (next === "" || next === machine.name) return finish();
    busy.current = true;
    try {
      await store.client.renameMachine(machine.id, next);
      finish();
    } catch (cause) {
      busy.current = false;
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", errorText(cause));
    }
  };
  const keys = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "Enter") {
      event.preventDefault();
      void save();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      finish();
    }
  };
  return (
    <input
      ref={field}
      {...VERBATIM_FIELD}
      aria-label={`Name of ${machine.name}`}
      autoFocus
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={keys}
      onBlur={() => void save()}
      className={`${FIELD} h-8 w-full`}
    />
  );
}

function RenameDialog({ machine, onClose, onDone }: { machine: { id: string; name: string }; onClose: () => void; onDone: (name: string) => void }): ReactNode {
  const { store, state } = useApp();
  const [value, setValue] = useState(machine.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (): Promise<void> => {
    const next = value.trim();
    if (next === "" || busy) return;
    if (next === machine.name) return onClose();
    setBusy(true);
    setError(null);
    try {
      await store.client.renameMachine(machine.id, next);
      if (state.machines.some((one) => one.id === machine.id)) await store.client.renameHere(machine.id, next);
      await store.refreshMachines();
      onDone(next);
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(errorText(cause));
      setBusy(false);
    }
  };
  return (
    <Dialog title={`Rename ${machine.name}`} width="sm" onClose={onClose}>
      <DialogHead />
      <KitForm onSubmit={() => void submit()}>
        <DialogBody>
          <FormGroup note={error ?? undefined}>
            <FormRow label="Machine name" field={<Input bare verbatim autoFocus label="Machine name" placeholder="Name this machine…" value={value} onChange={setValue} />} />
          </FormGroup>
        </DialogBody>
        <DialogFoot>
          <KitButton kind="finish" type="submit" busy={busy} disabled={value.trim() === ""}>Save</KitButton>
        </DialogFoot>
      </KitForm>
    </Dialog>
  );
}

function Remove({ machine, onClose, onDone }: { machine: OwnMachine; onClose: () => void; onDone: () => void }): ReactNode {
  const { store, state } = useApp();
  const [busy, setBusy] = useState(false);
  const remove = async (): Promise<void> => {
    setBusy(true);
    if (await store.act(() => store.client.removeMachine(machine.id))) onDone();
    else setBusy(false);
  };
  return (
    <Modal
      title={`Remove ${machine.name}?`}
      onClose={onClose}
      footer={
        <>
          <DangerButton size="sm" icon={Bin} disabled={busy} onClick={() => void remove()}>Remove</DangerButton>
        </>
      }
    >
      <p className="text-sm">{removalWords(state.agents.filter((agent) => agent.machineId === machine.id && agent.archived !== true))}</p>
      <p className="mt-2 text-xs text-muted">It is taken off your account, in every workspace, and would have to be added again.</p>
    </Modal>
  );
}
