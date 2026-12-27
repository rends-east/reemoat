import type { ReactNode } from "react";
import { Button as KitButton, Card, FormGroup, FormRow, Scrolls, Stack, Text } from "@reemoat/ui";

export interface TeamAskOption {
  id: string;
  label: string;
  primary: boolean;
  busy: boolean;
  onPick: () => void;
}

/** The permission card of a task's feed: the question, what it is about, one main act across the card and the others as words under it at the right. */
export function TeamAsk({ title, context, options, busy, dismissLabel, dismissBusy, onDismiss }: { title: string; context: ReactNode; options: readonly TeamAskOption[]; busy: boolean; dismissLabel: string; dismissBusy: boolean; onDismiss: () => void }): ReactNode {
  const main = options.find((one) => one.primary);
  const rest = options.filter((one) => one !== main);
  const long = rest.some((one) => one.label.length > 28);
  return (
    <Card>
      <Stack gap="s">
        <Text as="p" weight={600} wrap>{title}</Text>
        <Scrolls>{context}</Scrolls>
        {main !== undefined && <KitButton wide kind="primary" busy={main.busy} disabled={busy} onClick={main.onPick}>{main.label}</KitButton>}
        {long ? (
          <FormGroup>
            {rest.map((one) => (
              <FormRow key={one.id} kind="act" label={one.label} onPress={one.onPick} />
            ))}
            <FormRow kind="act" label={dismissLabel} onPress={onDismiss} />
          </FormGroup>
        ) : (
          <div className="flex flex-wrap justify-end">
            {rest.map((one) => (
              <KitButton key={one.id} kind="quiet" busy={one.busy} disabled={busy} onClick={one.onPick}>{one.label}</KitButton>
            ))}
            <KitButton kind="quiet" busy={dismissBusy} disabled={busy} onClick={onDismiss}>{dismissLabel}</KitButton>
          </div>
        )}
      </Stack>
    </Card>
  );
}
