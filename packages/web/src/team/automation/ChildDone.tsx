import { Locked, Button, Dialog, DialogBody, DialogFoot, DialogHead, FormGroup, FormRow, QuietPick, SideRow, Stack, Switch, TextArea } from "@reemoat/ui";
import { ListTree } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { useApp } from "../context";
import { MEMBERS_ONLY, ADMINS_ONLY, rightsOf } from "../roles";
import { useAuto } from "./hooks";
import type { ChildDone } from "./types";

const WHEN_DONE = "When subtasks are done";
const MOST = 4000;
const tooLong = (text: string): boolean => new TextEncoder().encode(text).length > MOST;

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
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [store, w, taskId, asked, tick]);
  return read?.task === taskId ? read.rule : null;
}

type Say = "workspace" | "on" | "off";
const SAYS: readonly { value: Say; label: string }[] = [{ value: "workspace", label: "As the workspace" }, { value: "on", label: "On" }, { value: "off", label: "Off" }];
const sayOf = (on: boolean | null): Say => (on === null ? "workspace" : on ? "on" : "off");

function InstructionDialog({ title, text, say, onSave, onClose }: { title: string; text: string; say?: Say; onSave: (text: string, say: Say) => void; onClose: () => void }): ReactNode {
  const [held, setHeld] = useState(text);
  const [chosen, setChosen] = useState<Say>(say ?? "workspace");
  const same = held.trim() === text.trim() && chosen === (say ?? "workspace");
  return (
    <Dialog title={title} width="md" onClose={onClose}>
      <DialogHead />
      <DialogBody>
        <Stack gap="s">
          <FormGroup>
            {say !== undefined && (
              <FormRow label={WHEN_DONE}>
                <QuietPick<Say> label={WHEN_DONE} value={chosen} items={SAYS} onChange={setChosen} look="words" align="right" trigger={<span>{SAYS.find((one) => one.value === chosen)?.label}</span>} />
              </FormRow>
            )}
          </FormGroup>
          <FormGroup title="Instruction">
            <FormRow label="Instruction" whole {...(tooLong(held) && { error: "That is over 4000 bytes." })} field={<TextArea bare verbatim rows={6} label="Instruction" placeholder="Optional" value={held} onChange={setHeld} />} />
          </FormGroup>
        </Stack>
      </DialogBody>
      <DialogFoot>
        <Button size="sm" kind="finish" disabled={same || tooLong(held)} onClick={() => onSave(held.trim(), chosen)}>Save</Button>
      </DialogFoot>
    </Dialog>
  );
}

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
      <FormRow label={WHEN_DONE} {...(!staff && { locked: ADMINS_ONLY })}>
        <Switch label="Start the parent's agent when subtasks are done" on={workspace.childDone} disabled={!staff} onChange={(childDone) => patch({ childDone })} />
      </FormRow>
      {staff ? <FormRow label="Edit instruction" {...(instruction !== "" && { value: instruction })} onPress={() => setEditing(true)} /> : instruction !== "" && <FormRow label="Instruction" value={instruction} locked={ADMINS_ONLY} />}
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

export function TaskChildDone({ taskId, writes }: { taskId: string; writes: boolean }): ReactNode {
  const { store, state } = useApp();
  const rule = useChildDone(taskId, true);
  const [editing, setEditing] = useState(false);
  const workspace = state.workspace?.childDone;
  if (rule === null || workspace === undefined) return null;
  const on = rule.on ?? workspace;
  return (
    <>
      <Locked words={writes ? undefined : MEMBERS_ONLY}>
        <SideRow mark={<Icon as={ListTree} size={14} />} title={WHEN_DONE} line={`${on ? "On" : "Off"}${rule.on === null ? ", as the workspace" : ""}`} {...(writes && { onPress: () => setEditing(true) })} />
      </Locked>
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
