import { X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Dropdown, TwoStep } from "../../ui/bits";
import { Accept, LinkRow } from "../agents/Links";
import { mayOf } from "../agents/model";
import { useApp } from "../context";
import { Section } from "../people/TeamPage";
import { href } from "../route";
import { waitsAcceptance } from "../skills/model";
import type { AgentDetail } from "../types";
import { isStaff, useAct } from "./hooks";
import type { AccountScope, App, AppLevel, AppLink } from "./types";
import { appRefusal, LEVEL_NAME, PERSONAL_MEANS, SCOPE_NAME } from "./words";

const items = <T extends string>(names: Record<T, string>): { value: T; label: string }[] => (Object.keys(names) as T[]).map((value) => ({ value, label: names[value] }));

/** The apps an agent is given, with whose account and how much. */
export function AgentApps({ agent }: { agent: AgentDetail }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const staff = isStaff(state.workspace?.role);
  const manages = mayOf(agent).edit && agent.archived !== true;
  const mine = agent.owner?.id === state.me?.id;
  const api = store.client.apps;
  const [read, setRead] = useState<{ links: AppLink[]; apps: App[] } | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<AppLink | null>(null);
  const [giving, setGiving] = useState<{ serverId: string; scope: AccountScope; level: AppLevel } | null>(null);
  const { busy, error, act } = useAct();

  const load = (): Promise<unknown> => act(async () => {
    const [links, apps] = await Promise.all([api.links(w, agent.id), api.list(w)]);
    setRead({ links, apps });
  });
  useEffect(() => void load(), [store, w, agent.id, state.extensionTick, state.serverTick, state.appTick]);
  const change = (work: () => Promise<unknown>): void => void act(work).then((went) => went && load());

  if (read === null) return error === null ? null : <p role="alert" className="mt-4 text-xs text-danger">{error}</p>;
  const spare = read.apps.filter((app) => read.links.every((link) => link.serverId !== app.id));
  if (read.links.length === 0 && (!manages || spare.length === 0)) return null;

  const pick = <T extends string>(label: string, names: Record<T, string>, value: T, set: (next: T) => void, off = false): ReactNode => (
    <Dropdown variant="chip" label={label} items={items(names)} value={value} disabled={busy || off} onChange={set} trigger={<span className="text-xs">{names[value]}</span>} />
  );

  return (
    <Section title="Apps">
      <p className="mb-2 text-xs text-muted">{PERSONAL_MEANS}</p>
      {error !== null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
      {read.links.length > 0 && (
        <ul className="divide-y divide-edge rounded-lg border border-edge">
          {read.links.map((link) => {
            // The team's account is given, changed and taken by the workspace's staff alone.
            const may = manages && (staff || link.scope !== "team");
            return (
              <LinkRow
                key={link.serverId}
                name={link.name}
                to={href.app(link.serverId)}
                state={link.state}
                mine={mine}
                note={may ? undefined : `${SCOPE_NAME[link.scope]} · ${LEVEL_NAME[link.level]}`}
                review={mine && waitsAcceptance(link) ? () => setAccepting(link) : undefined}
                toggle={may ? { on: link.enabled, disabled: busy, change: () => change(() => api.put(w, agent.id, link.serverId, { enabled: !link.enabled })) } : undefined}
              >
                {may && staff && pick(`Account for ${link.name}`, SCOPE_NAME, link.scope, (scope) => change(() => api.put(w, agent.id, link.serverId, { scope })))}
                {may && pick(`How much of ${link.name}`, LEVEL_NAME, link.level, (level) => change(() => api.put(w, agent.id, link.serverId, { level })))}
                {may && (
                  <TwoStep
                    armed={armed === link.serverId}
                    onArm={(next) => setArmed(next ? link.serverId : null)}
                    question="Take it off this agent?"
                    act={{ label: "Take off", danger: true, icon: X }}
                    onAct={() => change(() => store.client.tools.take(w, agent.id, link.serverId))}
                    rest={<Button size="sm" tone="ghost" ariaLabel={`Take off ${link.name}`} onClick={() => setArmed(link.serverId)}>Take off</Button>}
                  />
                )}
              </LinkRow>
            );
          })}
        </ul>
      )}
      {manages && spare.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Dropdown
            variant="chip"
            label="Give an app"
            items={spare.map((one) => ({ value: one.id, label: one.name }))}
            value={giving?.serverId ?? null}
            onChange={(serverId) => setGiving({ serverId, scope: "personal", level: "write" })}
            trigger={<span className="text-xs font-medium">{spare.find((one) => one.id === giving?.serverId)?.name ?? "Give an app"}</span>}
          />
          {giving !== null && (
            <>
              {pick("Whose account", SCOPE_NAME, giving.scope, (scope) => setGiving({ ...giving, scope }), !staff)}
              {pick("How much", LEVEL_NAME, giving.level, (level) => setGiving({ ...giving, level }))}
              <Button size="sm" tone="primary" disabled={busy} onClick={() => (setGiving(null), change(() => api.put(w, agent.id, giving.serverId, { scope: giving.scope, level: giving.level })))}>
                Give
              </Button>
            </>
          )}
        </div>
      )}
      {accepting !== null && (
        <Accept<App>
          name={accepting.name}
          read={async () => {
            const app = (await api.list(w)).find((one) => one.id === accepting.serverId);
            if (app === undefined) throw new ApiError(404, "not_found", "It is not there any more");
            return app;
          }}
          show={(app) => ({
            ok: app.url != null,
            body: (
              <>
                <p className="mb-2 text-sm">
                  {agent.name}, on your machine, can use what is at this address. {SCOPE_NAME[accepting.scope]}, {LEVEL_NAME[accepting.level].toLowerCase()}.
                </p>
                <code className="block font-mono text-xs wrap-anywhere">{app.url ?? "The stored address cannot be read."}</code>
              </>
            ),
          })}
          accept={(app) => store.client.tools.accept(w, agent.id, app.id, app.content)}
          refusal={(cause) => appRefusal(cause, staff)}
          onClose={() => (setAccepting(null), void load())}
        />
      )}
    </Section>
  );
}
