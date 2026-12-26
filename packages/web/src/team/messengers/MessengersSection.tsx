import { MessagesSquare, Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Icon, Skeleton } from "../../ui/bits";
import { Retry } from "../automation/Fields";
import { useApp } from "../context";
import { SettingsBody, SettingsCard, SettingsGroup } from "../settings/kit";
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
          <SettingsGroup>
            <SettingsCard>
              {data.kinds.map(({ kind }) => {
                const bots = data.bots.filter((one) => one.kind === kind && (one.status !== "revoked" || one.may.remove));
                const may = data.configured && state.agents.some((one) => !one.archived && mayConnect(kind, administers, one.owner?.id === state.me?.id));
                return (
                  <div key={kind} data-setting={kindName(kind)} className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Icon as={MessagesSquare} size={16} className="shrink-0 text-muted" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{kindName(kind)}</span>
                        <span className="block text-xs text-muted">{bots.length === 0 ? "Disconnected" : `${bots.length} ${bots.length === 1 ? "bot" : "bots"}`}</span>
                      </span>
                      {may && <Button size="sm" tone="ghost" onClick={() => setConnecting({ kind })}>Connect</Button>}
                    </div>
                    {bots.map((bot) => (
                      <div key={bot.id} className="mt-2">
                        <BotCard bot={bot} links={data.links} showAgent onKeys={takesKeys(bot.kind, bot.status, data.kinds) ? () => setConnecting({ agentId: bot.agentId, kind: bot.kind }) : null} onChanged={reload} />
                      </div>
                    ))}
                  </div>
                );
              })}
            </SettingsCard>
          </SettingsGroup>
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
    <>
      <p className="mb-3 text-xs text-muted">
        Write to {agent === undefined ? "an agent" : agent.name} from a messenger. Each member links their own account, and what they write there runs as theirs.
      </p>
      {!data.configured && <p role="status" className="mb-3 text-xs text-danger">This server has no key to keep secrets under, so no bot can be connected. Its administrator sets REEMOAT_TEAM_SECRET_KEY.</p>}
      {bots.length === 0 && <p className="mb-3 text-sm text-muted">Nothing is connected yet.</p>}
      {kinds.map((kind) => (
        <div key={kind}>
          <h3 className="mb-1.5 text-xs font-medium text-muted">{kindName(kind)}</h3>
          {bots
            .filter((one) => one.kind === kind)
            .map((bot) => (
              <BotCard key={bot.id} bot={bot} links={data.links} showAgent={agent === undefined} onKeys={takesKeys(bot.kind, bot.status, data.kinds) ? () => setConnecting({ agentId: bot.agentId, kind: bot.kind }) : null} onChanged={reload} />
            ))}
        </div>
      ))}
      {data.configured && mayAdd && (
        <Button size="sm" tone="ghost" onClick={() => setConnecting(agent === undefined ? {} : { agentId: agent.id })}>
          <Icon as={Plus} size={14} />
          Connect a bot
        </Button>
      )}
      {connecting !== null && <ConnectDialog data={data} preset={connecting} onClose={() => setConnecting(null)} onChanged={reload} />}
    </>
  );
}
