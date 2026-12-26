import { Fragment, lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { Button, Empty, SETTINGS_HEADING, SETTINGS_SECTION } from "../../ui/bits";
import { AgentName } from "../agents/AgentLink";
import { useApp } from "../context";
import { day, PageBody } from "../parts";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { MachineUsage } from "../usage/MachineUsage";
import type { Machine, OwnMachine } from "../types";
import { machineDaemon, type Health, type MachineDaemon } from "./daemon";
import { Runtimes } from "./Runtimes";

const ImportBoard = lazy(() => import("./ImportBoard").then((module) => ({ default: module.ImportBoard })));

const LOOK_MS = 15_000;

/** One of the reader's own machines; anybody else's, by address, is not here. */
export function MachinePage({ id }: { id: string }): ReactNode {
  const { store, state } = useApp();
  const machine = state.machines.find((one) => one.id === id);
  // A machine not yet linked is in the account's list alone.
  const [own, setOwn] = useState<OwnMachine | null | undefined>(undefined);
  useEffect(() => {
    let gone = false;
    store.client
      .ownMachines()
      .then((list) => !gone && setOwn(list.find((one) => one.id === id && one.hidden !== true) ?? null))
      .catch(() => !gone && setOwn(null));
    return () => {
      gone = true;
    };
  }, [store, id, machine?.online]);
  useEffect(() => {
    void store.refreshMachines();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void store.refreshMachines();
    }, LOOK_MS);
    return () => window.clearInterval(timer);
  }, [store, state.workspace?.id]);

  if (machine?.mine === false || (machine === undefined && own === null)) {
    return (
      <>
        <PageHeader title="Machine" />
        <Empty action={<Button onClick={() => go(href.section("team"))}>Go to Team</Button>}>This is not here.</Empty>
      </>
    );
  }
  const name = own?.name ?? machine?.name;
  if (name === undefined) return <PageHeader title="Machine" />;
  return <Mine key={id} id={id} name={name} machine={machine} enrolled={machine !== undefined || own?.enrolled === true} />;
}

function Mine({ id, name, machine, enrolled }: { id: string; name: string; machine: Machine | undefined; enrolled: boolean }): ReactNode {
  const { store, state } = useApp();
  const online = machine?.online === true;
  const daemon = useMemo<MachineDaemon>(() => machineDaemon(id, store.client.sessions), [store, id]);
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    setHealth(null);
    if (!online) return;
    let gone = false;
    daemon
      .health()
      .then((next) => !gone && setHealth(next))
      .catch(() => {
        // The line then says no more than the server does.
      });
    return () => {
      gone = true;
    };
  }, [daemon, online]);
  const here = state.agents.filter((one) => one.machineId === id && one.archived !== true);
  const standing = online ? "Online" : !enrolled ? "Not set up yet" : "Offline";
  const since = online ? health?.startedAt != null && `running since ${stamp(health.startedAt)}` : machine?.offlineSince != null && `since ${day(machine.offlineSince)}`;

  return (
    <>
      <PageHeader title={name} />
      <PageBody>
        <p className="text-sm wrap-anywhere text-muted">{[standing, since, online && health?.version !== undefined && `Reemoat ${health.version}`].filter(Boolean).join(" · ")}</p>
        <p className="mt-1 text-sm wrap-anywhere text-muted">
          {here.length === 0 ? "No agent of this workspace lives on it." : "Agents: "}
          {here.map((one, at) => (
            <Fragment key={one.id}>
              {at > 0 && ", "}
              <AgentName agent={one} />
            </Fragment>
          ))}
        </p>
        <section aria-label="Runtimes" className={SETTINGS_SECTION}>
          <h2 className={`${SETTINGS_HEADING} mb-2`}>Runtimes</h2>
          {online && machine !== undefined ? (
            <Runtimes machine={machine} daemon={daemon} />
          ) : (
            <p role="status" className="text-sm text-muted">
              {enrolled ? "This machine is offline. Start it to install agents or sign them in." : "Set this machine up from the Team page first."}
            </p>
          )}
        </section>
        {online && machine !== undefined && (
          <Suspense fallback={null}>
            <ImportBoard machineId={id} daemon={daemon} />
          </Suspense>
        )}
        {machine !== undefined && <MachineUsage machineId={id} />}
      </PageBody>
    </>
  );
}

const stamp = (ms: number): string => new Date(ms).toLocaleString("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
