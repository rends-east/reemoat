import { useState, type ReactNode } from "react";
import { FormGroup, FormRow, QuietPick, Stack } from "@reemoat/ui";
import { AgentGlyph } from "../../../ui/AgentIcons";
import { isBuiltinAgentId } from "../../../wire";
import { day } from "../../parts";
import { MachineDialog } from "../../people/Machines";
import { go, href } from "../../route";
import type { FolderMode, Machine } from "../../types";
import { FOLDER_MODES } from "../AgentFields";
import { FolderRows } from "../FolderField";
import type { Fields } from "../model";
import { runtimesWord, type WhereProblems } from "./steps";

export function RuntimeMark({ id, name, size = 18 }: { id: string; name: string; size?: number }): ReactNode {
  if (isBuiltinAgentId(id)) return <AgentGlyph agent={id} size={size} />;
  return (
    <span style={{ width: size, height: size }} className="inline-flex items-center justify-center rounded-full bg-raised text-2xs font-semibold text-fg">
      {name[0]?.toUpperCase() ?? "?"}
    </span>
  );
}

const lineOf = (machine: Machine): string =>
  [machine.online ? "Online" : machine.offlineSince != null ? `Offline since ${day(machine.offlineSince)}` : "Offline", runtimesWord(machine.harnesses.length)].join(" · ");

const ADD = "\u0000add";

export function StepWhere({
  fields,
  mine,
  problems,
  onMachine,
  onRuntime,
  onFolder,
  onMode,
  onAdded,
}: {
  fields: Fields;
  mine: readonly Machine[];
  problems: WhereProblems;
  onMachine: (machine: Machine) => void;
  onRuntime: (harness: string) => void;
  onFolder: (path: string) => void;
  onMode: (mode: FolderMode) => void;
  onAdded: (machineId: string) => void;
}): ReactNode {
  const [adding, setAdding] = useState(false);
  const machine = mine.find((one) => one.id === fields.machineId);
  const runtime = machine?.harnesses.find((one) => one.id === fields.harness);
  const mode = FOLDER_MODES.find((one) => one.value === fields.mode);
  return (
    <Stack gap="s">
      <FormGroup note={[machine !== undefined ? lineOf(machine) : "", machine?.online === false ? "It starts when the machine is back." : ""].filter((one) => one !== "").join(". ") || undefined}>
        <FormRow label="Machine">
          <QuietPick
            label="Machine"
            value={fields.machineId}
            items={[...mine.map((one) => ({ value: one.id, label: one.name, description: lineOf(one) })), { value: ADD, label: "Add a machine…" }]}
            onChange={(next) => {
              if (next === ADD) return setAdding(true);
              const picked = mine.find((one) => one.id === next);
              if (picked !== undefined) onMachine(picked);
            }}
            look="words"
            align="right"
            trigger={<span>{machine?.name ?? "Choose"}</span>}
          />
        </FormRow>
        {machine !== undefined && machine.harnesses.length === 0 ? (
          <>
            <FormRow label="Runtime" error={problems.runtime ?? "No runtime is installed on this machine yet."} />
            <FormRow kind="act" label="Set one up" onPress={() => go(href.machine(machine.id))} />
          </>
        ) : (
          <FormRow label="Runtime" {...(problems.runtime !== undefined && { error: problems.runtime })}>
            <QuietPick
              label="Runtime"
              value={fields.harness === "" ? null : fields.harness}
              items={(machine?.harnesses ?? []).map((one) => ({ value: one.id, label: one.name }))}
              onChange={onRuntime}
              look="words"
              align="right"
              trigger={<span className="flex items-center gap-2">{runtime !== undefined && <RuntimeMark id={runtime.id} name={runtime.name} size={16} />}{runtime?.name ?? "Choose"}</span>}
            />
          </FormRow>
        )}
      </FormGroup>
      <FormGroup note={mode?.about}>
        <FolderRows machineId={fields.machineId} value={fields.cwd} onChange={onFolder} may {...(problems.folder !== undefined && { error: problems.folder })} />
        <FormRow label="Where it works">
          <QuietPick label="Where it works" value={fields.mode} items={FOLDER_MODES.map((one) => ({ value: one.value, label: one.name, description: one.about }))} onChange={onMode} look="words" align="right" trigger={<span>{mode?.name ?? ""}</span>} />
        </FormRow>
      </FormGroup>
      {adding && <MachineDialog onClose={() => setAdding(false)} onAgent={onAdded} />}
    </Stack>
  );
}
