import { useState, type ReactNode } from "react";
import { Dropdown, SwitchRow } from "../../ui/bits";
import type { MachineSettingsView, PeerMessagingState } from "../../wire";
import { Pending, useLoad, useRefusal } from "../account/bits";
import { useApp } from "../context";
import type { MachineDaemon } from "./daemon";
import { Failed, fromMachine, machineWords } from "./Part";
import type { Policy } from "./policy";
import { IDLE_CHOICES, idleText } from "./settings";

export function Behaviour({ daemon, machineId, name }: { daemon: MachineDaemon; machineId: string; name: string }): ReactNode {
  return (
    <div className="flex flex-col gap-3">
      <DaemonSettings daemon={daemon} />
      <Messaging daemon={daemon} machineId={machineId} name={name} />
    </div>
  );
}

function DaemonSettings({ daemon }: { daemon: MachineDaemon }): ReactNode {
  const read = useLoad(() => fromMachine(async () => (await daemon.client.machineSettings()).settings));
  const [busy, setBusy] = useState<keyof MachineSettingsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const settings = read.data;
  if (settings === null) return <Pending of={read} />;
  // Draws the machine's answer and never the pick.
  const save = async (which: keyof MachineSettingsView, patch: { idleReleaseMinutes?: number; runCommands?: boolean }): Promise<void> => {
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
    <div>
      <div className="divide-y divide-edge rounded-lg border border-edge">
        <Dropdown
          variant="row"
          title="Idle agents released"
          subline="Shut down, then resumed where they left off."
          trigger={idleText(settings.idleReleaseMinutes)}
          items={IDLE_CHOICES}
          value={String(settings.idleReleaseMinutes)}
          onChange={(next) => void save("idleReleaseMinutes", { idleReleaseMinutes: Number(next) })}
          busy={busy === "idleReleaseMinutes"}
          disabled={busy !== null}
        />
        {settings.runCommands !== undefined && (
          <SwitchRow
            title="Run commands from an agent's message"
            subline={locked ? "Locked off on that machine by REEMOAT_RUN_COMMANDS." : null}
            on={settings.runCommands && !locked}
            busy={busy === "runCommands"}
            disabled={locked || busy !== null}
            onToggle={() => void save("runCommands", { runCommands: settings.runCommands !== true })}
          />
        )}
      </div>
      {error !== null && <Failed error={error} />}
    </div>
  );
}

/** The switches are the server's; the machine is then handed them, which is what it enforces. */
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
    <div>
      <div className="divide-y divide-edge rounded-lg border border-edge">
        <SwitchRow
          title="Agents may write to each other"
          subline={
            policy.accountOff ? "Off for your whole account." : told?.env === false ? "Switched off on that machine by REEMOAT_PEER_MESSAGES." : "Its agents can message your other sessions."
          }
          on={on}
          busy={busy}
          disabled={locked || busy}
          onToggle={() => void save({ agentMessaging: !policy.messaging })}
        />
        <SwitchRow
          title="Keep this machine's agents apart"
          subline="They message only each other."
          on={on && policy.isolated}
          busy={busy}
          disabled={!on || locked || busy}
          onToggle={() => void save({ isolated: !policy.isolated })}
        />
      </div>
      {daemon === null && <p className="mt-1 text-xs text-muted">The machine needs to be online to change these.</p>}
      {error !== null && <Failed error={error} />}
    </div>
  );
}
