import type { TeamProcessPlan } from "@reemoat/protocol";
import { useState, type ReactNode } from "react";
import { Button, Dropdown } from "../../ui/bits";
import { Modal, StatusMark } from "../parts";
import type { Status } from "../statuses";
import { useStatusName } from "./hooks";
import type { Mapping } from "./model";

/** Where the tasks of the statuses that go are moved; `onApply` answers the refusal in words, or null. */
export function MappingDialog({ plan, into, onApply, onClose }: { plan: TeamProcessPlan; into: readonly Status[]; onApply: (mapping: Mapping) => Promise<string | null>; onClose: () => void }): ReactNode {
  const name = useStatusName();
  const [mapping, setMapping] = useState<Mapping>(() => Object.fromEntries(plan.required.map((one) => [one.status, into.some((each) => each.key === one.suggested) ? one.suggested : "todo"])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const apply = async (): Promise<void> => {
    setBusy(true);
    const refused = await onApply(mapping);
    setBusy(false);
    setError(refused);
  };
  const items = into.map((one) => ({ value: one.key, label: one.name, adornment: <StatusMark status={one.key} /> }));
  return (
    <Modal
      title="Move the tasks"
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" tone="finish" disabled={busy} onClick={() => void apply()}>Move and save</Button>
        </>
      }
    >
      <p className="text-sm">
        {plan.affected === 1 ? "1 task is" : `${plan.affected} tasks are`} in a status that goes. Moving {plan.affected === 1 ? "it" : "them"} starts nobody.
      </p>
      <ul className="mt-3 flex flex-col gap-2">
        {plan.required.map((one) => (
          <li key={one.status} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 basis-40">
              {name(one.status)} <span className="text-muted">({one.count === 1 ? "1 task" : `${one.count} tasks`})</span>
            </span>
            <span aria-hidden="true" className="text-muted">to</span>
            <Dropdown
              variant="chip"
              label={`Where tasks in ${name(one.status)} go`}
              items={items}
              value={mapping[one.status] ?? ""}
              onChange={(to) => setMapping({ ...mapping, [one.status]: to })}
              trigger={<span>{name(mapping[one.status] ?? "")}</span>}
            />
          </li>
        ))}
      </ul>
      {error !== null && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
    </Modal>
  );
}
