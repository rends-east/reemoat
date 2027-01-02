import { Button as KitButton, Dialog, DialogBody, DialogHead, Stack, Text } from "@reemoat/ui";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { AgentAvailability } from "../../wire";
import { makeStarter, starterRuntime } from "../agents/new/create";
import { firstMachine, usableMachines } from "../agents/new/steps";
import { useApp } from "../context";
import { keepsForChat, NEED_AGENT, needAgentLine } from "../first";
import { machineDaemon } from "../machine/daemon";
import { go, href, type Route } from "../route";
import { focusMessage, forgetForChat, landInChat, markForChat } from "./forChat";
import { heldWaiting, WAITING, waitingOwner } from "./waiting";
import { startWaiting, WaitingMaker } from "./WaitingAgent";

let open = false;
const listeners = new Set<() => void>();

const show = (next: boolean): void => {
  open = next;
  for (const listener of listeners) listener();
};

export const askForAgent = (): void => show(true);

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const KNOWN_WAIT_MS = 600;

export function NeedAgent({ route }: { route: Route }): ReactNode {
  const { state } = useApp();
  const shown = useSyncExternalStore(subscribe, () => open);
  useEffect(() => {
    show(false);
    if (!keepsForChat(route)) forgetForChat();
  }, [route.section, route.page, route.id]);
  const w = state.workspace?.id;
  const user = state.me?.id;
  if (w === undefined) return null;
  return (
    <>
      {user !== undefined && <WaitingMaker key={`${user}.${w}`} route={route} w={w} user={user} />}
      {shown && <Asking key={w} w={w} />}
    </>
  );
}

function Asking({ w }: { w: string }): ReactNode {
  const { store, state } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [known, setKnown] = useState<{ id: string; agents: AgentAvailability[] } | null>(null);
  const asked = useRef<{ id: string; answer: Promise<AgentAvailability[] | null> } | null>(null);
  const held = useRef(false);
  const alive = useRef(true);

  const usable = usableMachines(state.machines);
  const machine = firstMachine(usable.filter((one) => one.online && one.harnesses.length > 0), undefined);
  const runtime = machine === undefined ? undefined : starterRuntime(machine.harnesses, known?.id === machine.id ? known.agents : null);

  const look = (id: string): Promise<AgentAvailability[] | null> => {
    if (!usable.some((one) => one.id === id && one.mine)) return Promise.resolve(null);
    if (asked.current?.id === id) return asked.current.answer;
    const answer = machineDaemon(id, store.client.sessions)
      .client.agents()
      .then((got) => {
        if (alive.current) setKnown({ id, agents: got.agents });
        return got.agents;
      })
      .catch(() => null);
    asked.current = { id, answer };
    return answer;
  };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (machine !== undefined) void look(machine.id);
  }, [machine?.id]);

  const make = async (): Promise<void> => {
    if (machine === undefined || held.current) return;
    held.current = true;
    setBusy(true);
    setError(null);
    const answered = await Promise.race([look(machine.id), new Promise<null>((done) => window.setTimeout(() => done(null), KNOWN_WAIT_MS))]);
    const harness = starterRuntime(machine.harnesses, answered)?.id ?? "";
    const made = alive.current ? await makeStarter(store, w, machine.id, harness, () => alive.current) : null;
    held.current = false;
    if (!alive.current) return;
    if (made !== null && "agent" in made) {
      show(false);
      landInChat(made.agent.id);
      return;
    }
    setBusy(false);
    if (made !== null) setError("refused" in made ? made.refused : made.nameTaken);
  };

  const later = (): void => {
    if (state.me === null || state.me === undefined) return;
    startWaiting(store, w, state.me.id, false);
    show(false);
    go(href.chat(WAITING));
    window.setTimeout(() => focusMessage(), 0);
  };
  const auto = (): void => {
    const waits = state.me == null ? null : heldWaiting(waitingOwner(state.me.id, w));
    if (machine !== undefined && (waits === null || waits.done !== undefined)) void make();
    else later();
  };
  const myself = (): void => {
    markForChat(w);
    show(false);
    go(href.newAgent());
  };
  return (
    <Dialog title={NEED_AGENT.title} width="sm" onClose={() => show(false)} onSubmit={auto}>
      <DialogHead />
      <DialogBody>
        <Text as="p" wrap>
          {needAgentLine(usable, machine === undefined || runtime === undefined ? null : { machine: machine.name, runtime: runtime.name })}
        </Text>
        {error !== null && <Text as="p" role="small" tone="danger" wrap>{error}</Text>}
        <Stack gap="xs">
          <KitButton wide kind="primary" type="submit" autoFocus busy={busy}>{NEED_AGENT.basic}</KitButton>
          <KitButton wide filled disabled={busy} onClick={myself}>{NEED_AGENT.custom}</KitButton>
        </Stack>
      </DialogBody>
    </Dialog>
  );
}
