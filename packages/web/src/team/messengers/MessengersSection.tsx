import { Button, FormGroup, FormRow, List, ListRow, Section, Stack, Text } from "@reemoat/ui";
import type { ReactNode } from "react";
import { Empty, Skeleton } from "../../ui/bits";
import { Retry } from "../automation/Fields";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { SettingsBody } from "../settings/kit";
import { SubPage } from "../settings/SubPage";
import type { Agent } from "../types";
import { BotCard, BotRow } from "./BotCard";
import { ConnectPage, Way } from "./ConnectDialog";
import { useMessengers, type MessengersRead } from "./hooks";
import { botAddress, kindName, mayConnect } from "./model";

const UNKEYED = "This server has no key to keep secrets under, so no bot can be connected. Its administrator sets REEMOAT_TEAM_SECRET_KEY.";

/** Settings "Messaging": one card a platform, one row a bot. */
export function MessagingPage(): ReactNode {
  const { state } = useApp();
  const { data, failed, reload } = useMessengers();
  const administers = rightsOf(state.workspace?.role).settings;
  const agentOf = (id: string): string => state.agents.find((one) => one.id === id)?.name ?? "Agent";
  return (
    <SettingsBody title="Messaging">
      {data === null ? (
        failed === null ? <Skeleton rows={3} /> : <Retry onRetry={reload}>{failed}</Retry>
      ) : (
        <>
          {!data.configured && <Text role="small" tone="danger" as="p">{UNKEYED}</Text>}
          <Stack gap="l">
            {data.kinds.map(({ kind }) => {
              const bots = data.bots.filter((one) => one.kind === kind && (one.status !== "revoked" || one.may.remove));
              const allowed = data.configured ? state.agents.filter((one) => !one.archived && mayConnect(kind, administers, one.owner?.id === state.me?.id)) : [];
              const free = allowed.some((one) => !data.bots.some((bot) => bot.agentId === one.id && bot.kind === kind && bot.status === "active"));
              const connect = (): void => go(href.setting("messaging", `connect-${kind}`));
              if (bots.length === 0) {
                return (
                  <List key={kind} label={kindName(kind)}>
                    <ListRow title={kindName(kind)}>
                      {free ? <Button size="sm" kind="secondary" flush="end" onClick={connect}>Connect</Button> : data.configured && allowed.length === 0 ? <Text tone="muted">An admin connects it</Text> : null}
                    </ListRow>
                  </List>
                );
              }
              return (
                <Section key={kind} title={kindName(kind)}>
                  <List label={kindName(kind)}>
                    {bots.map((bot) => <BotRow key={bot.id} bot={bot} under={agentOf(bot.agentId)} />)}
                    {free && <FormRow kind="act" label="Connect another bot" onPress={connect} />}
                  </List>
                </Section>
              );
            })}
          </Stack>
        </>
      )}
    </SettingsBody>
  );
}

/** A bot's own page, its new keys, and connecting. */
export function MessagingSub({ tab, sub }: { tab: string; sub: string | undefined }): ReactNode {
  const read = useMessengers();
  const back = href.setting("messaging");
  const connecting = /^connect(?:-([a-z]+))?$/.exec(tab);
  if (connecting !== null) {
    const kind = connecting[1] ?? null;
    return (
      <SubPage title={kind === null ? "Connect a bot" : `Connect ${kindName(kind)}`} back={back} name="Messaging">
        <Read read={read}>{(data) => <ConnectPage data={data} kind={kind} agentId={sub} onChanged={read.reload} />}</Read>
      </SubPage>
    );
  }
  const bot = read.data?.bots.find((one) => one.id === tab);
  const keys = sub === "keys";
  const title = bot === undefined ? "Bot" : keys ? `New keys for ${botAddress(bot)}` : botAddress(bot);
  return (
    <SubPage title={title} back={keys ? href.setting("messaging", tab) : back} name={keys && bot !== undefined ? botAddress(bot) : "Messaging"}>
      <Read read={read}>
        {(data) => {
          if (bot === undefined) return <Empty>There is no such bot.</Empty>;
          if (!keys) return <BotCard bot={bot} links={data.links} kinds={data.kinds} onChanged={read.reload} />;
          const offer = data.kinds.find((one) => one.kind === bot.kind);
          if (offer === undefined || !bot.may.remove) return <Empty>You may not change this bot's keys.</Empty>;
          return <Way agentId={bot.agentId} offer={offer} replace={bot.status === "active"} onChanged={read.reload} />;
        }}
      </Read>
    </SubPage>
  );
}

function Read({ read, children }: { read: MessengersRead; children: (data: NonNullable<MessengersRead["data"]>) => ReactNode }): ReactNode {
  if (read.data === null) return read.failed === null ? <Skeleton rows={3} /> : <Retry onRetry={read.reload}>{read.failed}</Retry>;
  return children(read.data);
}

/** One agent's bots, on the agent's own page. */
export function MessengerList({ agent }: { agent: Agent }): ReactNode {
  const { state } = useApp();
  const { data, failed, reload } = useMessengers();
  const administers = rightsOf(state.workspace?.role).settings;

  if (data === null) return failed === null ? <Skeleton rows={3} /> : <Retry onRetry={reload}>{failed}</Retry>;
  // A disconnected bot is of use only to whoever may connect it again.
  const bots = data.bots.filter((one) => one.agentId === agent.id && (one.status !== "revoked" || one.may.remove));
  const mayAdd = !agent.archived && data.kinds.some((kind) => mayConnect(kind.kind, administers, agent.owner?.id === state.me?.id) && !bots.some((bot) => bot.kind === kind.kind && bot.status === "active"));

  return (
    <Stack gap="s">
      {!data.configured && <Text role="small" tone="danger" as="p">{UNKEYED}</Text>}
      {(bots.length > 0 || (data.configured && mayAdd)) ? (
        <List label="Messengers">
          {bots.map((bot) => <BotRow key={bot.id} bot={bot} under={kindName(bot.kind)} />)}
          {data.configured && mayAdd && <FormRow kind="act" label="Connect a bot" onPress={() => go(href.setting("messaging", `connect/${agent.id}`))} />}
        </List>
      ) : (
        <FormGroup>
          <FormRow label={<Text tone="muted">Nothing is connected yet.</Text>} />
        </FormGroup>
      )}
    </Stack>
  );
}
