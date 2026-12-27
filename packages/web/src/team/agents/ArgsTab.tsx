import { Button as KitButton, Foot, FootActs, Form, FormGroup, FormRow, Grow, Inline, Input, Stack, Text } from "@reemoat/ui";
import { X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { IconButton } from "../../ui/bits";
import { useApp } from "../context";
import type { AgentDetail } from "../types";
import { masked, mayOf, shownArgs, WHY_OWNER } from "./model";

export function ArgsTab({ agent, onSaved }: { agent: AgentDetail; onSaved: (agent: AgentDetail) => void }): ReactNode {
  const { store } = useApp();
  const may = mayOf(agent).secrets;
  const saved = agent.args ?? [];
  const [edited, setEdited] = useState<string[] | null>(null);
  const args = edited ?? saved;

  if (!may) {
    // Masked again here, so that nothing held by this page is ever drawn as it is for who may not read it.
    const shown = shownArgs(saved);
    return (
      <Stack gap="s">
        <FormGroup note={WHY_OWNER}>
          {shown.length === 0 ? <FormRow label="No arguments." /> : shown.map((one, at) => <FormRow key={at} label={<span className="font-mono wrap-anywhere">{one}</span>} />)}
        </FormGroup>
        {masked(shown) && <Text role="small" tone="muted" as="p">**** stands for a value that is hidden, and is not the argument itself.</Text>}
      </Stack>
    );
  }
  return (
    <Form
      onSubmit={() => {
        void store.act(async (w) => {
          onSaved(await store.client.agent.patch(w, agent.id, { args }));
          setEdited(null);
        });
      }}
    >
      <Stack gap="s">
        <FormGroup note="Added to the command of its runtime, one argument a line.">
          {args.map((one, at) => (
            <FormRow
              key={at}
              whole
              label={`Argument ${at + 1}`}
              field={
                <Inline gap="xs">
                  <Grow><Input bare verbatim mono autoComplete="off" label={`Argument ${at + 1}`} maxLength={4096} value={one} onChange={(next) => setEdited(args.map((held, i) => (i === at ? next : held)))} /></Grow>
                  <IconButton icon={X} label={`Remove argument ${at + 1}`} size="sm" onClick={() => setEdited(args.filter((_, i) => i !== at))} />
                </Inline>
              }
            />
          ))}
          {args.length === 0 && <FormRow label="No arguments." />}
          {args.length < 64 && <FormRow kind="act" label="Add an argument" onPress={() => setEdited([...args, ""])} />}
        </FormGroup>
        {edited !== null && JSON.stringify(edited) !== JSON.stringify(saved) && (
          <>
            <Foot>
              <KitButton wide kind="finish" type="submit">Save</KitButton>
            </Foot>
            <FootActs cancel={{ label: "Discard", onPress: () => setEdited(null) }} />
          </>
        )}
      </Stack>
    </Form>
  );
}
