import { ArchiveRestore } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Dropdown, Icon } from "../../ui/bits";
import { useApp } from "../context";
import { ownedBy, usableMachines } from "./new/steps";
import type { Agent } from "../types";

export function Restore({ agent, onDone }: { agent: Agent; onDone: () => void }): ReactNode {
  const { store, state } = useApp();
  const usable = usableMachines(state.machines);
  const [machineId, setMachineId] = useState(() => (usable.some((one) => one.id === agent.machineId) ? agent.machineId : (usable[0]?.id ?? "")));
  if (usable.length === 0) return <span className="text-xs text-muted">Restoring needs a machine you may use.</span>;
  return (
    <span className="flex flex-wrap items-center gap-1">
      <Dropdown
        variant="chip"
        label="Machine to restore onto"
        align="right"
        items={usable.map((one) => ({ value: one.id, label: [one.name, ownedBy(one)].filter(Boolean).join(" · ") }))}
        value={machineId}
        onChange={setMachineId}
        trigger={<span className="text-xs">{usable.find((one) => one.id === machineId)?.name}</span>}
      />
      <Button
        size="sm"
        onClick={() =>
          void store.act(async (w) => store.agentSaid(await store.client.restoreAgent(w, agent.id, machineId))).then(onDone)
        }
      >
        <Icon as={ArchiveRestore} size={13} />
        Restore
      </Button>
    </span>
  );
}
