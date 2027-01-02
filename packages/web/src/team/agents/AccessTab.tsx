import { Button as KitButton, Foot, Text, UndoAct } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { formReset } from "../parts";
import { useApp } from "../context";
import type { AgentDetail } from "../types";
import { AccessPick, choicesFor } from "./AccessPick";
import { accessChoice, accessOf, accessWords, mayOf, refusedPeople, type AccessChoice } from "./model";

export function AccessTab({ agent, onSaved }: { agent: AgentDetail; onSaved: (agent: AgentDetail) => void }): ReactNode {
  const { store, state } = useApp();
  const [edited, setEdited] = useState<{ choice: AccessChoice; people: string[] } | null>(null);
  const [refused, setRefused] = useState<readonly string[]>([]);
  const saved = accessChoice(agent.access);
  if (!mayOf(agent).access) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm">{accessWords(agent.access, state.members)}</p>
        <p className="text-xs text-muted">Only the owner changes who may start it.</p>
      </div>
    );
  }
  const held = edited ?? saved;
  const access = accessOf(held.choice, held.people);
  const machine = state.machines.find((one) => one.id === agent.machineId);
  const where = machine?.name ?? "the machine";
  const lacking = { machine: where, ids: [...(agent.lacking ?? []), ...refused] };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (access === null) return;
        void store.act(async (w) => {
          try {
            onSaved(await store.client.agent.patch(w, agent.id, { access }));
          } catch (cause) {
            const people = ApiError.isApiError(cause) ? refusedPeople(cause) : null;
            if (people === null) throw cause;
            return setRefused(people);
          }
          setRefused([]);
          setEdited(null);
        });
      }}
      className="flex flex-col gap-4"
    >
      <AccessPick title="Who may start it" names={choicesFor(machine)} lacking={lacking} choice={held.choice} people={held.people} onChange={(choice, people) => setEdited({ choice, people })} />
      {held.choice === "people" && held.people.some((id) => refused.includes(id)) && <Text role="small" tone="danger" as="p">{`Not saved: ${where} is not open to everybody you chose.`}</Text>}
      {edited !== null && JSON.stringify(access) !== JSON.stringify(accessOf(saved.choice, saved.people)) && (
        <>
          <Foot>
            <KitButton wide kind="finish" type="submit" disabled={access === null}>Save</KitButton>
          </Foot>
          <UndoAct onPress={() => (setEdited(null), formReset(() => setEdited(edited)))} />
        </>
      )}
    </form>
  );
}
