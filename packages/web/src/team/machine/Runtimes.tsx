import { Dialog, DialogBody, DialogHead, FormGroup, FormRow, Stack, Text } from "@reemoat/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { errorText } from "../../http";
import { machineId as asMachineId } from "../../ids";
import { Button } from "../../ui/bits";
import { harnessName } from "../../ui/agentCard";
import { AgentDetail, heldAgents, installingAgent, type AgentHost } from "../../ui/settings/AgentsPanel";
import type { AgentAuthInfo, AgentCapabilities } from "../../wire";
import { CopyButton } from "../../ui/kit/CopyButton";
import { useApp } from "../context";
import { usePlans } from "../usage/hooks";
import { PlanWindows, useMinute } from "../usage/PlansWindows";
import { rightsOf } from "../roles";
import { go, href } from "../route";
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
  const [open, setOpen] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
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
      if (busy.length > 0) setOpen((before) => before ?? busy[0] ?? null);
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
  const shown = agents.find((one) => one.id === open);

  return (
    <Stack gap="s">
      <FormGroup>
        {ready.length === 0 && <FormRow label={<Text tone="muted">No agent is set up yet. Open one below to install it and sign in.</Text>} />}
        {agents.flatMap((agent) => {
          const cli = versions[agent.id]?.cli;
          const version = agent.available ? cli?.version : null;
          const plan = plans?.find((one) => one.machineId === machine.id && one.harness === agent.id);
          return [
            <FormRow
              key={agent.id}
              onPress={() => setOpen(agent.id)}
              {...(ready.some((one) => one.id === agent.id) && { value: "Ready" })}
              label={
                <span className="flex min-w-0 flex-col">
                  <span>{harnessName(agent)}</span>
                  <span className="text-xs wrap-anywhere text-muted">{[runtimeWords(agent, installing === agent.id), version, untried(agent)].filter(Boolean).join(" · ")}</span>
                </span>
              }
            />,
            ...(plan !== undefined && plan.windows.length > 0 ? [<FormRow key={`${agent.id}-plan`} label={<PlanWindows snapshot={plan} now={now} small />} />] : []),
          ];
        })}
      </FormGroup>
      {shown !== undefined && (
        <Dialog title={harnessName(shown)} width="md" onClose={() => setOpen(null)}>
          <DialogHead />
          <DialogBody>
            <AgentDetail machineId={id} agentId={shown.id} host={host} bare canUpdate={versions[shown.id]?.cli?.source !== "override"} onChanged={() => void load()} />
          </DialogBody>
        </Dialog>
      )}
      {failed !== null && <Text role="small" tone="danger" as="p">{failed}</Text>}
      {ready.length > 0 && rightsOf(state.workspace?.role).write && (
        unlisted(ready, machine.harnesses) ? (
          <Text role="small" tone="muted" as="p">Ready here. An agent can use it once the machine links again: restart Reemoat on it.</Text>
        ) : (
          <FormGroup>
            <FormRow kind="act" label="Add an agent" onPress={() => go(href.newAgent({ on: machine.id }))} />
          </FormGroup>
        )
      )}
      {others.length > 0 && <Others others={others} />}
    </Stack>
  );
}

const ticked = (text: string): ReactNode[] =>
  text.split("`").map((part, at) => (at % 2 === 1 ? <code key={at} className="font-mono text-fg">{part}</code> : part));

function Others({ others }: { others: readonly OtherAgent[] }): ReactNode {
  return (
    <FormGroup title="Other agents reemoat can run" note="This machine offers one once its command is on the PATH Reemoat runs with.">
      {others.map((one) => (
        <FormRow
          key={one.id}
          label={
            <span className="flex min-w-0 flex-col">
              <span className="wrap-anywhere">{one.name}</span>
              {isCommand(one.install) ? (
                <span className="flex items-center gap-1">
                  <code className="min-w-0 flex-1 font-mono text-xs wrap-anywhere">{one.install}</code>
                  <CopyButton value={one.install} label={`the command for ${one.name}`} />
                </span>
              ) : (
                <span className="text-xs wrap-anywhere text-muted">Install: {ticked(one.install)}</span>
              )}
              <span className="text-xs wrap-anywhere text-muted">Sign in: {ticked(one.signIn)}</span>
              {one.proven === "none" && <span className="text-xs text-faint">not tried with the real program</span>}
            </span>
          }
        />
      ))}
    </FormGroup>
  );
}
