import { useState, type ReactNode } from "react";
import { FormGroup, FormRow, QuietPick, Stack, Switch } from "@reemoat/ui";
import type { MachineSettingsView, PeerMessagingState } from "../../wire";
import { Pending, useLoad, useRefusal } from "../account/bits";
import { useApp } from "../context";
import type { MachineDaemon } from "./daemon";
import { Failed, fromMachine, machineWords } from "./Part";
import type { Policy } from "./policy";
import { IDLE_CHOICES, idleText } from "./settings";

const RUNS_CHOICES = Array.from({ length: 50 }, (_, at) => ({ value: String(at + 1), label: `${at + 1} at once` }));

export function Behaviour({ daemon, machineId, name }: { daemon: MachineDaemon; machineId: string; name: string }): ReactNode {
  return (
    <Stack gap="s">
      <DaemonSettings daemon={daemon} />
      <Messaging daemon={daemon} machineId={machineId} name={name} />
    </Stack>
  );
}

function DaemonSettings({ daemon }: { daemon: MachineDaemon }): ReactNode {
  const read = useLoad(() => fromMachine(async () => (await daemon.client.machineSettings()).settings));
  const [busy, setBusy] = useState<keyof MachineSettingsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const settings = read.data;
  if (settings === null) return <Pending of={read} />;
  const save = async (which: keyof MachineSettingsView, patch: { idleReleaseMinutes?: number; runCommands?: boolean; runsAtOnce?: number }): Promise<void> => {
    setBusy(which);
    setError(null);
    try {
      read.set((await daemon.client.saveMachineSettings(patch)).settings);
    } catch (cause) {
      setError(machineWords(cause));
    }
    setBusy(null);
  };
  const locked = settings.runCommandsLocked === true;
  return (
    <Stack gap="xs">
      <FormGroup {...(locked && { note: "Commands from an agent's message are locked off on that machine by REEMOAT_RUN_COMMANDS." })}>
        {settings.runsAtOnce !== undefined && (
          <FormRow label="Runs at once">
            <QuietPick label="Runs at once" value={String(settings.runsAtOnce)} items={RUNS_CHOICES} onChange={(next) => void save("runsAtOnce", { runsAtOnce: Number(next) })} busy={busy === "runsAtOnce"} disabled={busy !== null} look="words" align="right" search trigger={<span>{settings.runsAtOnce} at once</span>} />
          </FormRow>
        )}
        <FormRow label="Idle agents released">
          <QuietPick label="Idle agents released" value={String(settings.idleReleaseMinutes)} items={IDLE_CHOICES} onChange={(next) => void save("idleReleaseMinutes", { idleReleaseMinutes: Number(next) })} busy={busy === "idleReleaseMinutes"} disabled={busy !== null} look="words" align="right" trigger={<span>{idleText(settings.idleReleaseMinutes)}</span>} />
        </FormRow>
        {settings.runCommands !== undefined && (
          <FormRow label="Run commands from an agent's message" {...(locked && { locked: "Locked off on that machine by REEMOAT_RUN_COMMANDS" })}>
            <Switch label="Run commands from an agent's message" on={settings.runCommands && !locked} busy={busy === "runCommands"} disabled={locked || busy !== null} onChange={() => void save("runCommands", { runCommands: settings.runCommands !== true })} />
          </FormRow>
        )}
      </FormGroup>
      {error !== null && <Failed error={error} />}
    </Stack>
  );
}

export function Messaging({ daemon, machineId, name }: { daemon: MachineDaemon | null; machineId: string; name: string }): ReactNode {
  const { store } = useApp();
  const refusal = useRefusal();
  const read = useLoad<{ policy: Policy | null }>(async () => ({ policy: await store.client.policy.read(machineId) }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [told, setTold] = useState<PeerMessagingState | null>(null);
  if (read.data === null) return <Pending of={read} />;
  const policy = read.data.policy;
  if (policy === null) return null;
  const locked = daemon === null || policy.accountOff || told?.env === false;
  const on = policy.messaging && !policy.accountOff && told?.env !== false;
  const why = policy.accountOff ? "Off for your whole account" : told?.env === false ? "Switched off on that machine by REEMOAT_PEER_MESSAGES" : daemon === null ? "The machine needs to be online to change this" : undefined;
  const apart = why ?? (on ? undefined : "Its agents may not write to each other");

  const save = async (patch: { agentMessaging?: boolean; isolated?: boolean }): Promise<void> => {
    if (daemon === null) return;
    setBusy(true);
    setError(null);
    try {
      await store.client.policy.save(machineId, patch);
      read.set({ policy: await store.client.policy.read(machineId) });
    } catch (cause) {
      setError(refusal(cause));
      setBusy(false);
      return;
    }
    try {
      const delivery = await store.client.policy.delivery(machineId);
      const answer = await daemon.client.putPeerLinks(delivery.links, delivery.policy, name);
      setTold(answer.messaging ?? null);
    } catch (cause) {
      setError(`Saved, but the machine has not heard it: ${machineWords(cause)}`);
    }
    setBusy(false);
  };

  return (
    <Stack gap="xs">
      <FormGroup note={[policy.accountOff ? "Off for your whole account." : told?.env === false ? "Switched off on that machine by REEMOAT_PEER_MESSAGES." : "Its agents can message your other sessions, or, kept apart, only each other.", daemon === null ? "The machine needs to be online to change these." : ""].filter((one) => one !== "").join(" ")}>
        <FormRow label="Agents may write to each other" {...(why !== undefined && { locked: why })}>
          <Switch label="Agents may write to each other" on={on} busy={busy} disabled={locked || busy} onChange={() => void save({ agentMessaging: !policy.messaging })} />
        </FormRow>
        <FormRow label="Keep this machine's agents apart" {...(apart !== undefined && { locked: apart })}>
          <Switch label="Keep this machine's agents apart" on={on && policy.isolated} busy={busy} disabled={!on || locked || busy} onChange={() => void save({ isolated: !policy.isolated })} />
        </FormRow>
      </FormGroup>
      {error !== null && <Failed error={error} />}
    </Stack>
  );
}
