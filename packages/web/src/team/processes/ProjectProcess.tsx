import { FormRow, Link, Text } from "@reemoat/ui";
import type { TeamProcessPlan } from "@reemoat/protocol";
import { useContext, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { QuietPick } from "../../ui/kit/QuietPick";
import { useApp } from "../context";
import { go, href } from "../route";
import { CardProps, PropRow } from "../task/PropRow";
import { liveStatuses } from "../statuses";
import type { Project } from "../types";
import { useStatusName } from "./hooks";
import { MappingDialog } from "./MappingDialog";
import { copySources, DEFAULT, processOf, refusalText, unchangedStep, type Mapping } from "./model";

/** A project's process: shown, and chosen by who may, with where its tasks go. */
export function ProjectProcess({ project }: { project: Project }): ReactNode {
  const { store, state } = useApp();
  const name = useStatusName();
  const [asking, setAsking] = useState<{ processId: string; plan: TeamProcessPlan; copy: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const card = useContext(CardProps);
  const held = processOf(state.processes, project.processId);
  const role = state.workspace?.role;
  const may = role === "owner" || role === "admin" || (role === "member" && project.leadType === "person" && project.leadId === state.me?.id);
  if (held === undefined) {
    const wait = <Text tone="muted">{state.processesFailed ? "Did not load" : "Loading…"}</Text>;
    return card ? <PropRow name="Process">{wait}</PropRow> : wait;
  }
  const processes = state.processes!;

  const sources = may ? copySources(processes, state.projects, project.id) : [];
  const apply = async (processId: string, copy: boolean, mapping?: Mapping): Promise<string | null> => {
    try {
      await store.client.processes.choose(state.workspace!.id, project.id, processId === DEFAULT ? null : processId, mapping);
      if (copy) {
        const { status, step } = unchangedStep(processes.find((one) => one.id === processId)!);
        await store.client.processes.copyFor(state.workspace!.id, processId, status, step, project.id);
      }
      await Promise.all([store.refreshPeople(), store.refreshTasks(), store.loadProcesses()]);
      setAsking(null);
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
    if (processId === held.id) return;
    setError(null);
    setBusy(true);
    try {
      const plan = await store.client.processes.planChoose(state.workspace!.id, project.id, processId === DEFAULT ? null : processId);
      if (plan.required.length > 0) setAsking({ processId, plan, copy });
      else setError(await apply(processId, copy));
    } catch (cause) {
      setError(refusalText(cause, name));
    }
    setBusy(false);
  };
  const target = processes.find((one) => one.id === asking?.processId);

  const pick = may ? (
    <QuietPick
      label={`Process of ${project.name}`}
      items={processes.map((one) => ({ value: one.id, label: one.name }))}
      value={held.id}
      disabled={busy}
      onChange={(next) => void choose(next)}
      trigger={<span className="truncate">{held.name}</span>}
    />
  ) : (
    <span className="flex min-h-9 items-center truncate [@media(pointer:coarse)]:min-h-11">{held.name}</span>
  );
  const copy =
    sources.length > 0 ? (
      <QuietPick
        label="Copy from another project"
        items={sources.map((one) => ({ value: one.project.id, label: one.project.name, description: one.process.name }))}
        value={null}
        disabled={busy}
        onChange={(from) => void choose(sources.find((one) => one.project.id === from)!.process.id, true)}
        {...(card ? { legacyClass: "-mx-2" } : {})}
        trigger={<span className={card ? "font-semibold" : "text-xs text-muted"}>Copy from another project</span>}
      />
    ) : null;
  const dialog =
    asking !== null && target !== undefined ? (
      <MappingDialog
        plan={asking.plan}
        into={target.steps.flatMap((step) => liveStatuses(state.statuses).filter((one) => one.key === step.status))}
        onClose={() => setAsking(null)}
        onApply={(mapping) => apply(asking.processId, asking.copy, mapping)}
      />
    ) : null;
  if (card) {
    return (
      <>
        <PropRow name="Process">{pick}</PropRow>
        {copy !== null && <FormRow label={copy} />}
        <FormRow kind="act" label="See its steps" onPress={() => go(href.process(held.id))} />
        {error !== null && <FormRow label={<span role="alert" className="text-danger">{error}</span>} />}
        {dialog}
      </>
    );
  }
  return (
    <span className="flex flex-col items-start">
      {pick}
      {copy}
      <Link href={href.process(held.id)}>See its steps</Link>
      {error !== null && <span role="alert" className="text-xs text-danger">{error}</span>}
      {dialog}
    </span>
  );
}
