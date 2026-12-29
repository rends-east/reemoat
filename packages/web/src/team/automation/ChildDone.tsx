import { Button, Dialog, DialogBody, DialogFoot, DialogHead, FormGroup, FormRow, Segments, SideRow, Stack, Switch, TextArea } from "@reemoat/ui";
import { ListTree } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import { useAuto } from "./hooks";
import type { ChildDone } from "./types";

const WHEN_DONE = "When subtasks are done";
const MOST = 4000;
const tooLong = (text: string): boolean => new TextEncoder().encode(text).length > MOST;

/** A task's own say, read again when its wake-ups move; null until it is read, or for a task that has no subtasks to ask about. */
export function useChildDone(taskId: string, asked: boolean): ChildDone | null {
  const { store, state } = useApp();
  const auto = useAuto();
  const w = state.workspace?.id ?? "";
  const [read, setRead] = useState<{ task: string; rule: ChildDone } | null>(null);
  const tick = auto.ticks.get(taskId);
  useEffect(() => {
    if (!asked) return;
    let live = true;
    store.client.automation.childDone(w, taskId).then(
      (rule) => live && setRead({ task: taskId, rule }),
      // The workspace's rule stands where the task's own cannot be read.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [store, w, taskId, asked, tick]);
  return read?.task === taskId ? read.rule : null;
}

type Say = "workspace" | "on" | "off";
const sayOf = (on: boolean | null): Say => (on === null ? "workspace" : on ? "on" : "off");

function InstructionDialog({ title, text, say, onSave, onClose }: { title: string; text: string; say?: Say; onSave: (text: string, say: Say) => void; onClose: () => void }): ReactNode {
  const [held, setHeld] = useState(text);
  const [chosen, setChosen] = useState<Say>(say ?? "workspace");
  return (
    <Dialog title={title} width="md" onClose={onClose}>
      <DialogHead />
      <DialogBody>
        <Stack gap="s">
          {say !== undefined && <Segments<Say> label={WHEN_DONE} fill items={[{ value: "workspace", label: "As the workspace" }, { value: "on", label: "On" }, { value: "off", label: "Off" }]} value={chosen} onChange={setChosen} />}
          <FormGroup>
            <FormRow label="Instruction" whole {...(tooLong(held) && { error: "That is over 4000 bytes." })} field={<TextArea bare verbatim rows={6} label="Instruction" placeholder="Optional" value={held} onChange={setHeld} />} />
          </FormGroup>
        </Stack>
      </DialogBody>
      <DialogFoot>
        <Button size="sm" kind="quiet" onClick={onClose}>Cancel</Button>
        <Button size="sm" kind="finish" disabled={tooLong(held)} onClick={() => onSave(held.trim(), chosen)}>Save</Button>
      </DialogFoot>
    </Dialog>
  );
}

/** The workspace's rule, over the wake-ups of every task; only staff change it. */
export function WorkspaceChildDone(): ReactNode {
  const { store, state } = useApp();
  const [editing, setEditing] = useState(false);
  const workspace = state.workspace;
  if (workspace?.childDone === undefined) return null;
  const staff = rightsOf(workspace.role).settings;
  const patch = (body: { childDone?: boolean; childDoneInstruction?: string }): void =>
    void store.act(async (w) => {
      await store.client.patchWorkspace(w, body);
      await store.rereadWorkspaces();
    });
  const instruction = workspace.childDoneInstruction ?? "";
  return (
    <FormGroup>
      <FormRow label={WHEN_DONE}>
        <Switch label="Start the parent's agent when subtasks are done" on={workspace.childDone} disabled={!staff} onChange={(childDone) => patch({ childDone })} />
      </FormRow>
      {staff ? <FormRow label="Edit instruction" {...(instruction !== "" && { value: instruction })} onPress={() => setEditing(true)} /> : instruction !== "" && <FormRow label="Instruction" value={instruction} />}
      {editing && (
        <InstructionDialog
          title={WHEN_DONE}
          text={instruction}
          onClose={() => setEditing(false)}
          onSave={(childDoneInstruction) => {
            setEditing(false);
            patch({ childDoneInstruction });
          }}
        />
      )}
    </FormGroup>
  );
}

/** The same rule for one task, where its wake-ups stand. */
export function TaskChildDone({ taskId, writes }: { taskId: string; writes: boolean }): ReactNode {
  const { store, state } = useApp();
  const rule = useChildDone(taskId, true);
  const [editing, setEditing] = useState(false);
  const workspace = state.workspace?.childDone;
  if (rule === null || workspace === undefined) return null;
  const on = rule.on ?? workspace;
  return (
    <>
      <SideRow mark={<Icon as={ListTree} size={14} />} title={WHEN_DONE} line={`${on ? "On" : "Off"}${rule.on === null ? ", as the workspace" : ""}`} {...(writes && { onPress: () => setEditing(true) })} />
      {editing && (
        <InstructionDialog
          title={WHEN_DONE}
          say={sayOf(rule.on)}
          text={rule.instruction}
          onClose={() => setEditing(false)}
          onSave={(instruction, say) => {
            setEditing(false);
            void store.act((w) => store.client.automation.setChildDone(w, taskId, { on: say === "workspace" ? null : say === "on", instruction }));
          }}
        />
      )}
    </>
  );
}
