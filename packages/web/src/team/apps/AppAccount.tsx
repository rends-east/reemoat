import { ChevronLeft, ArrowLeft, RotateCw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Empty, Confirm, Button as KitButton, FormGroup, FormRow, Inline, List, ListRow, QuietPick, RowActions, Section, Stack, Switch, Text } from "@reemoat/ui";
import { Button, IconButton, Skeleton } from "../../ui/bits";
import { touchedWords, useTouched } from "../agents/touched";
import { useApp } from "../context";
import { day, PageBody } from "../parts";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { AppCallList } from "./AppCallList";
import { useSignIn } from "./useSignIn";
import { isStaff, useAct, useAppsHeld } from "./hooks";
import { APP_CLASSES, type Account, type AppCall } from "./types";
import { CLASS_NAME, NO_CONTENTS, STATE_WORDS } from "./words";

const PAGE = 50;

export function AppAccountPage({ serverId, accountId }: { serverId: string; accountId: string }): ReactNode {
  const { state } = useApp();
  const { held, failed, load } = useAppsHeld();
  const app = held?.apps.find((one) => one.id === serverId);
  const account = held?.accounts.find((one) => one.id === accountId && one.serverId === serverId);
  const back = <IconButton icon={ChevronLeft} label="The app" size="nav" onClick={() => go(href.app(serverId))} />;
  const whose = account?.scope === "team" ? "the team's account" : "my account";
  return (
    <>
      <PageHeader title={<span className="truncate">{app === undefined ? "Account" : `${app.name}: ${whose}`}</span>} back={back} />
      <PageBody>
        {held === null ? (
          failed === null ? <Skeleton rows={4} /> : <Empty page act={{ icon: RotateCw, label: "Try again", onPress: () => void load(), fill: true }}>{failed}</Empty>
        ) : app === undefined || account === undefined || (account.scope === "team" && !isStaff(state.workspace?.role)) ? (
          <Empty page act={{ icon: ArrowLeft, label: "Go to apps", onPress: () => go(href.page("team", "apps")), fill: true }}>This is not here</Empty>
        ) : (
          <Body key={account.id} name={app.name} account={account} reload={load} />
        )}
      </PageBody>
    </>
  );
}

function Body({ name, account, reload }: { name: string; account: Account; reload: () => Promise<void> }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const api = store.client.apps;
  const { busy, error, act } = useAct();
  const { signIn, asks } = useSignIn(api, w);
  const [armed, setArmed] = useState(false);
  const touched = useTouched(armed, async (of, agentId) =>
    (account.agents ?? []).includes(agentId) || (await store.client.apps.links(of, agentId)).some((one) => one.enabled && one.serverId === account.serverId && one.scope === account.scope),
  );
  const change = (work: () => Promise<unknown>): void => void act(work).then(reload);
  const allowed = account.agents ?? [];
  const others = state.agents.filter((one) => one.archived !== true && one.owner !== undefined && one.owner.id !== state.me?.id && !allowed.includes(one.id));
  const agentName = (id: string): string => state.agents.find((one) => one.id === id)?.name ?? "An agent";

  return (
    <>
      {asks}
      <Stack gap="s">
        <Text tone={account.state === "expired" ? "danger" : "fg"} as="p">
          {STATE_WORDS[account.state]}
          {account.state === "active" && ` since ${day(account.connectedAt)}`}
        </Text>
        {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
        {account.state !== "active" && (
          <List>
            <FormRow kind="act" label="Sign in again" onPress={busy ? undefined : () => void act(() => signIn(account.serverId, account.scope))} />
          </List>
        )}
      </Stack>
      <Section title="What agents may do">
        <List>
          {APP_CLASSES.map((one) => {
            const on = account.rules?.[one] !== "block";
            return (
              <ListRow key={one} title={CLASS_NAME[one]}>
                <Switch label={`Allow: ${CLASS_NAME[one]}`} on={on} disabled={busy} onChange={() => change(() => api.rules(w, account.id, { [one]: on ? "block" : "allow" }))} />
              </ListRow>
            );
          })}
        </List>
      </Section>
      {account.scope === "personal" && (
        <Section title="Agents on other people's machines">
          <FormGroup note="Agents on your own machines need no leave. These may use this account in runs you start.">
            {allowed.length === 0 && <FormRow label={<span className="text-muted">None.</span>} />}
            {allowed.map((id) => (
              <ListRow
                key={id}
                title={agentName(id)}
                menu={<RowActions label={`Actions for ${agentName(id)}`} items={[{ kind: "act", label: "Take back", danger: true, onPick: () => change(() => api.allow(w, account.id, id, false)) }]} />}
              />
            ))}
            {others.length > 0 && (
              <FormRow label="Allow an agent">
                <QuietPick look="words" align="right" label="Allow an agent" items={others.map((one) => ({ value: one.id, label: `${one.name} (${one.owner!.name}'s)` }))} value={null} onChange={(id) => change(() => api.allow(w, account.id, id, true))} trigger={<span>Choose</span>} />
              </FormRow>
            )}
          </FormGroup>
        </Section>
      )}
      <Calls accountId={account.id} />
      {account.state !== "revoked" && (
        <Inline justify="end">
          <KitButton size="sm" kind="danger" onClick={() => setArmed(true)}>Disconnect</KitButton>
        </Inline>
      )}
      {armed && (
        <Confirm title={`Disconnect from ${name}?`} confirm="Disconnect" danger onClose={() => setArmed(false)} onConfirm={() => (setArmed(false), change(() => api.disconnect(w, account.id)))}>
          <Text as="p">No agent can use it from then on.</Text>
          {touchedWords(touched) !== null && <Text tone="muted" as="p">{touchedWords(touched)}</Text>}
        </Confirm>
      )}
    </>
  );
}

function Calls({ accountId }: { accountId: string }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [calls, setCalls] = useState<AppCall[] | null>(null);
  const [more, setMore] = useState(false);
  const { busy, error, act } = useAct();
  const read = (offset: number): void =>
    void act(async () => {
      const page = await store.client.apps.calls(w, accountId, PAGE, offset);
      setCalls((held) => (offset === 0 ? page : [...(held ?? []), ...page]));
      setMore(page.length === PAGE);
    });
  useEffect(() => read(0), [store, w, accountId]);
  return (
    <Section title="Calls" note={NO_CONTENTS}>
      <Stack gap="s">
        {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
        {calls === null ? (
          error === null && <Skeleton rows={3} />
        ) : calls.length === 0 ? (
          <FormGroup>
            <FormRow label={<span className="text-muted">Nothing has been called.</span>} />
          </FormGroup>
        ) : (
          <>
            <AppCallList calls={calls} />
          </>
        )}
        {more && (
          <Button size="sm" tone="ghost" disabled={busy} onClick={() => read(calls?.length ?? 0)}>Show more</Button>
        )}
      </Stack>
    </Section>
  );
}
