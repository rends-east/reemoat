import { ChevronDown, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { errorText } from "../../http";
import { machineId as asMachineId } from "../../ids";
import { Button, Icon } from "../../ui/bits";
import { harnessName } from "../../ui/agentCard";
import { AgentDetail, heldAgents, installingAgent, type AgentHost } from "../../ui/settings/AgentsPanel";
import type { AgentAuthInfo, AgentCapabilities } from "../../wire";
import { NewAgent } from "../board/NewAgent";
import { CopyButton } from "../../ui/kit/CopyButton";
import { useApp } from "../context";
import { usePlans } from "../usage/hooks";
import { PlanWindows, useMinute } from "../usage/PlansWindows";
import { rightsOf } from "../roles";
import type { Machine } from "../types";
import type { MachineDaemon } from "./daemon";
import { isCommand, readyRuntimes, runtimeWords, unlisted, untried, type OtherAgent } from "./model";

const INSTALL_LOOK_MS = 4000;

export function Runtimes({ machine, daemon }: { machine: Machine; daemon: MachineDaemon }): ReactNode {
  const { state } = useApp();
  const plans = usePlans();
  const now = useMinute();
  const id = asMachineId(machine.id);
  const [agents, setAgents] = useState<AgentAuthInfo[] | null>(null);
  const [versions, setVersions] = useState<Record<string, AgentCapabilities>>({});
  const [installing, setInstalling] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [others, setOthers] = useState<OtherAgent[]>([]);
  const epoch = useRef(0);

  const host = useMemo<AgentHost>(() => ({ daemonFor: () => daemon.client, changed: () => {}, useNewSession: () => null }), [daemon]);

  const load = useCallback(async (): Promise<void> => {
    const mine = (epoch.current += 1);
    try {
      const listing = await daemon.client.agentAuth();
      const running = await installingAgent(daemon.client).catch(() => null);
      if (mine !== epoch.current) return;
      setAgents(listing.agents);
      setInstalling(running);
      setFailed(null);
      void daemon.client
        .agents()
        .then((answer) => mine === epoch.current && setOthers((answer as { others?: OtherAgent[] }).others ?? []))
        .catch(() => {
          // Only what it could also run; the list above stands without it.
        });
      const held = heldAgents(id, listing.agents.map((one) => one.id));
      const busy = running === null ? held : [...held, running];
      if (busy.length > 0) setOpen((before) => new Set([...before, ...busy]));
      // Slow, since it starts every installed agent, so the rows are drawn first.
      const capabilities = await daemon.client.agentCapabilities().catch(() => null);
      if (mine === epoch.current && capabilities !== null) setVersions(capabilities.agents);
    } catch (cause) {
      if (mine === epoch.current) setFailed(errorText(cause));
    }
  }, [daemon, id]);

  useEffect(() => {
    void load();
    return () => {
      epoch.current += 1;
    };
  }, [load]);
  useEffect(() => {
    if (installing === null) return;
    const timer = window.setTimeout(() => void load(), INSTALL_LOOK_MS);
    return () => window.clearTimeout(timer);
  }, [installing, agents, load]);

  if (agents === null) {
    return failed === null ? (
      <p aria-busy="true" className="text-sm text-muted">Asking that machine…</p>
    ) : (
      <p role="status" className="text-sm text-danger">
        {failed} <Button size="sm" onClick={() => void load()}>Retry</Button>
      </p>
    );
  }

  const ready = readyRuntimes(agents);
  const toggle = (agent: string): void =>
    setOpen((before) => {
      const next = new Set(before);
      if (!next.delete(agent)) next.add(agent);
      return next;
    });

  return (
    <>
      {ready.length === 0 && <p className="mb-2 text-sm text-muted">No agent is set up yet. Open one below to install it and sign in.</p>}
      <ul className="divide-y divide-edge rounded-lg border border-edge">
        {agents.map((agent) => {
          const shown = open.has(agent.id);
          const cli = versions[agent.id]?.cli;
          const version = agent.available ? cli?.version : null;
          const plan = plans?.find((one) => one.machineId === machine.id && one.harness === agent.id);
          return (
            <li key={agent.id}>
              <button type="button" aria-expanded={shown} onClick={() => toggle(agent.id)} className="tap flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-raised">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{harnessName(agent)}</span>
                  <span className="block text-xs wrap-anywhere text-muted">{[runtimeWords(agent, installing === agent.id), version, untried(agent)].filter(Boolean).join(" · ")}</span>
                </span>
                {ready.some((one) => one.id === agent.id) && <span className="shrink-0 text-xs font-medium">Ready</span>}
                <Icon as={shown ? ChevronDown : ChevronRight} size={14} className="shrink-0 text-muted" />
              </button>
              {plan !== undefined && plan.windows.length > 0 && (
                <div className="px-3 pb-2.5">
                  <PlanWindows snapshot={plan} now={now} small />
                </div>
              )}
              {shown && (
                <div className="border-t border-edge px-3 py-3">
                  <AgentDetail machineId={id} agentId={agent.id} host={host} bare canUpdate={cli?.source !== "override"} onChanged={() => void load()} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {failed !== null && <p role="status" className="mt-2 text-sm text-danger">{failed}</p>}
      {ready.length > 0 && rightsOf(state.workspace?.role).write && (
        <div className="mt-3 flex flex-col items-start gap-1">
          {unlisted(ready, machine.harnesses) ? (
            <p role="status" className="text-sm text-muted">Ready here. An agent can use it once the machine links again: restart Reemoat on it.</p>
          ) : (
            <Button tone="primary" onClick={() => setAdding(true)}>Add an agent</Button>
          )}
        </div>
      )}
      {others.length > 0 && <Others others={others} />}
      {adding && <NewAgent on={machine.id} onClose={() => setAdding(false)} />}
    </>
  );
}

const ticked = (text: string): ReactNode[] =>
  text.split("`").map((part, at) => (at % 2 === 1 ? <code key={at} className="font-mono text-fg">{part}</code> : part));

function Others({ others }: { others: readonly OtherAgent[] }): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="tap flex min-h-9 items-center gap-1.5 text-left text-sm text-muted hover:text-fg">
        <Icon as={open ? ChevronDown : ChevronRight} size={14} className="shrink-0" />
        Other agents reemoat can run
      </button>
      {open && (
        <>
          <p className="mb-2 text-xs text-muted">This machine offers one once its command is on the PATH Reemoat runs with.</p>
          <ul className="divide-y divide-edge rounded-lg border border-edge">
            {others.map((one) => (
              <li key={one.id} className="px-3 py-2">
                <span className="block text-sm font-medium wrap-anywhere">{one.name}</span>
                {isCommand(one.install) ? (
                  <span className="flex items-center gap-1">
                    <code className="min-w-0 flex-1 font-mono text-xs wrap-anywhere">{one.install}</code>
                    <CopyButton value={one.install} label={`the command for ${one.name}`} />
                  </span>
                ) : (
                  <span className="block text-xs wrap-anywhere text-muted">Install: {ticked(one.install)}</span>
                )}
                <span className="block text-xs wrap-anywhere text-muted">Sign in: {ticked(one.signIn)}</span>
                {one.proven === "none" && <span className="block text-xs text-faint">not tried with the real program</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
