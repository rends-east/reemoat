import { ChevronDown, ChevronRight, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { harnessName } from "../../ui/agentCard";
import { Badge, Button, DangerButton, FIELD, Icon, Spinner } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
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
  return (
    <>
      {list.error !== null && <Failed error={list.error} retry={list.reload} />}
      <ul className="divide-y divide-edge rounded-lg border border-edge">
        {list.data.map((system) => {
          const shown = open === system.id;
          const used = capabilities === null ? null : usedBy(system, runtimes, capabilities);
          return (
            <li key={system.id}>
              <button type="button" aria-expanded={shown} onClick={() => setOpen(shown ? null : system.id)} className="tap flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-raised">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{system.displayName}</span>
                  <span className="block text-xs wrap-anywhere text-muted">
                    {used === null ? "Looking for the runtimes that can use it…" : used.length === 0 ? "No runtime on this machine can use it." : `Used by ${used.join(", ")}`}
                  </span>
                </span>
                <Badge tone={system.keySet ? "plain" : "strong"}>{providerStanding(system)}</Badge>
                <Icon as={shown ? ChevronDown : ChevronRight} size={14} className="shrink-0 text-muted" />
              </button>
              {shown && <Provider daemon={daemon} system={system} signedThrough={runtimes.find((one) => one.id === system.loginVia)?.name ?? null} onChanged={list.reload} />}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Provider({ daemon, system, signedThrough, onChanged }: { daemon: MachineDaemon; system: SystemInfo; signedThrough: string | null; onChanged: () => void }): ReactNode {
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
  return (
    <div className="border-t border-edge px-3 py-3">
      {system.models.length > 0 && <p className="mb-2 text-xs wrap-anywhere text-muted">Models: {system.models.map((one) => one.name).join(", ")}</p>}
      {system.contributedBy !== undefined && <p className="mb-2 text-xs wrap-anywhere text-muted">Added by the plugin {system.contributedBy.pluginName}.</p>}
      {signedThrough !== null && <p className="mb-2 text-xs text-muted">{signedThrough} signs in to it under Runtimes.</p>}
      {signs ? (
        <BrowserSignIn daemon={daemon} system={system} onChanged={onChanged} />
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (value.trim() !== "" && !busy) void run(() => daemon.client.saveSystemKey(system.id, value.trim()), "Key saved.");
          }}
        >
          <label className="block text-xs text-muted" htmlFor={`key-${system.id}`}>
            {system.keySet ? "Replace the key" : "Key"}
          </label>
          <div className="mt-1 flex gap-2">
            {/* Not a password input: password managers key on the type and ignore autocomplete off. */}
            <input {...VERBATIM_FIELD} id={`key-${system.id}`} value={value} onChange={(event) => setValue(event.target.value)} autoComplete="off" data-1p-ignore="" data-lpignore="true" autoCapitalize="off" className={`min-w-0 flex-1 font-mono ${FIELD}`} />
            <Button type="submit" size="sm" disabled={busy || value.trim() === ""}>
              {busy ? <Spinner /> : "Save"}
            </Button>
          </div>
          <p className="mt-1 text-xs text-faint">Kept on that machine. It is never shown again.</p>
        </form>
      )}
      {removable(system) &&
        (removing ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <p className="text-sm">New sessions pointed at {system.displayName} will refuse to start.</p>
            <DangerButton size="sm" icon={Trash2} disabled={busy} onClick={() => void run(() => daemon.client.removeSystemKey(system.id), "Removed.")}>Remove</DangerButton>
            <Button size="sm" onClick={() => setRemoving(false)}>Cancel</Button>
          </div>
        ) : (
          <Button size="sm" className="mt-3" onClick={() => setRemoving(true)}>{signs ? "Sign out" : "Remove the key"}</Button>
        ))}
      {error !== null && <p role="alert" className="mt-2 text-xs wrap-anywhere text-danger">{error}</p>}
    </div>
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
        {run?.phase === "failed" && <p role="alert" className="mb-2 text-xs wrap-anywhere text-danger">{run.message ?? "The sign-in could not be finished."}</p>}
        {run?.phase === "done" && <p role="status" className="mb-2 text-sm">Signed in{run.account === null ? "" : ` as ${run.account}`}.</p>}
        {error !== null && <p role="alert" className="mb-2 text-xs wrap-anywhere text-danger">{error}</p>}
        <Button size="sm" tone="primary" disabled={busy} onClick={() => void ask(`/systems/${encodeURIComponent(system.id)}/sign-in`, { method: "POST" })}>
          {busy ? <Spinner /> : system.signIn == null ? "Sign in" : "Sign in again"}
        </Button>
      </>
    );
  }
  return (
    <div>
      {/^https:\/\//.test(run.openUrl) && (
        <a href={run.openUrl} target="_blank" rel="noreferrer" className="text-sm font-medium underline underline-offset-2">
          Open the sign-in page
        </a>
      )}
      <p role="status" className="mt-1 text-xs text-muted">Waiting for the sign-in to finish…</p>
      <form
        className="mt-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (redirect.trim() !== "" && !busy) void ask(at(run.id, "/redirect"), { method: "POST", body: JSON.stringify({ url: redirect.trim() }) });
        }}
      >
        <label className="block text-xs text-muted" htmlFor={`redirect-${system.id}`}>
          If your browser is on another computer, the last page will not load. Paste its address here.
        </label>
        <div className="mt-1 flex gap-2">
          <input {...VERBATIM_FIELD} id={`redirect-${system.id}`} value={redirect} onChange={(event) => setRedirect(event.target.value)} autoComplete="off" className={`min-w-0 flex-1 font-mono ${FIELD}`} />
          <Button type="submit" size="sm" disabled={busy || redirect.trim() === ""}>Finish</Button>
        </div>
      </form>
      {error !== null && <p role="alert" className="mt-2 text-xs wrap-anywhere text-danger">{error}</p>}
      <Button size="sm" className="mt-2" onClick={() => cancel(run.id)}>Cancel</Button>
    </div>
  );
}
