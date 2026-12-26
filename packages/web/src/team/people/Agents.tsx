import { Plus } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button, Dot, IconButton, tabPill } from "../../ui/bits";
import type { MenuItem } from "../../ui/kit/ActionMenu";
import { QuietPick } from "../../ui/kit/QuietPick";
import { Table, type Column } from "../../ui/kit/Table";
import { assignable } from "../agents/overview/assignable";
import { ArchiveDialog, moveToAnotherMachine } from "../agents/overview/acts";
import { isMine, mayOf } from "../agents/model";
import { RuntimeMark } from "../agents/new/StepWhere";
import { useApp } from "../context";
import { AgentAvatar, PageBody } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import type { Agent } from "../types";
import { listedAgents, runtimeOf, STATE_WORD, stateOf, whoWords, type AgentScope, type AgentTab } from "./agentRows";
import { MachineDialog } from "./Machines";

function NameCell({ agent, said }: { agent: Agent; said: string[] }): ReactNode {
  return (
    <span className="block min-w-0">
      <span className="block truncate text-sm font-medium">{agent.name}</span>
      {said.length > 0 ? (
        <span className="block truncate text-xs font-normal text-muted">{said.join(" · ")}</span>
      ) : (
        agent.description !== undefined && agent.description !== "" && <span className="block truncate text-xs font-normal text-muted">{agent.description}</span>
      )}
    </span>
  );
}

const face = (agent: Agent): ReactNode => <AgentAvatar agent={agent} size={28} dim={agent.archived === true || !agent.online} />;

function StateCell({ agent }: { agent: Agent }): ReactNode {
  const state = stateOf(agent);
  if (state === "archived") return STATE_WORD.archived;
  return (
    <span className="flex items-center gap-2">
      {state === "working" ? <span aria-hidden="true" className="inline-block h-2 w-2 shrink-0 rounded-full bg-brand" /> : <Dot tone={state === "idle" ? "on" : "off"} />}
      {STATE_WORD[state]}
    </span>
  );
}

/** Back onto a machine of the person's own: the one it was on, or the one they pick. */
function RestoreCell({ agent, onDone }: { agent: Agent; onDone: () => void }): ReactNode {
  const { store, state } = useApp();
  const mine = state.machines.filter((one) => one.mine);
  const restore = (machineId: string): void => void store.act(async (w) => store.agentSaid(await store.client.restoreAgent(w, agent.id, machineId))).then(onDone);
  if (!(agent.may?.edit ?? rightsOf(state.workspace?.role).restore)) return null;
  if (mine.length === 0) return <span className="text-xs">Needs a machine of yours</span>;
  const first = mine.find((one) => one.id === agent.machineId) ?? mine[0];
  if (mine.length === 1 && first !== undefined) return <Button size="sm" tone="ghost" ariaLabel={`Restore ${agent.name}`} onClick={() => restore(first.id)}>Restore</Button>;
  return (
    <QuietPick
      label={`Restore ${agent.name} onto`}
      value={null}
      items={mine.map((one) => ({ value: one.id, label: one.name }))}
      onChange={restore}
      trigger={<span className="text-sm text-fg">Restore onto…</span>}
    />
  );
}

