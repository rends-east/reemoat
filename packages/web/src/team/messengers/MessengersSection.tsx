import { FormGroup, FormRow, Section, Stack, Text } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { Skeleton } from "../../ui/bits";
import { Retry } from "../automation/Fields";
import { useApp } from "../context";
import { SettingsBody } from "../settings/kit";
import { rightsOf } from "../roles";
import { BotCard } from "./BotCard";
import { ConnectDialog, type Preset } from "./ConnectDialog";
import { useMessengers } from "./hooks";
import { kindName, mayConnect, takesKeys } from "./model";
import type { Agent } from "../types";

/** Settings "Messaging": one row a platform, with the bots on it. */
export function MessagingPage(): ReactNode {
  const { state } = useApp();
  const { data, failed, reload } = useMessengers();
  const [connecting, setConnecting] = useState<Preset | null>(null);
  const administers = rightsOf(state.workspace?.role).settings;
  return (
    <SettingsBody title="Messaging" note="Write to an agent from a messenger. Each member links their own account, and what they write there runs as theirs.">
      {data === null ? (
        failed === null ? <Skeleton rows={3} /> : <Retry onRetry={reload}>{failed}</Retry>
      ) : (
        <>
          {!data.configured && <p role="status" className="mb-3 text-xs text-danger">This server has no key to keep secrets under, so no bot can be connected. Its administrator sets REEMOAT_TEAM_SECRET_KEY.</p>}
          <Stack gap="xl">
            {data.kinds.map(({ kind }) => {
              const bots = data.bots.filter((one) => one.kind === kind && (one.status !== "revoked" || one.may.remove));
              const may = data.configured && state.agents.some((one) => !one.archived && mayConnect(kind, administers, one.owner?.id === state.me?.id));
              return (
                <Section key={kind} title={kindName(kind)}>
                  {bots.map((bot) => (
                    <BotCard key={bot.id} bot={bot} links={data.links} showAgent onKeys={takesKeys(bot.kind, bot.status, data.kinds) ? () => setConnecting({ agentId: bot.agentId, kind: bot.kind }) : null} onChanged={reload} />
                  ))}
                  {(may || bots.length === 0) && (
                    <FormGroup>
                      {bots.length === 0 && <FormRow label={<Text tone="muted">Disconnected.</Text>} />}
                      {may && <FormRow kind="act" label={bots.length === 0 ? `Connect ${kindName(kind)}` : "Connect another bot"} onPress={() => setConnecting({ kind })} />}
                    </FormGroup>
                  )}
                </Section>
              );
            })}
          </Stack>
          {connecting !== null && <ConnectDialog data={data} preset={connecting} onClose={() => setConnecting(null)} onChanged={reload} />}
        </>
      )}
    </SettingsBody>
  );
}

/** Every bot of the workspace, or one agent's. */
export function MessengerList({ agent }: { agent?: Agent }): ReactNode {
  const { state } = useApp();
  const { data, failed, reload } = useMessengers();
  const [connecting, setConnecting] = useState<Preset | null>(null);
  const administers = rightsOf(state.workspace?.role).settings;

  if (data === null) return failed === null ? <Skeleton rows={3} /> : <Retry onRetry={reload}>{failed}</Retry>;
  // A disconnected bot is of use only to whoever may connect it again.
  const bots = data.bots.filter((one) => (agent === undefined || one.agentId === agent.id) && (one.status !== "revoked" || one.may.remove));
  const mayAdd = (agent === undefined ? state.agents : [agent]).some((one) => !one.archived && data.kinds.some((kind) => mayConnect(kind.kind, administers, one.owner?.id === state.me?.id)));
  const kinds = [...new Set(bots.map((one) => one.kind))].sort();

  return (
    <Stack gap="m">
      <Text role="small" tone="muted" as="p">
        Write to {agent === undefined ? "an agent" : agent.name} from a messenger. Each member links their own account, and what they write there runs as theirs.
      </Text>
      {!data.configured && <Text role="small" tone="danger" as="p">This server has no key to keep secrets under, so no bot can be connected. Its administrator sets REEMOAT_TEAM_SECRET_KEY.</Text>}
      {kinds.map((kind) => (
        <Stack key={kind} gap="s">
          <Text role="heading">{kindName(kind)}</Text>
          {bots
            .filter((one) => one.kind === kind)
            .map((bot) => (
              <BotCard key={bot.id} bot={bot} links={data.links} showAgent={agent === undefined} onKeys={takesKeys(bot.kind, bot.status, data.kinds) ? () => setConnecting({ agentId: bot.agentId, kind: bot.kind }) : null} onChanged={reload} />
            ))}
        </Stack>
      ))}
      {(bots.length === 0 || (data.configured && mayAdd)) && (
        <FormGroup>
          {bots.length === 0 && <FormRow label={<Text tone="muted">Nothing is connected yet.</Text>} />}
          {data.configured && mayAdd && <FormRow kind="act" label="Connect a bot" onPress={() => setConnecting(agent === undefined ? {} : { agentId: agent.id })} />}
        </FormGroup>
      )}
      {connecting !== null && <ConnectDialog data={data} preset={connecting} onClose={() => setConnecting(null)} onChanged={reload} />}
    </Stack>
  );
}
