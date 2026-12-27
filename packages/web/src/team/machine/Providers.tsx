import { useEffect, useRef, useState, type ReactNode } from "react";
import { harnessName } from "../../ui/agentCard";
import { Button as KitButton, Confirm, Dialog, DialogBody, DialogFoot, DialogHead, Form as KitForm, FormGroup, FormRow, Input, Stack, Text } from "@reemoat/ui";
import { toast } from "../../ui/Toast";
import type { AgentAuthInfo, AgentCapabilities, SystemInfo } from "../../wire";
import { Pending, useLoad } from "../account/bits";
import type { MachineDaemon } from "./daemon";
import { Failed, fromMachine, machineWords } from "./Part";
import { providerStanding, removable, usedBy, type Runtime } from "./settings";

const LOOK_MS = 2000;

interface SignIn {
  id: string;
  phase: "waiting" | "done" | "failed";
  openUrl: string;
  message: string | null;
  account: string | null;
}

export function Providers({ daemon }: { daemon: MachineDaemon }): ReactNode {
  const list = useLoad(() => fromMachine(async () => (await daemon.client.systems()).systems));
  const [agents, setAgents] = useState<AgentAuthInfo[]>([]);
  const [capabilities, setCapabilities] = useState<Record<string, AgentCapabilities> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    void daemon.client
      .agentAuth()
      .then((answer) => !gone && setAgents(answer.agents))
      .catch(() => {
        // The providers are drawn without saying which runtimes use them.
      });
    // Slow, since it starts every installed agent.
    void daemon.client
      .agentCapabilities()
      .then((answer) => !gone && setCapabilities(answer.agents))
      .catch(() => {
        // Likewise.
      });
    return () => {
      gone = true;
    };
  }, [daemon]);

  if (list.data === null) return <Pending of={list} />;
  const runtimes: Runtime[] = agents.filter((one) => one.available).map((one) => ({ id: one.id, name: harnessName(one) }));
  const system = list.data.find((one) => one.id === open);
  return (
    <>
      {list.error !== null && <Failed error={list.error} retry={list.reload} />}
      <FormGroup>
        {list.data.map((one) => {
          const used = capabilities === null ? null : usedBy(one, runtimes, capabilities);
          return (
            <FormRow
              key={one.id}
              onPress={() => setOpen(one.id)}
              value={providerStanding(one)}
              label={
                <span className="flex min-w-0 flex-col">
                  <span>{one.displayName}</span>
                  <span className="text-xs text-muted">{used === null ? "Looking for the runtimes that can use it…" : used.length === 0 ? "No runtime on this machine can use it." : `Used by ${used.join(", ")}`}</span>
                </span>
              }
            />
          );
        })}
      </FormGroup>
      {system !== undefined && <Provider daemon={daemon} system={system} signedThrough={runtimes.find((one) => one.id === system.loginVia)?.name ?? null} onChanged={list.reload} onClose={() => setOpen(null)} />}
    </>
  );
}

function Provider({ daemon, system, signedThrough, onChanged, onClose }: { daemon: MachineDaemon; system: SystemInfo; signedThrough: string | null; onChanged: () => void; onClose: () => void }): ReactNode {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signs = system.signIn !== undefined;
  const run = async (work: () => Promise<unknown>, done: string): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await work();
      toast("ok", done);
      setValue("");
      setRemoving(false);
      onChanged();
    } catch (cause) {
      setError(machineWords(cause));
    }
    setBusy(false);
  };
  const about = [
    system.models.length > 0 ? `Models: ${system.models.map((one) => one.name).join(", ")}.` : "",
    system.contributedBy !== undefined ? `Added by the plugin ${system.contributedBy.pluginName}.` : "",
    signedThrough !== null ? `${signedThrough} signs in to it under Runtimes.` : "",
  ].filter((one) => one !== "").join(" ");
  const save = (): void => {
    if (value.trim() !== "" && !busy) void run(() => daemon.client.saveSystemKey(system.id, value.trim()), "Key saved.");
  };
  return (
    <Dialog title={system.displayName} width="md" onClose={onClose}>
      <DialogHead />
      <KitForm onSubmit={save}>
        <DialogBody>
          <Stack gap="s">
            {signs ? (
              <FormGroup note={about === "" ? undefined : about}>
                <BrowserSignIn daemon={daemon} system={system} onChanged={onChanged} />
              </FormGroup>
            ) : (
              <FormGroup note={[about, "Kept on that machine. It is never shown again."].filter((one) => one !== "").join(" ")}>
                <FormRow label={system.keySet ? "Replace the key" : "Key"} field={<Input bare verbatim autoComplete="off" label={system.keySet ? "Replace the key" : "Key"} value={value} onChange={setValue} />} />
              </FormGroup>
            )}
            {removable(system) && (
              <FormGroup>
                <FormRow kind="act" label={signs ? "Sign out" : "Remove the key"} onPress={() => setRemoving(true)} />
              </FormGroup>
            )}
            {error !== null && <Text role="small" tone="danger" as="p" wrap>{error}</Text>}
          </Stack>
        </DialogBody>
        {!signs && (
          <DialogFoot>
            <KitButton kind="quiet" onClick={onClose}>Cancel</KitButton>
            <KitButton kind="finish" type="submit" busy={busy} disabled={value.trim() === ""}>Save</KitButton>
          </DialogFoot>
        )}
      </KitForm>
      {removing && (
        <Confirm title={signs ? "Sign out?" : "Remove the key?"} confirm={signs ? "Sign out" : "Remove"} danger busy={busy} onClose={() => setRemoving(false)} onConfirm={() => void run(() => daemon.client.removeSystemKey(system.id), "Removed.")}>
          <Text as="p">New sessions pointed at {system.displayName} will refuse to start.</Text>
        </Confirm>
      )}
    </Dialog>
  );
}

