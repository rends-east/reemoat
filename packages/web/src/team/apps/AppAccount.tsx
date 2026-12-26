import { ChevronLeft, Unplug, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button, DangerButton, Dropdown, Empty, IconButton, Skeleton, SwitchKnob, TwoStep } from "../../ui/bits";
import { touchedWords, useTouched } from "../agents/touched";
import { useApp } from "../context";
import { day, PageBody } from "../parts";
import { Section } from "../people/TeamPage";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { AppCallList } from "./AppCallList";
import { connect } from "./connect";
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
          failed === null ? <Skeleton rows={4} /> : <Empty failed action={<Button size="sm" onClick={() => void load()}>Retry</Button>}>{failed}</Empty>
        ) : app === undefined || account === undefined || (account.scope === "team" && !isStaff(state.workspace?.role)) ? (
          <Empty>This is not here.</Empty>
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
      <p className={`text-sm ${account.state === "expired" ? "text-danger" : ""}`}>
        {STATE_WORDS[account.state]}
        {account.state === "active" && ` since ${day(account.connectedAt)}`}
      </p>
      {error !== null && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
      {account.state !== "active" && (
        <div className="mt-2">
          <Button size="sm" tone="primary" disabled={busy} onClick={() => void act(() => connect(api, w, account.serverId, account.scope))}>Sign in again</Button>
        </div>
      )}
      <Section title="What agents may do">
        <ul className="divide-y divide-edge rounded-lg border border-edge">
          {APP_CLASSES.map((one) => {
            const on = account.rules?.[one] !== "block";
            return (
              <li key={one} className="flex items-center gap-2 px-3 py-1">
                <span className="min-w-0 flex-1 text-sm">{CLASS_NAME[one]}</span>
                <span className={`text-xs ${on ? "text-muted" : "text-danger"}`}>{on ? "Allowed" : "Blocked"}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={`Allow: ${CLASS_NAME[one]}`}
                  disabled={busy}
                  onClick={() => change(() => api.rules(w, account.id, { [one]: on ? "block" : "allow" }))}
                  className="tap flex h-9 items-center disabled:opacity-40"
                >
                  <SwitchKnob on={on} />
                </button>
              </li>
            );
          })}
        </ul>
      </Section>
      {account.scope === "personal" && (
        <Section title="Agents on other people's machines">
          <p className="mb-2 text-xs text-muted">Agents on your own machines need no leave. These may use this account in runs you start.</p>
          {allowed.length === 0 ? (
            <p className="mb-2 text-sm text-muted">None.</p>
          ) : (
            <ul className="mb-2 divide-y divide-edge rounded-lg border border-edge">
              {allowed.map((id) => (
                <li key={id} className="flex items-center gap-2 px-3 py-1">
                  <span className="min-w-0 flex-1 truncate text-sm">{agentName(id)}</span>
                  <Button size="sm" tone="ghost" disabled={busy} ariaLabel={`Take back from ${agentName(id)}`} onClick={() => change(() => api.allow(w, account.id, id, false))}>
                    Take back
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {others.length > 0 && (
            <Dropdown
              variant="chip"
              label="Allow an agent"
              items={others.map((one) => ({ value: one.id, label: `${one.name} (${one.owner!.name}'s)` }))}
              value={null}
              onChange={(id) => change(() => api.allow(w, account.id, id, true))}
              trigger={<span className="text-xs font-medium">Allow an agent</span>}
            />
          )}
        </Section>
      )}
      <Calls accountId={account.id} />
      {account.state !== "revoked" && (
        <Section title="Disconnect">
          <p className="mb-2 text-xs text-muted">No agent can use it from then on.</p>
          <TwoStep
            armed={armed}
            onArm={setArmed}
            question={`Disconnect from ${name}?`}
            consequence={touchedWords(touched)}
            act={{ label: "Disconnect", danger: true, icon: X }}
            onAct={() => change(() => api.disconnect(w, account.id))}
            rest={<DangerButton icon={Unplug} size="sm" onClick={() => setArmed(true)}>Disconnect</DangerButton>}
          />
        </Section>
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
    <Section title="Calls">
      <p className="mb-2 text-xs text-muted">{NO_CONTENTS}</p>
      {error !== null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
      {calls === null ? (
        error === null && <Skeleton rows={3} />
      ) : calls.length === 0 ? (
        <p className="text-sm text-muted">Nothing has been called.</p>
      ) : (
        <AppCallList calls={calls} />
      )}
      {more && (
        <Button size="sm" tone="ghost" disabled={busy} onClick={() => read(calls?.length ?? 0)}>Show more</Button>
      )}
    </Section>
  );
}
