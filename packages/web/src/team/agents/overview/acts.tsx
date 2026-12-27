import { Text } from "@reemoat/ui";
import { Archive } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, DangerButton } from "../../../ui/bits";
import { useApp } from "../../context";
import { Modal } from "../../parts";
import { go, href } from "../../route";
import type { Agent, AgentDetail } from "../../types";

/** Archiving is asked once more, in words that say what it does to the runs. */
export function ArchiveDialog({ agent, onSaved, onClose }: { agent: Agent; onSaved: (agent: AgentDetail) => void; onClose: () => void }): ReactNode {
  const { store } = useApp();
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={`Archive ${agent.name}?`}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" tone="ghost" onClick={onClose}>Cancel</Button>
          <DangerButton
            icon={Archive}
            size="sm"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void store.act(async (w) => onSaved(await store.client.agent.archive(w, agent.id))).then((done) => (done ? onClose() : setBusy(false)));
            }}
          >
            Archive
          </DangerButton>
        </>
      }
    >
      <Text as="p">Its unfinished runs are cancelled. You can restore it later.</Text>
    </Modal>
  );
}

let moving: string | null = null;
const heard = new Set<() => void>();

/** The agent whose machine field is wanted under the finger; the page puts it there once the settings are drawn. */
export const movingNow = (): string | null => moving;
export const hearMoving = (listener: () => void): (() => void) => (heard.add(listener), () => void heard.delete(listener));
export function doneMoving(): void {
  moving = null;
}

export function moveToAnotherMachine(agentId: string): void {
  moving = agentId;
  go(href.agentSection(agentId, "settings"));
  heard.forEach((listener) => listener());
}
