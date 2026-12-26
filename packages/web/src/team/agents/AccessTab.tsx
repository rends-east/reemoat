import { useState, type ReactNode } from "react";
import { Button } from "../../ui/bits";
import { useApp } from "../context";
import type { AgentDetail } from "../types";
import { AccessPick } from "./AgentFields";
import { accessChoice, accessOf, accessWords, mayOf, type AccessChoice } from "./model";

export function AccessTab({ agent, onSaved }: { agent: AgentDetail; onSaved: (agent: AgentDetail) => void }): ReactNode {
  const { store, state } = useApp();
  const [edited, setEdited] = useState<{ choice: AccessChoice; people: string[] } | null>(null);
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
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (access === null) return;
        void store.act(async (w) => {
          onSaved(await store.client.agent.patch(w, agent.id, { access }));
          setEdited(null);
        });
      }}
      className="flex flex-col items-start gap-3"
    >
      <AccessPick choice={held.choice} people={held.people} onChange={(choice, people) => setEdited({ choice, people })} />
      {edited !== null && JSON.stringify(access) !== JSON.stringify(accessOf(saved.choice, saved.people)) && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" type="submit" tone="primary" disabled={access === null}>Save</Button>
          <Button size="sm" tone="ghost" onClick={() => setEdited(null)}>Discard changes</Button>
        </div>
      )}
    </form>
  );
}
