import { useState, type ReactNode } from "react";
import { Button, Dropdown, Empty, FIELD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Field } from "../../ui/kit/Field";
import { useApp } from "../context";
import { Modal } from "../parts";
import { go, href } from "../route";
import type { FolderMode } from "../types";

const FOLDER_MODES: { value: FolderMode; name: string; about: string }[] = [
  { value: "in_place", name: "In the folder itself", about: "One run at a time, on your files as they are; nothing is committed or switched for you." },
  { value: "worktree", name: "In a copy of it", about: "Your folder is left as it is, and the work comes back as a branch." },
];

export function NewAgent({ onClose, on }: { onClose: () => void; on?: string }): ReactNode {
  const { store, state } = useApp();
  const mine = state.machines.filter((machine) => machine.mine);
  const [name, setName] = useState("");
  const first = mine.find((one) => one.id === on) ?? mine[0];
  const [machineId, setMachineId] = useState(first?.id ?? "");
  const [harness, setHarness] = useState(first?.harnesses[0]?.id ?? "");
  const [cwd, setCwd] = useState("");
  const [instructions, setInstructions] = useState("");
  const [mode, setMode] = useState<FolderMode>("in_place");
  const machine = mine.find((one) => one.id === machineId);
  const ready = name.trim() !== "" && machine !== undefined && harness !== "" && cwd.trim() !== "";

  const create = async (): Promise<void> => {
    if (!ready) return;
    const made = await store.createAgent({ name: name.trim(), machineId, harness, cwd: cwd.trim(), ...(instructions !== "" && { instructions }), mode });
    if (made !== null) onClose();
  };

  return (
    <Modal title="New agent" onClose={onClose} footer={<Button tone="primary" disabled={!ready} onClick={() => void create()}>Create agent</Button>}>
      {mine.length === 0 ? (
        <Empty
          action={
            <Button
              onClick={() => {
                onClose();
                go(href.section("team"));
              }}
            >
              Add a machine
            </Button>
          }
        >
          No machine of yours is connected. Add one on the Team page, then add an agent to it.
        </Empty>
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
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-xs font-medium">Where it works</legend>
            {FOLDER_MODES.map((one) => (
              <label key={one.value} className="flex min-h-9 items-start gap-2 text-sm">
                <input type="radio" name="folder-mode" className="mt-1 accent-brand" checked={mode === one.value} onChange={() => setMode(one.value)} />
                <span>
                  {one.name}
                  <span className="block text-xs text-muted">{one.about}</span>
                </span>
              </label>
            ))}
          </fieldset>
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