export function AgentsPage(): ReactNode {
  const { store, ui, state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  const w = state.workspace?.id ?? "";
  const [archived, setArchived] = useState<Agent[]>([]);
  const [adding, setAdding] = useState(false);
  const [chosen, choose] = useState<AgentTab>("all");
  const [scope, setScope] = useState<AgentScope>("all");
  const setTab = (next: AgentTab): void => {
    if (next !== "archived") setScope(next);
    choose(next);
  };
  const [asking, setAsking] = useState<Agent | null>(null);
  const load = useCallback(async (): Promise<void> => {
    if (rights.write) await store.act(async (id) => setArchived(await store.client.archivedAgents(id)));
  }, [store, rights.write]);
  const ticks = state.agentTicks;
  useEffect(() => void load(), [load, w, state.peopleTick, ticks]);

  const tab: AgentTab = chosen === "archived" && archived.length === 0 ? "all" : chosen;
  const me = state.me?.id ?? "";
  const active = state.agents.filter((one) => one.archived !== true);
  const rows = listedAgents(tab, scope, active, archived, (one) => isMine(one, me, state.machines));
  const lacksMachine = rights.write && !state.machines.some((one) => one.mine);

  const columns: Column<Agent>[] =
    tab === "archived"
      ? [
          { id: "agent", name: "Agent", cell: (one) => <NameCell agent={one} said={[]} /> },
          { id: "machine", name: "Machine", width: "10rem", cell: (one) => state.machines.find((m) => m.id === one.machineId)?.name ?? null },
          { id: "restore", name: "Restore", width: "11rem", cell: (one) => <RestoreCell agent={one} onDone={() => void Promise.all([load(), store.refreshAgents()])} /> },
        ]
      : [
          {
            id: "agent",
            name: "Agent",
            cell: (one, dropped) => {
              const said: string[] = [];
              if (dropped.includes("state")) said.push(STATE_WORD[stateOf(one)]);
              if (dropped.includes("runtime")) said.push(runtimeOf(one, state.machines)?.name ?? "");
              if (dropped.includes("machine")) said.push(state.machines.find((m) => m.id === one.machineId)?.name ?? "");
              return <NameCell agent={one} said={said.filter((word) => word !== "")} />;
            },
          },
          { id: "state", name: "State", width: "6.5rem", hideBelow: "sm", cell: (one) => <StateCell agent={one} /> },
          {
            id: "runtime",
            name: "Runtime",
            width: "9.5rem",
            hideBelow: "sm",
            cell: (one) => {
              const found = runtimeOf(one, state.machines);
              return found === null ? null : <span className="flex items-center gap-1.5"><RuntimeMark id={found.id} name={found.name} size={16} /><span className="truncate">{found.name}</span></span>;
            },
          },
          { id: "machine", name: "Machine", width: "7rem", hideBelow: "sm", cell: (one) => state.machines.find((m) => m.id === one.machineId)?.name ?? null },
          { id: "model", name: "Model", width: "6rem", hideBelow: "lg", cell: (one) => (one.harness === "" ? null : (one.model ?? "Default")) },
          { id: "who", name: "Who may start it", width: "9rem", hideBelow: "md", cell: (one) => whoWords(one.access) },
        ];

  const items = (agent: Agent): MenuItem[] => {
    const may = mayOf(agent);
    const out: MenuItem[] = [];
    if (agent.archived !== true) {
      if (may.start && rights.write) {
        const open = assignable(state.tasks, agent);
        out.push({
          kind: "sub",
          label: "Assign work",
          search: true,
          items: [
            { kind: "act", label: "New task", icon: Plus, onPick: () => ui.newTask({ agentId: agent.id }) },
            ...open.map((task): MenuItem => ({ kind: "act", label: `${task.key} ${task.title}`, onPick: () => ui.change(task, { agentId: agent.id }) })),
          ],
        });
      }
      if (may.start && rights.chat) {
        out.push({
          kind: "act",
          label: "Chat",
          onPick: () => void store.chat.create(agent.id).then((made) => made !== null && go(href.chat(made))),
        });
      }
    }
    const brief = agent.harness === "";
    if (rights.write && !brief) out.push({ kind: "act", label: "Duplicate", onPick: () => go(href.newAgent({ copy: agent.id })) });
    if (may.secrets && agent.archived !== true) out.push({ kind: "act", label: "Move to another machine…", onPick: () => moveToAnotherMachine(agent.id) });
    if (!brief) out.push({ kind: "act", label: "All settings", onPick: () => go(href.agentSection(agent.id, "settings")) });
    if (may.edit && agent.archived !== true) out.push({ kind: "line" }, { kind: "act", label: "Archive…", danger: true, onPick: () => setAsking(agent) });
    return out;
  };

  const pills: [AgentTab, string][] = [["all", "All"], ["mine", "Mine"]];
  if (archived.length > 0) pills.push(["archived", `Archived ${listedAgents("archived", scope, active, archived, (one) => isMine(one, me, state.machines)).length}`]);

  return (
    <>
      <PageHeader title="Agents">{rights.write && <IconButton icon={Plus} label="New agent" size="bar" onClick={ui.newAgent} />}</PageHeader>
      <PageBody wide>
        {rights.write && (
          <div role="tablist" aria-label="Which agents" className="mb-3 flex gap-1">
            {pills.map(([id, name]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={tabPill(tab === id)}>{name}</button>
            ))}
          </div>
        )}
        <Table
          label={tab === "archived" ? "Archived agents" : "Agents"}
          columns={columns}
          rows={rows}
          rowKey={(one) => one.id}
          lead={face}
          href={rights.write ? (one) => href.agent(one.id) : undefined}
          actions={rights.write ? items : undefined}
          rowName={(one) => one.name}
          empty={
            <div className="px-4 py-10 text-center">
              <p className="text-sm text-muted">
                {lacksMachine ? "An agent works on a computer of yours." : tab === "mine" ? "You have no agent here." : "No agents yet."}
              </p>
              {lacksMachine ? (
                <Button size="sm" className="mt-3" onClick={() => setAdding(true)}>Add a machine</Button>
              ) : (
                rights.write && tab !== "mine" && <Button size="sm" className="mt-3" onClick={ui.newAgent}>New agent</Button>
              )}
            </div>
          }
        />
        {adding && <MachineDialog onClose={() => setAdding(false)} />}
        {asking !== null && <ArchiveDialog agent={asking} onSaved={(done) => { store.agentSaid(done); void load(); const at = rows.findIndex((one) => one.id === asking.id); window.setTimeout(() => { const links = document.querySelectorAll<HTMLElement>("[aria-label=Agents] [data-open]"); links[Math.min(at, links.length - 1)]?.focus(); }, 150); }} onClose={() => setAsking(null)} />}
      </PageBody>
    </>
  );
}
