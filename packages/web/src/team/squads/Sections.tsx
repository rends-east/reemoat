import { Button, Card, Empty, Fold, FormGroup, FormRow, Inline, Section, Skeleton, Stack, Tabs, Text, TextArea, Verbatim } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { Markdown } from "../../ui/Markdown";
import { useApp } from "../context";
import type { SquadBody } from "./api";
import { useRead } from "./read";
import type { Squad } from "./types";

export function Instructions({ squad, writes, save }: { squad: Squad; writes: boolean; save: (body: SquadBody) => Promise<null | void> }): ReactNode {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async (): Promise<void> => {
    if (draft === null) return;
    setBusy(true);
    if (draft === squad.instructions || (await save({ instructions: draft })) !== null) setDraft(null);
    setBusy(false);
  };
  return (
    <Section title="Instructions" {...(writes && draft === null && { action: <Button size="sm" kind="quiet" onClick={() => setDraft(squad.instructions)}>Edit</Button> })}>
      {draft === null ? (
        <Card>{squad.instructions === "" ? <Text tone="muted">No instructions.</Text> : <Markdown text={squad.instructions} finished breaks />}</Card>
      ) : (
        <div
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            setDraft(null);
          }}
        >
          <Stack gap="xs">
            <FormGroup>
              <FormRow whole label="Instructions" field={<TextArea bare verbatim autoFocus label="Instructions" rows={6} maxLength={16_000} value={draft} onChange={setDraft} />} />
            </FormGroup>
            <Inline gap="xs" justify="end">
              <Button size="sm" kind="quiet" onClick={() => setDraft(null)}>Cancel</Button>
              <Button size="sm" busy={busy} onClick={() => void send()}>Save</Button>
            </Inline>
          </Stack>
        </div>
      )}
    </Section>
  );
}

/** The exact words each agent is given, one at a time. */
export function Briefs({ squad }: { squad: Squad }): ReactNode {
  const { store, state } = useApp();
  const briefs = useRead((w) => store.client.squads.briefs(w, squad.id), [squad.id, state.squadTick]);
  const [chosen, setChosen] = useState("");
  const list = briefs.value;
  const shown = list?.find((one) => one.agentId === chosen) ?? list?.[0];
  return (
    <Section title="What members receive">
      {list === undefined ? (
        briefs.failed === null ? <Skeleton rows={2} /> : <Empty action={<Button size="sm" onClick={briefs.again}>Retry</Button>}>They did not load.</Empty>
      ) : shown === undefined ? (
        <Card><Text tone="muted">No agent of this squad is in use.</Text></Card>
      ) : (
        <Stack gap="xs">
          <Tabs label="Whose words" value={shown.agentId} onChange={setChosen} items={list.map((one) => ({ value: one.agentId, label: state.agents.find((agent) => agent.id === one.agentId)?.name ?? "Agent" }))} />
          <Card>
            <Fold key={shown.agentId} long={shown.text.length > 900}>
              <Verbatim>{shown.text}</Verbatim>
            </Fold>
          </Card>
        </Stack>
      )}
    </Section>
  );
}
