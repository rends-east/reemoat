import { Play } from "lucide-react";
import { useCallback, useState, type ReactNode } from "react";
import { Button, Icon } from "../../ui/bits";
import type { TaskPatch } from "../api";
import { Modal } from "../parts";
import type { TeamStore } from "../store";
import { startWords } from "../squads/words";
import type { Task } from "../types";

/** Does the change, starting what it starts unless told not to. */
export type Make = (start: boolean) => void;

/** A change that would start a run is asked about, and may be made without starting one. */
export function useStartAsk(store: TeamStore): { change: (task: Task, patch: TaskPatch, make?: Make) => void; dialog: ReactNode } {
  const [asking, setAsking] = useState<{ task: Task; make: Make; agentId: string; squadId: string | null } | null>(null);
  const change = useCallback(
    (task: Task, patch: TaskPatch, own?: Make): void => {
      const w = store.get().workspace?.id;
      if (w === undefined) return;
      const make: Make = own ?? ((start) => void store.patchTask(task.id, { ...patch, ...(!start && { start }) }));
      // Only a change of status or agent can start anybody.
      if (patch.status === undefined && patch.agentId === undefined && patch.squadId === undefined) return make(true);
      const asked = { taskId: task.id, ...(patch.status !== undefined && { status: patch.status }), ...(patch.agentId !== undefined && { agentId: patch.agentId }), ...(patch.squadId !== undefined && { squadId: patch.squadId }) };
      const squadId = patch.squadId ?? (patch.agentId === undefined && patch.personId == null ? (task.squadId ?? null) : null);
      void store.client.previewStarts(w, [asked]).then(
        ([start]) => {
          if (start === undefined) make(true);
          else setAsking({ task, make, agentId: start.agentId, squadId });
        },
        // The change itself says why it is refused.
        () => make(true),
      );
    },
    [store],
  );
  const agent = store.get().agents.find((one) => one.id === asking?.agentId);
  const squad = store.get().squads.find((one) => one.id === asking?.squadId);
  const make = (start: boolean): void => {
    if (asking === null) return;
    setAsking(null);
    asking.make(start);
  };
  const dialog =
    asking === null ? null : (
      <Modal
        title="Start a run?"
        onClose={() => setAsking(null)}
        footer={
          <>
            <Button onClick={() => setAsking(null)}>Cancel</Button>
            <Button onClick={() => make(false)}>Without starting</Button>
            <Button tone="primary" onClick={() => make(true)}>
              <Icon as={Play} size={14} />
              Start
            </Button>
          </>
        }
      >
        {squad === undefined ? (
          <p className="text-sm">
            {agent?.name ?? "The agent"} will start working on <strong>{asking.task.title}</strong>.
          </p>
        ) : (
          <p className="text-sm">
            {startWords(agent?.name ?? "The leader", squad.name)} The task is <strong>{asking.task.title}</strong>.
          </p>
        )}
        {agent?.online === false && <p className="mt-2 text-sm text-muted">Its machine is offline, so the run waits in the queue.</p>}
      </Modal>
    );
  return { change, dialog };
}
