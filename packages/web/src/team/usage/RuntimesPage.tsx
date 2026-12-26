import { useEffect, type ReactNode } from "react";
import { Dot } from "../../ui/bits";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { rightsOf } from "../roles";
import { href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import type { Machine } from "../types";
import { useAnalytics } from "./hooks";
import { tokenWords } from "./model";

export function RuntimesPage(): ReactNode {
  const { store, state } = useApp();
  useEffect(() => void store.refreshMachines(), [store, state.workspace?.id]);
  return (
    <>
      <PageHeader title="Runtimes" />
      <PageBody>
        {state.machines.length === 0 ? (
          <p className="text-sm text-muted">No machine is connected to this workspace.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {state.machines.map((machine) => (
              <Row key={machine.id} machine={machine} />
            ))}
          </ul>
        )}
      </PageBody>
    </>
  );
}

function Row({ machine }: { machine: Machine }): ReactNode {
  const { state } = useApp();
  const role = state.workspace?.role;
  const measured = machine.mine || rightsOf(role).people;
  const agents = state.agents.filter((one) => one.machineId === machine.id && one.archived !== true).length;
  return (
    <li className="rounded-lg border border-edge p-3">
      <h2 className="flex min-w-0 items-center gap-2 text-sm font-medium">
        <Dot tone={machine.online ? "on" : "off"} />
        {machine.mine ? (
          <a href={href.machine(machine.id)} className="min-w-0 truncate underline decoration-edge-strong underline-offset-2">{machine.name}</a>
        ) : (
          <span className="min-w-0 truncate">{machine.name}</span>
        )}
      </h2>
      <p className="mt-1 text-xs text-muted wrap-anywhere">
        {[machine.online ? "Online" : "Offline", machine.mine ? "yours" : (machine.ownerName ?? "owner not known"), `${agents} ${agents === 1 ? "agent" : "agents"}`].join(" · ")}
      </p>
      <p className="text-xs text-muted wrap-anywhere">{machine.harnesses.length === 0 ? "No runtime is offered." : `Offers ${machine.harnesses.map((one) => one.name).join(", ")}`}</p>
      {measured && <Month machine={machine} />}
    </li>
  );
}

function Month({ machine }: { machine: Machine }): ReactNode {
  const read = useAnalytics({ days: 30, machineId: machine.id });
  const totals = read.data?.totals;
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs">
      <span className="tabular-nums">
        {totals === undefined
          ? read.failed === null
            ? "Reading 30 days…"
            : "Usage did not load."
          : `30 days: ${totals.runs} ${totals.runs === 1 ? "run" : "runs"}, ${totals.tokens === null ? "tokens not reported" : `${tokenWords(totals.tokens)} tokens`}`}
      </span>
      <a href={href.analytics(machine.id)} className="tap inline-flex min-h-9 items-center underline underline-offset-2" aria-label={`Analytics of ${machine.name}`}>
        Analytics
      </a>
    </p>
  );
}
