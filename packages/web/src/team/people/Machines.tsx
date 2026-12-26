import { Copy, Trash2 } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AGENT_HOST_OS, enrollmentExpiryText, installCommand } from "../../enrollment";
import { controlPlaneOrigin } from "../../native";
import { ApiError, errorText } from "../../http";
import { Button, DangerButton, FIELD, Icon, LINK, Spinner } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { Field } from "../../ui/kit/Field";
import { AgentName } from "../agents/AgentLink";
import { NewAgent } from "../board/NewAgent";
import { useApp } from "../context";
import { lacksRuntime, NO_RUNTIME } from "../machine/model";
import { useReady } from "../machine/ready";
import { copy, day, Modal } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import type { Enrollment, Machine, OwnMachine } from "../types";
import { linkStep, removalWords } from "./machineWords";
import { Section } from "./TeamPage";

const WAIT_MS = 3000;
const LOOK_MS = 15_000;

interface Minted {
  name: string;
  ticket: Enrollment;
}

export function Machines(): ReactNode {
  const { store, state } = useApp();
  const [own, setOwn] = useState<OwnMachine[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ minted?: Minted } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<OwnMachine | null>(null);
  const linked = state.machines.filter((one) => one.mine).map((one) => `${one.id}:${String(one.online)}`).join();

  const [unheard, setUnheard] = useState(false);
  const load = useCallback(async (): Promise<void> => {
    try {
      const team = store.get().machines;
      const list = await store.client.ownMachines();
      setOwn(list.filter((one) => one.hidden !== true));
      setFailed(null);
      setUnheard(!(await store.tellMachines(team, list)));
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setFailed(errorText(cause));
    }
  }, [store]);
  useEffect(() => void load(), [load, linked]);
  useEffect(() => {
    void store.refreshMachines();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void store.refreshMachines().then(load);
    }, LOOK_MS);
    return () => window.clearInterval(timer);
  }, [store, load, state.workspace?.id]);

  const again = async (machine: OwnMachine): Promise<void> => {
    await store.act(async () => setDialog({ minted: { name: machine.name, ticket: await store.client.enrollMachine(machine.id) } }));
  };

  return (
    <Section title="Your machines">
      {own === null ? (
        failed === null && <p aria-busy="true" className="text-sm text-muted">Loading…</p>
      ) : own.length === 0 ? (
        <p className="text-sm text-muted">No machine yet. Add the computer your agents are to work on.</p>
      ) : (
        <ul className="divide-y divide-edge rounded-lg border border-edge">
          {own.map((machine) => {
            const seen = state.machines.find((one) => one.id === machine.id);
            const standing = machine.overLimit ? "Over your machine limit" : seen?.online === true ? "Online" : !machine.enrolled ? "Not set up yet" : "Offline";
            return (
              <li key={machine.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                {renaming === machine.id ? (
                  <Rename
                    machine={machine}
                    onDone={() => {
                      setRenaming(null);
                      void load();
                    }}
                  />
                ) : (
                  <>
                    <span className="min-w-0 flex-1 basis-40">
                      <a href={href.machine(machine.id)} className={`tap block truncate text-sm font-medium ${LINK}`}>{machine.name}</a>
                      <span className="block truncate text-xs text-muted">{[standing, seen?.harnesses.map((one) => one.name).join(", "), since(seen)].filter(Boolean).join(" · ")}</span>
                      <Living machineId={machine.id} />
                      <Unready machineId={machine.id} online={seen?.online === true} listed={seen?.harnesses.length ?? 0} />
                    </span>
                    <span className="ml-auto flex flex-wrap items-center gap-1">
                      <Button size="sm" ariaLabel={`Set up ${machine.name} again`} onClick={() => void again(machine)}>Set up again</Button>
                      <Button size="sm" ariaLabel={`Rename ${machine.name}`} onClick={() => setRenaming(machine.id)}>Rename</Button>
                      <Button size="sm" ariaLabel={`Remove ${machine.name}`} onClick={() => setRemoving(machine)}>Remove</Button>
                    </span>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {state.machines.some((one) => !one.mine) && (
        <ul aria-label="Machines of others" className="mt-2 divide-y divide-edge rounded-lg border border-edge">
          {state.machines
            .filter((one) => !one.mine)
            .map((one) => (
              <li key={one.id} className="px-3 py-2">
                <span className="block truncate text-sm font-medium">{one.name}</span>
                <span className="block truncate text-xs text-muted">
                  {[one.ownerName && `${one.ownerName}’s`, one.online ? "Online" : "Offline", one.harnesses.map((each) => each.name).join(", "), since(one)].filter(Boolean).join(" · ")}
                </span>
                <Living machineId={one.id} />
              </li>
            ))}
        </ul>
      )}
      {unheard && (
        <p role="status" className="mt-2 text-sm text-danger">
          The team server has not heard of a removal or a new name yet. It will be told again.
        </p>
      )}
      {failed !== null && (
        <p role="status" className="mt-2 text-sm text-danger">
          {failed} <Button size="sm" onClick={() => void load()}>Retry</Button>
        </p>
      )}
      <Button size="sm" className="mt-2" onClick={() => setDialog({})}>Add a machine</Button>
      {dialog !== null && (
        <MachineDialog
          minted={dialog.minted}
          onClose={() => {
            setDialog(null);
            void load();
          }}
        />
      )}
      {removing !== null && (
        <Remove
          machine={removing}
          onClose={() => setRemoving(null)}
          onDone={() => {
            setRemoving(null);
            void load();
          }}
        />
      )}
    </Section>
  );
}

const since = (machine: Machine | undefined): string | null => (machine?.online === false && machine.offlineSince != null ? `offline since ${day(machine.offlineSince)}` : null);

function Unready({ machineId, online, listed }: { machineId: string; online: boolean; listed: number }): ReactNode {
  const ready = useReady(machineId, online);
  if (!lacksRuntime(ready, online, listed)) return null;
  return (
    <a href={href.machine(machineId)} className={`tap block text-xs ${LINK}`}>
      {NO_RUNTIME}
    </a>
  );
}

function Living({ machineId }: { machineId: string }): ReactNode {
  const { state } = useApp();
  const here = state.agents.filter((one) => one.machineId === machineId && one.archived !== true);
  if (here.length === 0) return null;
  return (
    <span className="block text-xs text-muted">
      Agents:{" "}
      {here.map((one, at) => (
        <Fragment key={one.id}>
          {at > 0 && ", "}
          <AgentName agent={one} />
        </Fragment>
      ))}
    </span>
  );
}

/** Names a new machine, shows its command, waits for it, and offers an agent on it; `minted` starts at the command. */
export function MachineDialog({ minted, onClose }: { minted?: Minted; onClose: () => void }): ReactNode {
  const [shown, setShown] = useState<Minted | null>(minted ?? null);
  const [agentOn, setAgentOn] = useState<string | null>(null);
  if (agentOn !== null) return <NewAgent on={agentOn} onClose={onClose} />;
  if (shown === null) return <NameIt onMade={setShown} onClose={onClose} />;
  return <Waiting key={shown.ticket.code} minted={shown} onAgain={setShown} onAgent={setAgentOn} onClose={onClose} />;
}

function NameIt({ onMade, onClose }: { onMade: (made: Minted) => void; onClose: () => void }): ReactNode {
  const { store } = useApp();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (name.trim() === "" || busy) return;
    setBusy(true);
    setError(null);
    try {
      onMade({ name: name.trim(), ticket: await store.client.addMachine(name.trim()) });
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(errorText(cause));
      setBusy(false);
    }
  };
  return (
    <Modal title="Add a machine" onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3">
        <Field label="Machine name" hint={`A ${AGENT_HOST_OS} computer your agents are to work on.`} error={error}>
          {({ id, describedBy }) => (
            <input id={id} aria-describedby={describedBy} {...VERBATIM_FIELD} autoFocus value={name} onChange={(event) => setName(event.target.value)} className={`${FIELD} w-full`} />
          )}
        </Field>
        <div className="flex justify-end">
          <Button type="submit" tone="primary" disabled={name.trim() === "" || busy}>Get the command</Button>
        </div>
      </form>
    </Modal>
  );
}

function Waiting({ minted, onAgain, onAgent, onClose }: { minted: Minted; onAgain: (next: Minted) => void; onAgent: (machineId: string) => void; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const { ticket, name } = minted;
  const machine = state.machines.find((one) => one.id === ticket.machineId);
  const online = machine?.online === true;
  const [wasOnline] = useState(online);
  const away = useRef(!online);
  const [linked, setLinked] = useState(false);
  const ready = useReady(ticket.machineId, linked && online);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const next = linkStep(away.current, online);
    away.current = next.away;
    if (!next.linked) return;
    setLinked(true);
    void store.refreshAgents();
  }, [online, store]);
  useEffect(() => {
    if (linked) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
      void store.refreshMachines();
    }, WAIT_MS);
    return () => window.clearInterval(timer);
  }, [linked, store]);

  const command = installCommand(controlPlaneOrigin(), ticket.code);
  const expired = now >= ticket.expiresAt;
  const agents = machine?.harnesses.map((one) => one.name).join(", ") ?? "";

  if (linked) {
    const bare = lacksRuntime(ready, online, machine?.harnesses.length ?? 0);
    const setUp = (): void => {
      onClose();
      go(href.machine(ticket.machineId));
    };
    return (
      <Modal
        title={`${name} is connected`}
        onClose={onClose}
        footer={
          bare ? (
            <Button tone="primary" autoFocus onClick={setUp}>Set up an agent</Button>
          ) : rightsOf(state.workspace?.role).write ? (
            <Button tone="primary" autoFocus onClick={() => onAgent(ticket.machineId)}>Add an agent</Button>
          ) : undefined
        }
      >
        <p role="status" className="text-sm">
          {bare ? `${NO_RUNTIME} yet. Install one and sign it in.` : agents === "" ? "No agent program was found on it yet." : `It can run: ${agents}.`}
        </p>
      </Modal>
    );
  }
  return (
    <Modal title={`Set up ${name}`} onClose={onClose}>
      {expired ? (
        <div className="flex flex-col items-start gap-3">
          <p role="status" className="text-sm">This code has expired.</p>
          <Button onClick={() => void store.act(async () => onAgain({ name, ticket: await store.client.enrollMachine(ticket.machineId) }))}>Make a new code</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm">Run this on the {AGENT_HOST_OS} computer.</p>
          <pre tabIndex={0} aria-label="Install command" className="rounded-md bg-raised p-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere select-all">{command}</pre>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button autoFocus onClick={() => copy(command, "Command")}>
              <Icon as={Copy} size={13} />
              Copy
            </Button>
            <span className="text-xs text-muted">
              Single use, good until {new Date(ticket.expiresAt).toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit" })} ({enrollmentExpiryText(ticket.expiresAt, now)}). Shown once.
            </span>
          </div>
          <p role="status" className="flex items-center gap-2 text-sm text-muted">
            <Spinner />
            {wasOnline ? "It is connected now. Waiting for it to link again…" : "Waiting for it…"}
          </p>
        </div>
      )}
    </Modal>
  );
}

function Rename({ machine, onDone }: { machine: OwnMachine; onDone: () => void }): ReactNode {
  const { store } = useApp();
  const [value, setValue] = useState(machine.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const next = value.trim();
    if (next === "" || busy) return;
    if (next === machine.name) return onDone();
    setBusy(true);
    setError(null);
    try {
      await store.client.renameMachine(machine.id, next);
      onDone();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(errorText(cause));
      setBusy(false);
    }
  };
  return (
    <form
      onSubmit={(event) => void submit(event)}
      onKeyDown={(event) => {
        if (event.key === "Escape") onDone();
      }}
      className="flex w-full flex-wrap items-end gap-2"
    >
      <Field label="Machine name" error={error} className="min-w-0 flex-1 basis-40">
        {({ id, describedBy }) => (
          <input
            id={id}
            aria-describedby={describedBy}
            {...VERBATIM_FIELD}
            autoFocus
            value={value}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setValue(event.target.value)}
            className={`${FIELD} w-full`}
          />
        )}
      </Field>
      <Button type="submit" size="sm" disabled={value.trim() === "" || busy}>Save</Button>
      <Button size="sm" tone="ghost" onClick={onDone}>Cancel</Button>
    </form>
  );
}

function Remove({ machine, onClose, onDone }: { machine: OwnMachine; onClose: () => void; onDone: () => void }): ReactNode {
  const { store, state } = useApp();
  const [busy, setBusy] = useState(false);
  const remove = async (): Promise<void> => {
    setBusy(true);
    if (await store.act(() => store.client.removeMachine(machine.id))) onDone();
    else setBusy(false);
  };
  return (
    <Modal
      title={`Remove ${machine.name}?`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <DangerButton icon={Trash2} disabled={busy} onClick={() => void remove()}>Remove</DangerButton>
        </>
      }
    >
      <p className="text-sm">{removalWords(state.agents.filter((agent) => agent.machineId === machine.id && agent.archived !== true))}</p>
      <p className="mt-2 text-xs text-muted">It is taken off your account, in every workspace, and would have to be added again.</p>
    </Modal>
  );
}
