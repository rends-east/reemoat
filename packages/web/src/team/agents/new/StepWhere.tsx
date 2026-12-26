import { Check, ChevronDown, ChevronRight, Plus } from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Dot, Dropdown, Icon, LINK } from "../../../ui/bits";
import { AgentGlyph } from "../../../ui/AgentIcons";
import { isBuiltinAgentId } from "../../../wire";
import { day } from "../../parts";
import { MachineDialog } from "../../people/Machines";
import { href } from "../../route";
import type { FolderMode, Machine } from "../../types";
import { FOLDER_MODES } from "../AgentFields";
import { FolderField } from "../FolderField";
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
  const several = mine.length > 1;
  return (
    <>
      <div className="mb-8">
        <div className="divide-y divide-edge rounded-lg border border-edge bg-surface">
          {mine.map((machine, at) => {
            const open = machine.id === fields.machineId;
            const head = (
              <>
                <Dot tone={machine.online ? "on" : "off"} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{machine.name}</span>
                  <span className="block truncate text-xs text-muted">{lineOf(machine)}</span>
                </span>
                {several && <Icon as={open ? ChevronDown : ChevronRight} size={15} className="text-faint" />}
              </>
            );
            return (
              <div key={machine.id}>
                {several ? (
                  <button type="button" aria-expanded={open} onClick={() => onMachine(machine)} className={`tap flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-raised ${at === 0 ? "rounded-t-lg" : ""}`}>
                    {head}
                  </button>
                ) : (
                  <div className="flex min-h-14 items-center gap-3 px-4 py-2.5">{head}</div>
                )}
                {open && <Runtimes machine={machine} harness={fields.harness} invalid={problems.runtime !== undefined} onPick={onRuntime} />}
              </div>
            );
          })}
          <button type="button" onClick={() => setAdding(true)} className="tap flex min-h-14 w-full items-center gap-3 rounded-b-lg px-4 py-2.5 text-left text-sm font-medium hover:bg-raised">
            <Icon as={Plus} size={15} className="text-muted" />
            Add a machine
          </button>
        </div>
        {problems.runtime !== undefined && (
          <p role="alert" className="mt-2 text-xs text-danger">
            {problems.runtime}
          </p>
        )}
      </div>
      <div className="mb-8 divide-y divide-edge rounded-lg border border-edge bg-surface">
        <div className="px-4 py-3">
          <FolderField machineId={fields.machineId} value={fields.cwd} onChange={onFolder} may error={problems.folder ?? null} />
        </div>
        <Dropdown
          variant="row"
          title="Where it works"
          items={FOLDER_MODES.map((one) => ({ value: one.value, label: one.name, description: one.about }))}
          value={fields.mode}
          onChange={onMode}
          trigger={FOLDER_MODES.find((one) => one.value === fields.mode)?.name ?? ""}
        />
      </div>
      {adding && <MachineDialog onClose={() => setAdding(false)} onAgent={onAdded} />}
    </>
  );
}

function Runtimes({ machine, harness, invalid, onPick }: { machine: Machine; harness: string; invalid: boolean; onPick: (harness: string) => void }): ReactNode {
  const list = machine.harnesses;
  const checked = list.some((one) => one.id === harness);
  const walk = (event: KeyboardEvent<HTMLElement>, at: number): void => {
    const to = event.key === "ArrowDown" || event.key === "ArrowRight" ? at + 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? at - 1 : event.key === "Home" ? 0 : event.key === "End" ? list.length - 1 : null;
    if (to === null) return;
    event.preventDefault();
    const next = list[(to + list.length) % list.length];
    if (next === undefined) return;
    onPick(next.id);
    event.currentTarget.parentElement?.querySelectorAll<HTMLElement>("[role=radio]")[(to + list.length) % list.length]?.focus();
  };
  return (
    <div className="border-t border-edge bg-raised/40 px-2 py-1.5">
      {list.length === 0 ? (
        <p role="radiogroup" aria-label={`Runtime on ${machine.name}`} aria-invalid={invalid} tabIndex={-1} className="px-2 py-2 text-sm text-muted">
          No runtime is installed on this machine yet.{" "}
          <a href={href.machine(machine.id)} className={LINK}>
            Set one up
          </a>
        </p>
      ) : (
        <div role="radiogroup" aria-label={`Runtime on ${machine.name}`} aria-invalid={invalid} tabIndex={-1} className="flex flex-col">
          {list.map((one, at) => {
            const on = one.id === harness;
            return (
              <button
                key={one.id}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on || (!checked && at === 0) ? 0 : -1}
                onClick={() => onPick(one.id)}
                onKeyDown={(event) => walk(event, at)}
                className="tap flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm hover:bg-raised"
              >
                <span className="flex w-5 shrink-0 justify-center">
                  <RuntimeMark id={one.id} name={one.name} />
                </span>
                <span className="min-w-0 flex-1 truncate">{one.name}</span>
                <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${on ? "bg-brand text-on-brand" : "border border-edge-strong"}`}>
                  {on && <Icon as={Check} size={12} />}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {!machine.online && <p className="px-3 pt-1 pb-1.5 text-xs text-muted">It starts when the machine is back.</p>}
    </div>
  );
}
