import { FormGroup, FormRow, Text, ValueButton } from "@reemoat/ui";
import type { TeamProcess, TeamProcessPlan } from "@reemoat/protocol";
import { useContext, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { Modal } from "../parts";
import { liveStatuses } from "../statuses";
import type { Project } from "../types";
import { useStatusName } from "./hooks";
import { MappingDialog } from "./MappingDialog";
import { ProcessPaneContext } from "./pane";
import { copySources, DEFAULT, processOf, refusalText, unchangedStep, type Mapping } from "./model";

/** The process's name in the project's properties; a press opens its steps beside the page. */
export function ProjectProcess({ project }: { project: Project }): ReactNode {
  const { state } = useApp();
  const pane = useContext(ProcessPaneContext);
  const held = useProjectProcess(project);
  if (held === undefined) return <Text tone="muted">{state.processesFailed ? "Did not load" : "Loading…"}</Text>;
  return (
    <ValueButton label={`Process of ${project.name}: ${held.name}`} expanded={false} onPress={() => pane?.open(null)}>
      <span className="truncate">{held.name}</span>
    </ValueButton>
  );
}

/** Whether a person chooses this project's process: an owner, an admin, or the person who leads it. */
export function useChooses(project: Pick<Project, "leadType" | "leadId">): boolean {
  const { state } = useApp();
  const role = state.workspace?.role;
  return role === "owner" || role === "admin" || (role === "member" && project.leadType === "person" && project.leadId === state.me?.id);
}

export function useProjectProcess(project: Project): TeamProcess | undefined {
  const { state } = useApp();
  return processOf(state.processes, project.processId);
}

/** Switching a project's process and copying another's, with the windows each needs. */
export function useSwitching(project: Project): { switching: () => void; copying: () => void; sources: ReturnType<typeof copySources<Project>>; node: ReactNode } {
  const { store, state } = useApp();
  const name = useStatusName();
  const may = useChooses(project);
  const [asking, setAsking] = useState<{ processId: string; plan: TeamProcessPlan; copy: boolean } | null>(null);
  const [window_, setWindow] = useState<"switch" | "copy" | null>(null);
  const held = processOf(state.processes, project.processId);
  const processes = state.processes ?? [];
  const sources = may ? copySources(processes, state.projects, project.id) : [];
  const read = (): Promise<unknown> => Promise.all([store.refreshPeople(), store.refreshTasks(), store.loadProcesses()]);
  const idOf = (processId: string): string | null => (processId === DEFAULT ? null : processId);
  const says = (processId: string, before: string | null): void => {
    const to = processes.find((one) => one.id === processId)?.name ?? "that process";
    toast("ok", `${project.name} now uses ${to}`, before === null ? undefined : {
      label: "Undo",
      onPress: () => void store.client.processes.choose(state.workspace!.id, project.id, idOf(before)).then(read, (cause) => toast("error", refusalText(cause, name))),
    });
  };
  const apply = async (processId: string, copy: boolean, mapping?: Mapping): Promise<string | null> => {
    const before = held?.id ?? DEFAULT;
    try {
      await store.client.processes.choose(state.workspace!.id, project.id, idOf(processId), mapping);
      if (copy) {
        const { status, step } = unchangedStep(processes.find((one) => one.id === processId)!);
        await store.client.processes.copyFor(state.workspace!.id, processId, status, step, project.id);
      }
      await read();
      setAsking(null);
      // What was moved by hand is not moved back by one press.
      if (!copy) says(processId, mapping === undefined ? before : null);
      else toast("ok", `${project.name} has its own copy`);
      return null;
    } catch (cause) {
      const plan = ApiError.isApiError(cause) && cause.code === "mapping_required" ? (cause.detail as { plan?: TeamProcessPlan } | null)?.plan : undefined;
      if (plan !== undefined && mapping === undefined) {
        setAsking({ processId, plan, copy });
        return null;
      }
      return refusalText(cause, name);
    }
  };
  const choose = async (processId: string, copy = false): Promise<void> => {
    if (processId === held?.id) return;
    try {
      const plan = await store.client.processes.planChoose(state.workspace!.id, project.id, idOf(processId));
      if (plan.required.length > 0) return setAsking({ processId, plan, copy });
      const refused = await apply(processId, copy);
      if (refused !== null) toast("error", refused);
    } catch (cause) {
      toast("error", refusalText(cause, name));
    }
  };
  const target = processes.find((one) => one.id === asking?.processId);
  const pick = (processId: string, copy: boolean): void => {
    setWindow(null);
    void choose(processId, copy);
  };

  return {
    switching: () => setWindow("switch"),
    copying: () => setWindow("copy"),
    sources,
    node: (
      <>
        {window_ === "switch" && (
          <Modal title="Switch process" onClose={() => setWindow(null)}>
            <FormGroup>
              {processes.map((one) => (
                <FormRow key={one.id} kind="choose" chosen={one.id === held?.id} label={one.name} value={`${one.steps.length} steps`} marker={false} onPress={() => pick(one.id, false)} />
              ))}
            </FormGroup>
          </Modal>
        )}
        {window_ === "copy" && (
          <Modal title="Copy from another project" onClose={() => setWindow(null)}>
            <FormGroup>
              {sources.map((one) => (
                <FormRow key={one.project.id} marker={false} label={one.project.name} value={one.process.name} onPress={() => pick(one.process.id, true)} />
              ))}
            </FormGroup>
          </Modal>
        )}
        {asking !== null && target !== undefined && (
          <MappingDialog
            plan={asking.plan}
            into={target.steps.flatMap((step) => liveStatuses(state.statuses).filter((one) => one.key === step.status))}
            onClose={() => setAsking(null)}
            onApply={(mapping) => apply(asking.processId, asking.copy, mapping)}
          />
        )}
      </>
    ),
  };
}
