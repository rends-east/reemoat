import { ArchiveRestore } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Dropdown, Icon } from "../../ui/bits";
import { useApp } from "../context";
import type { Agent } from "../types";

/** An agent comes back only onto a machine of the person bringing it. */
export function Restore({ agent, onDone }: { agent: Agent; onDone: () => void }): ReactNode {
  const { store, state } = useApp();
  const mine = state.machines.filter((machine) => machine.mine);
  const [machineId, setMachineId] = useState(() => (mine.some((one) => one.id === agent.machineId) ? agent.machineId : (mine[0]?.id ?? "")));
  if (mine.length === 0) return <span className="text-xs text-muted">Restoring needs a machine of yours.</span>;
  return (
    <span className="flex flex-wrap items-center gap-1">
      <Dropdown
        variant="chip"
        label="Machine to restore onto"
        align="right"
        items={mine.map((one) => ({ value: one.id, label: one.name }))}
        value={machineId}
        onChange={setMachineId}
        trigger={<span className="text-xs">{mine.find((one) => one.id === machineId)?.name}</span>}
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
