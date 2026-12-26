import { useState, type ReactNode } from "react";
import { Button, Empty } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Field } from "../../ui/kit/Field";
import { AccessPick, AREA, ModelFields, WhereFields, WhoFields } from "../agents/AgentFields";
import { accessOf, createInput, EMPTY_FIELDS, fieldsProblem, type AccessChoice, type Copy, type Fields } from "../agents/model";
import { useApp } from "../context";
import { Modal } from "../parts";
import { go, href } from "../route";
import type { Agent } from "../types";

/** A new agent, or a copy of one: an ordinary create either way. */
export function NewAgent({ onClose, on, from, image, onMade }: { onClose: () => void; on?: string; from?: Copy; image?: () => Promise<Blob>; onMade?: (made: Agent) => void }): ReactNode {
  const { store, state } = useApp();
  const mine = state.machines.filter((machine) => machine.mine);
  const first = mine.find((one) => one.id === on) ?? mine[0];
  const [fields, setFields] = useState<Fields>(() => from?.fields ?? { ...EMPTY_FIELDS, machineId: first?.id ?? "", harness: first?.harnesses[0]?.id ?? "" });
  const [who, setWho] = useState<{ choice: AccessChoice; people: string[] }>({ choice: "me", people: [] });
  const [busy, setBusy] = useState(false);
  const change = (patch: Partial<Fields>): void => setFields((held) => ({ ...held, ...patch }));
  const access = accessOf(who.choice, who.people);
  const problem = fieldsProblem(fields);
  const ready = problem === null && access !== null && !busy;

  const create = async (): Promise<void> => {
    if (!ready || access === null) return;
    setBusy(true);
    const made = await store.createAgent(createInput(fields, access, from?.args));
    if (made === null) return setBusy(false);
    if (image !== undefined && fields.emoji === "") await store.act(async (w) => store.client.agent.putAvatar(w, made.id, await image()));
    onClose();
    onMade?.(made);
  };

  return (
    <Modal title={from === undefined ? "New agent" : "Duplicate agent"} onClose={onClose} footer={<Button tone="primary" disabled={!ready} onClick={() => void create()}>Create agent</Button>}>
      {mine.length === 0 ? (
        <Empty
          action={
            <Button
              onClick={() => {
                onClose();
                go(href.section("team"));
              }}
            >
              Add a machine
            </Button>
          }
        >
          No machine of yours is connected. Add one on the Team page, then add an agent to it.
        </Empty>
      ) : (
        <div className="flex flex-col gap-3">
          {from !== undefined && (
            <p className="text-xs text-muted">The environment is not copied.{from.argsLeft && " Arguments with hidden values are left out."}</p>
          )}
          <WhoFields fields={fields} may onChange={change} autoFocus />
          <WhereFields fields={fields} may onChange={change} />
          <Field label="Instructions">
            {({ id }) => <textarea {...VERBATIM_FIELD} id={id} maxLength={16_000} rows={4} value={fields.instructions} onChange={(event) => change({ instructions: event.target.value })} className={AREA} />}
          </Field>
          <ModelFields fields={fields} may onChange={change} />
          <AccessPick choice={who.choice} people={who.people} onChange={(choice, people) => setWho({ choice, people })} />
          {problem !== null && fields.name !== "" && <p className="text-xs text-muted">{problem}</p>}
        </div>
      )}
    </Modal>
  );
}
