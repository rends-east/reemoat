import type { TeamProcessPlan } from "@reemoat/protocol";
import { useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Dropdown } from "../../ui/bits";
import { useApp } from "../context";
import { href } from "../route";
import { liveStatuses } from "../statuses";
import type { Project } from "../types";
import { useStatusName } from "./hooks";
import { MappingDialog } from "./MappingDialog";
import { DEFAULT, processOf, refusalText, type Mapping } from "./model";

/** A project's process: shown, and chosen by who may, with where its tasks go. */
export function ProjectProcess({ project }: { project: Project }): ReactNode {
  const { store, state } = useApp();
  const name = useStatusName();
  const [asking, setAsking] = useState<{ processId: string; plan: TeamProcessPlan } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const held = processOf(state.processes, project.processId);
  const role = state.workspace?.role;
  const may = role === "owner" || role === "admin" || (role === "member" && project.leadType === "person" && project.leadId === state.me?.id);
  if (held === undefined) return <span className="text-muted">{state.processesFailed ? "Did not load" : "Loading…"}</span>;
  const processes = state.processes!;

  const apply = async (processId: string, mapping?: Mapping): Promise<string | null> => {
    try {
      await store.client.processes.choose(state.workspace!.id, project.id, processId === DEFAULT ? null : processId, mapping);
      await Promise.all([store.refreshPeople(), store.refreshTasks(), store.loadProcesses()]);
      setAsking(null);
      return null;
    } catch (cause) {
      const plan = ApiError.isApiError(cause) && cause.code === "mapping_required" ? (cause.detail as { plan?: TeamProcessPlan } | null)?.plan : undefined;
      if (plan !== undefined && mapping === undefined) {
        setAsking({ processId, plan });
        return null;
      }
      return refusalText(cause, name);
    }
  };
  const choose = async (processId: string): Promise<void> => {
    if (processId === held.id) return;
    setError(null);
    setBusy(true);
    try {
      const plan = await store.client.processes.planChoose(state.workspace!.id, project.id, processId === DEFAULT ? null : processId);
      if (plan.required.length > 0) setAsking({ processId, plan });
      else setError(await apply(processId));
    } catch (cause) {
      setError(refusalText(cause, name));
    }
    setBusy(false);
  };
  const target = processes.find((one) => one.id === asking?.processId);

  return (
    <span className="flex flex-col items-start gap-0.5">
      {may ? (
        <Dropdown
          label={`Process of ${project.name}`}
          items={processes.map((one) => ({ value: one.id, label: one.name }))}
          value={held.id}
          disabled={busy}
          onChange={(next) => void choose(next)}
          trigger={<span className="truncate">{held.name}</span>}
        />
      ) : (
        <span className="truncate">{held.name}</span>
      )}
      <a href={href.process(held.id)} className="text-2xs text-muted underline underline-offset-2 hover:text-fg">See its steps</a>
      {error !== null && <span role="alert" className="text-xs text-danger">{error}</span>}
      {asking !== null && target !== undefined && (
        <MappingDialog
          plan={asking.plan}
          into={target.steps.flatMap((step) => liveStatuses(state.statuses).filter((one) => one.key === step.status))}
          onClose={() => setAsking(null)}
          onApply={(mapping) => apply(asking.processId, mapping)}
        />
      )}
    </span>
  );
}
