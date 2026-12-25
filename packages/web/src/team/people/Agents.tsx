import { ArchiveRestore } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button, Dropdown, Icon } from "../../ui/bits";
import { useApp } from "../context";
import { AgentAvatar } from "../parts";
import { rightsOf } from "../roles";
import type { Agent } from "../types";
import { MachineDialog } from "./Machines";
import { Section } from "./TeamPage";

export function Agents(): ReactNode {
  const { store, ui, state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  const w = state.workspace?.id ?? "";
  const [archived, setArchived] = useState<Agent[]>([]);
  const [adding, setAdding] = useState(false);
  const load = useCallback(async (): Promise<void> => {
    if (rights.restore) await store.act(async (id) => setArchived(await store.client.archivedAgents(id)));
  }, [store, rights.restore]);
  useEffect(() => void load(), [load, w, state.peopleTick]);

  return (
    <>
      <Section title={`Agents · ${state.agents.length}`}>
        {state.agents.length === 0 ? (
          <p className="text-sm text-muted">
            No agents yet.
            {rights.write && !state.machines.some((one) => one.mine) && " An agent lives on a machine of yours."}
          </p>
        ) : (
          <ul className="divide-y divide-edge rounded-lg border border-edge">
            {state.agents.map((agent) => (
              <li key={agent.id} className="flex items-center gap-3 px-3 py-2">
                <AgentAvatar agent={agent} size={28} dim={!agent.online} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{agent.name}</span>
                  <span className="block truncate text-xs text-muted">
                    {[state.machines.find((one) => one.id === agent.machineId)?.name, agent.cwd, agent.mode === "worktree" && "works in a copy"].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {!agent.online && <span className="text-2xs text-faint">offline</span>}
                {(rights.restore || state.machines.some((one) => one.id === agent.machineId && one.mine)) && <MaxRuns agent={agent} />}
              </li>
            ))}
          </ul>
        )}
        {rights.write &&
          (state.agents.length === 0 && !state.machines.some((one) => one.mine) ? (
            <Button size="sm" className="mt-2" onClick={() => setAdding(true)}>Add a machine</Button>
          ) : (
            <Button size="sm" className="mt-2" onClick={ui.newAgent}>New agent</Button>
          ))}
        {adding && <MachineDialog onClose={() => setAdding(false)} />}
      </Section>
      {rights.restore && archived.length > 0 && (
        <Section title="Archived agents">
          <ul className="divide-y divide-edge rounded-lg border border-edge">
            {archived.map((agent) => (
              <Archived key={agent.id} agent={agent} onDone={() => void Promise.all([load(), store.refreshAgents()])} />
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

/** An agent comes back only onto a machine of the person bringing it. */
function Archived({ agent, onDone }: { agent: Agent; onDone: () => void }): ReactNode {
  const { store, state } = useApp();
  const mine = state.machines.filter((machine) => machine.mine);
  const [machineId, setMachineId] = useState(() => (mine.some((one) => one.id === agent.machineId) ? agent.machineId : (mine[0]?.id ?? "")));
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
      <AgentAvatar agent={agent} size={28} dim />
      <span className="min-w-0 flex-1 basis-32 truncate text-sm">{agent.name}</span>
      {mine.length === 0 ? (
        <span className="text-xs text-muted">Restoring needs a machine of yours.</span>
      ) : (
        <span className="ml-auto flex flex-wrap items-center gap-1">
          <Dropdown
            variant="chip"
            label="Machine"
            align="right"
            items={mine.map((one) => ({ value: one.id, label: one.name }))}
            value={machineId}
            onChange={setMachineId}
            trigger={<span className="text-xs">{mine.find((one) => one.id === machineId)?.name}</span>}
          />
          <Button size="sm" onClick={() => void store.act((w) => store.client.restoreAgent(w, agent.id, machineId)).then(onDone)}>
            <Icon as={ArchiveRestore} size={13} />
            Restore
          </Button>
        </span>
      )}
    </li>
  );
}

const RUN_LIMITS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 50];

/** How many of its runs may be at work at once. */
function MaxRuns({ agent }: { agent: Agent }): ReactNode {
  const { store } = useApp();
  const held = agent.maxRuns ?? 6;
  const offered = RUN_LIMITS.includes(held) ? RUN_LIMITS : [...RUN_LIMITS, held].sort((a, b) => a - b);
  return (
    <Dropdown
      variant="chip"
      label={`Runs at once of ${agent.name}`}
      align="right"
      items={offered.map((one) => ({ value: String(one), label: `${one} at once` }))}
      value={String(held)}
      onChange={(next) =>
        void store.act((w) => store.client.setMaxRuns(w, agent.id, Number(next))).then((done) => {
          if (done) void store.refreshAgents();
        })
      }
      trigger={<span className="text-xs">{held} at once</span>}
    />
  );
}