function BrowserSignIn({ daemon, system, onChanged }: { daemon: MachineDaemon; system: SystemInfo; onChanged: () => void }): ReactNode {
  const [run, setRun] = useState<SignIn | null>(null);
  const [redirect, setRedirect] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = useRef(onChanged);
  changed.current = onChanged;
  const at = (id: string, rest = ""): string => `/systems/sign-in/${encodeURIComponent(id)}${rest}`;
  const take = (next: SignIn): void => {
    setRun(next);
    if (next.phase === "done") changed.current();
  };
  const ask = async (path: string, init: RequestInit): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      take((await daemon.request<{ signIn: SignIn }>(path, init)).signIn);
    } catch (cause) {
      setError(machineWords(cause));
    }
    setBusy(false);
  };

  useEffect(() => {
    if (run?.phase !== "waiting") return;
    let gone = false;
    const timer = window.setTimeout(() => {
      daemon
        .request<{ signIn: SignIn }>(at(run.id))
        .then((answer) => !gone && take(answer.signIn))
        .catch((cause: unknown) => {
          if (gone) return;
          setError(machineWords(cause));
          setRun(null);
        });
    }, LOOK_MS);
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [daemon, run]);

  const cancel = (id: string): void => {
    setRun(null);
    void daemon.request(at(id), { method: "DELETE" }).catch(() => {
      // It expires by itself.
    });
  };

  if (run?.phase !== "waiting") {
    return (
      <>
        {run?.phase === "failed" && <FormRow label={<Text tone="danger" wrap>{run.message ?? "The sign-in could not be finished."}</Text>} />}
        {run?.phase === "done" && <FormRow label={`Signed in${run.account === null ? "" : ` as ${run.account}`}.`} />}
        {error !== null && <FormRow label={<Text tone="danger" wrap>{error}</Text>} />}
        <FormRow kind="act" label={system.signIn == null ? "Sign in" : "Sign in again"} onPress={() => !busy && void ask(`/systems/${encodeURIComponent(system.id)}/sign-in`, { method: "POST" })} />
      </>
    );
  }
  return (
    <>
      {/^https:\/\//.test(run.openUrl) && <FormRow label={<a href={run.openUrl} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-2">Open the sign-in page</a>} />}
      <FormRow label={<Text tone="muted">Waiting for the sign-in to finish…</Text>} />
      <FormRow label="Address" field={<Input bare verbatim mono autoComplete="off" label="The last page's address, if your browser is on another computer" placeholder="Paste the last page's address" value={redirect} onChange={setRedirect} />} />
      <FormRow kind="act" label="Finish" onPress={() => redirect.trim() !== "" && !busy && void ask(at(run.id, "/redirect"), { method: "POST", body: JSON.stringify({ url: redirect.trim() }) })} />
      {error !== null && <FormRow label={<Text tone="danger" wrap>{error}</Text>} />}
      <FormRow kind="act" label="Cancel the sign-in" onPress={() => cancel(run.id)} />
    </>
  );
}
