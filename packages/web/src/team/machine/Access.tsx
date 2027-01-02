import { Button, Confirm, Foot, Form, FormGroup, FormRow, Section, Stack, Text, UndoAct } from "@reemoat/ui";
import type { TeamMachineAccess, TeamMachineDependents } from "@reemoat/protocol";
import { useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { AccessPick } from "../agents/AccessPick";
import type { AccessChoice } from "../agents/model";
import { useApp } from "../context";
import { formReset } from "../parts";
import { accessBody, choiceOf, widens } from "./accessModel";

interface Edited {
  choice: AccessChoice;
  people: string[];
}

export function MachineAccess({ id, name, access }: { id: string; name: string; access: TeamMachineAccess }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [edited, setEdited] = useState<Edited | null>(null);
  const [opening, setOpening] = useState<TeamMachineAccess | null>(null);
  const [closing, setClosing] = useState<{ body: TeamMachineAccess; on: TeamMachineDependents } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saved = choiceOf(access);
  const held = edited ?? saved;
  const body = accessBody(held.choice, held.people);
  const dirty = edited !== null && JSON.stringify(body) !== JSON.stringify(accessBody(saved.choice, saved.people));

  const put = async (next: TeamMachineAccess, agents?: string[]): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await store.client.machineAccess(w, id, { ...next, ...(agents !== undefined && { confirm: true, agents }) });
      await store.refreshMachines();
      setEdited(null);
      setClosing(null);
      void store.refreshAgents();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else if (ApiError.isApiError(cause) && cause.code === "machine_has_dependents") setClosing({ body: next, on: cause.detail as TeamMachineDependents });
      else {
        setClosing(null);
        setError(errorText(cause));
      }
    }
    setBusy(false);
  };
  const save = (): void => {
    if (body === null || busy) return;
    if (widens(access, body)) setOpening(body);
    else void put(body);
  };

  return (
    <Section title="Access">
      <Form onSubmit={save}>
        <Stack gap="s">
          <AccessPick
            choice={held.choice}
            people={held.people}
            onChange={(choice, people) => (setError(null), setEdited({ choice, people }))}
            listed="People who may use it"
            names={[
              { value: "me", name: "Only me" },
              { value: "everyone", name: `Everybody in ${state.workspace?.name ?? "this workspace"}` },
              { value: "people", name: "Chosen people" },
            ]}
          />
          {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
          {dirty && (
            <>
              <Foot>
                <Button wide kind="finish" type="submit" busy={busy} disabled={body === null}>Save</Button>
              </Foot>
              <UndoAct onPress={() => (setEdited(null), setError(null), formReset(() => setEdited(edited)))} />
            </>
          )}
        </Stack>
      </Form>
      {opening !== null && (
        <Confirm
          title={`Open ${name} to others?`}
          confirm="Open"
          onClose={() => setOpening(null)}
          onConfirm={() => {
            setOpening(null);
            void put(opening);
          }}
        >
          <Text as="p" wrap>Their agents will work on this computer as you: your files, your git and the accounts signed in on it.</Text>
        </Confirm>
      )}
      {closing !== null && (
        <Confirm title={`Close access to ${name}?`} confirm="Close access" danger busy={busy} onClose={() => setClosing(null)} onConfirm={() => void put(closing.body, closing.on.agents.map((one) => one.id))}>
          <Stack gap="s">
            <FormGroup>
              {closing.on.agents.map((one) => (
                <FormRow key={one.id} label={one.name} value={one.ownerName} />
              ))}
            </FormGroup>
            <Text as="p" wrap>Their running work stops. Their agents stay and wait for another machine.</Text>
          </Stack>
        </Confirm>
      )}
    </Section>
  );
}
