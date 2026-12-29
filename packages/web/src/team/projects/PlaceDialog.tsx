import { Button, Dialog, DialogBody, DialogFoot, DialogHead, Form, FormGroup, FormRow, Input, QuietPick, Stack } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { FolderRows } from "../agents/FolderField";
import { homeLike } from "../agents/model";
import type { FolderMode, Machine, PlaceBody } from "../types";

export const PLACE_MODES: { value: FolderMode; name: string }[] = [
  { value: "in_place", name: "Work in it" },
  { value: "worktree", name: "In a copy" },
];

export const placeModeName = (mode: FolderMode): string => PLACE_MODES.find((one) => one.value === mode)?.name ?? "";

export const folderName = (path: string): string => path.trim().replace(/\/+$/, "").split("/").pop() ?? "";

/** A project's folder on one of the person's own machines: which, where on it, and how it is worked in. */
export function PlaceDialog({
  machines,
  old,
  onSave,
  onClose,
}: {
  /** One's own machines that may take the folder. */
  machines: readonly Machine[];
  old: PlaceBody | null;
  /** Answers why not, or null when it is kept. */
  onSave: (body: PlaceBody) => Promise<string | null>;
  onClose: () => void;
}): ReactNode {
  const [machineId, setMachine] = useState(old?.machineId ?? machines.find((one) => one.online)?.id ?? machines[0]?.id ?? "");
  const [path, setPath] = useState(old?.path ?? "");
  const [mode, setMode] = useState<FolderMode>(old?.mode ?? "in_place");
  const [label, setLabel] = useState(old === null || old.label === folderName(old.path) ? "" : (old.label ?? ""));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const machine = machines.find((one) => one.id === machineId);
  const save = async (): Promise<void> => {
    if (busy) return;
    const clean = path.trim();
    if (clean === "") return setError("Choose a folder, or type its path on that machine.");
    if (homeLike(clean)) return setError("That is a home or system folder. Name a project's folder.");
    setBusy(true);
    setError(null);
    const why = await onSave({ machineId, path: clean, mode, label: label.trim() || folderName(clean) });
    if (why === null) return onClose();
    setBusy(false);
    setError(why);
  };
  return (
    <Dialog title={old === null ? "Add a folder" : "Edit folder"} onClose={onClose}>
      <DialogHead />
      <DialogBody>
        <Form onSubmit={() => void save()}>
          <Stack gap="s">
            <FormGroup>
              <FormRow label="Machine">
                <QuietPick
                  label="Machine"
                  value={machineId}
                  items={machines.map((one) => ({ value: one.id, label: one.name, description: one.online ? null : "Offline" }))}
                  onChange={(next) => (next !== machineId && setPath(""), setError(null), setMachine(next))}
                  trigger={<span>{machine?.name ?? "Choose"}</span>}
                  align="right" look="words"
                />
              </FormRow>
              <FolderRows machineId={machineId} value={path} onChange={(next) => (setError(null), setPath(next))} may {...(error !== null && { error })} />
              <FormRow label="Where it works">
                <QuietPick label="Where it works" value={mode} items={PLACE_MODES.map((one) => ({ value: one.value, label: one.name }))} onChange={setMode} trigger={<span>{placeModeName(mode)}</span>} align="right" look="words" />
              </FormRow>
              <FormRow label="Label" field={<Input bare verbatim label="Label" maxLength={80} placeholder={folderName(path)} value={label} onChange={setLabel} />} />
            </FormGroup>
          </Stack>
        </Form>
      </DialogBody>
      <DialogFoot>
        <Button kind="quiet" size="md" onClick={onClose}>Cancel</Button>
        <Button kind="finish" size="md" busy={busy} onClick={() => void save()}>Save</Button>
      </DialogFoot>
    </Dialog>
  );
}
