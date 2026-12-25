import { useState, type ReactNode } from "react";
import { Button, Dropdown, FIELD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Field } from "../../ui/kit/Field";
import { useApp } from "../context";
import { Modal } from "../parts";

export function NewAgent({ onClose }: { onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const mine = state.machines.filter((machine) => machine.mine);
  const [name, setName] = useState("");
  const [machineId, setMachineId] = useState(mine[0]?.id ?? "");
  const [harness, setHarness] = useState(mine[0]?.harnesses[0]?.id ?? "");
  const [cwd, setCwd] = useState("");
  const [instructions, setInstructions] = useState("");
  const machine = mine.find((one) => one.id === machineId);
  const ready = name.trim() !== "" && machine !== undefined && harness !== "" && cwd.trim() !== "";

  const create = async (): Promise<void> => {
    if (!ready) return;
    const made = await store.createAgent({ name: name.trim(), machineId, harness, cwd: cwd.trim(), ...(instructions !== "" && { instructions }) });
    if (made !== null) onClose();
  };

  return (
    <Modal title="New agent" onClose={onClose} footer={<Button tone="primary" disabled={!ready} onClick={() => void create()}>Create agent</Button>}>
      {mine.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted">No machine of yours is connected. Connect one, then add an agent to it.</p>
      ) : (
        <div className="flex flex-col gap-3">
          <Field label="Name">{({ id }) => <input id={id} autoFocus value={name} onChange={(event) => setName(event.target.value)} className={`${FIELD} w-full`} />}</Field>
          <Field label="Machine">
            {({ id, labelledBy }) => (
              <Dropdown
                id={id}
                labelledBy={labelledBy}
                items={mine.map((one) => ({ value: one.id, label: one.name, description: one.online ? null : "Offline" }))}
                value={machineId}
                onChange={(next) => {
                  setMachineId(next);
                  setHarness(mine.find((one) => one.id === next)?.harnesses[0]?.id ?? "");
                }}
                trigger={machine?.name ?? "Choose"}
              />
            )}
          </Field>
          <Field label="Runtime">
            {({ id, labelledBy }) => (
              <Dropdown
                id={id}
                labelledBy={labelledBy}
                items={(machine?.harnesses ?? []).map((one) => ({ value: one.id, label: one.name }))}
                value={harness}
                onChange={setHarness}
                trigger={machine?.harnesses.find((one) => one.id === harness)?.name ?? "Choose"}
              />
            )}
          </Field>
          <Field label="Folder on that machine">
            {({ id }) => <input id={id} {...VERBATIM_FIELD} value={cwd} onChange={(event) => setCwd(event.target.value)} className={`${FIELD} w-full font-mono`} />}
          </Field>
          <Field label="Instructions">
            {({ id }) => (
              <textarea
                {...VERBATIM_FIELD}
                id={id}
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
                className="h-24 w-full resize-none rounded-md border border-edge-strong bg-surface p-3 text-sm outline-none"
              />
            )}
          </Field>
        </div>
      )}
    </Modal>
  );
}
