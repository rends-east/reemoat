import { useState, type ReactNode } from "react";
import { Button, Empty } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { CHECKBOX, Field, FIELD_LABEL } from "../../ui/kit/Field";
import { AccessPick, AREA, ModelFields, WhereFields, WhoFields } from "../agents/AgentFields";
import { useExtras } from "../agents/extras";
import { accessOf, createInput, EMPTY_FIELDS, fieldsProblem, type AccessChoice, type Copy, type Fields } from "../agents/model";
import { useApp } from "../context";
import { Modal } from "../parts";
import { go, href } from "../route";
import type { Agent } from "../types";

/** A new agent, or a copy of one: an ordinary create either way. */
export function NewAgent({ onClose, on, from, source, image, onMade }: { onClose: () => void; on?: string; from?: Copy; source?: string; image?: () => Promise<Blob>; onMade?: (made: Agent) => void }): ReactNode {
  const { store, state } = useApp();
  const mine = state.machines.filter((machine) => machine.mine);
  const first = mine.find((one) => one.id === on) ?? mine[0];
  const [fields, setFields] = useState<Fields>(() => from?.fields ?? { ...EMPTY_FIELDS, machineId: first?.id ?? "", harness: first?.harnesses[0]?.id ?? "" });
  const [who, setWho] = useState<{ choice: AccessChoice; people: string[] }>({ choice: "me", people: [] });
  const [busy, setBusy] = useState(false);
  const extras = useExtras(source);
  const [approved, setApproved] = useState<string[]>([]);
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
    for (const one of extras) if (!one.asks || approved.includes(one.key)) await store.act((w) => one.give(w, made.id));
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
          {extras.some((one) => !one.asks) && (
            <p className="text-xs text-muted wrap-anywhere">Comes along: {extras.filter((one) => !one.asks).map((one) => one.name).join(", ")}.</p>
          )}
          {extras.some((one) => one.asks) && (
            <fieldset>
              <legend className={FIELD_LABEL}>Not approved yet: tick to approve and give it</legend>
              {extras.filter((one) => one.asks).map((one) => (
                <label key={one.key} className="flex min-h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className={CHECKBOX}
                    checked={approved.includes(one.key)}
                    onChange={(event) => setApproved((held) => (event.target.checked ? [...held, one.key] : held.filter((key) => key !== one.key)))}
                  />
                  <span className="min-w-0 wrap-anywhere">{one.name}</span>
                </label>
              ))}
            </fieldset>
          )}
          <AccessPick choice={who.choice} people={who.people} onChange={(choice, people) => setWho({ choice, people })} />
          {problem !== null && fields.name !== "" && <p className="text-xs text-muted">{problem}</p>}
        </div>
      )}
    </Modal>
  );
}
