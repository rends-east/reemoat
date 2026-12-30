import { Text } from "@reemoat/ui";
import { DISK_HELD, sizeFree } from "../reasons";
import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Button, Empty, Icon } from "../../ui/bits";
import { AgentName } from "../agents/AgentLink";
import { useApp } from "../context";
import { MachineMenu } from "../people/Machines";
import { day, HEADING, PageBody, SECTION } from "../parts";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { MachineUsage } from "../usage/MachineUsage";
import type { Machine, OwnMachine } from "../types";
import { machineDaemon, type Health, type MachineDaemon } from "./daemon";
import { Part } from "./Part";
import { Runtimes } from "./Runtimes";
import { zoneOf } from "../prefs";

const Kept = lazy(() => import("./Kept").then((module) => ({ default: module.Kept })));
const ImportBoard = lazy(() => import("./ImportBoard").then((module) => ({ default: module.ImportBoard })));
const Providers = lazy(() => import("./Providers").then((module) => ({ default: module.Providers })));
const Plugins = lazy(() => import("./Plugins").then((module) => ({ default: module.Plugins })));
const Behaviour = lazy(() => import("./Behaviour").then((module) => ({ default: module.Behaviour })));
const Messaging = lazy(() => import("./Behaviour").then((module) => ({ default: module.Messaging })));
const SelfUpdate = lazy(() => import("./SelfUpdate").then((module) => ({ default: module.SelfUpdate })));
const ThisMachine = lazy(() => import("./ThisMachine").then((module) => ({ default: module.ThisMachine })));

const LOOK_MS = 15_000;

/** One of the reader's own machines; anybody else's, by address, is not here. */
export function MachinePage({ id }: { id: string }): ReactNode {
  const { store, state } = useApp();
  const machine = state.machines.find((one) => one.id === id);
  // A machine not yet linked is in the account's list alone.
  const [own, setOwn] = useState<OwnMachine | null | undefined>(undefined);
  const [renamed, setRenamed] = useState<string | null>(null);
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
        <Empty action={<Button size="sm" onClick={() => go(href.page("team", "runtimes"))}>Go to Machines</Button>}>This is not here.</Empty>
      </>
    );
  }
  const name = renamed ?? own?.name ?? machine?.name;
  if (name === undefined) return <PageHeader title="Machine" />;
  return <Mine key={id} id={id} name={name} machine={machine} enrolled={machine !== undefined || own?.enrolled === true} onRenamed={setRenamed} />;
}

function Mine({ id, name, machine, enrolled, onRenamed }: { id: string; name: string; machine: Machine | undefined; enrolled: boolean; onRenamed: (name: string) => void }): ReactNode {
  const { store, state } = useApp();
  const online = machine?.online === true;
  const daemon = useMemo<MachineDaemon>(() => machineDaemon(id, store.client.sessions), [store, id]);
  const [health, setHealth] = useState<Health | null>(null);
  // Bumped by a plugin's coming and going, so the runtimes it adds are read again.
  const [round, setRound] = useState(0);
  const changed = useCallback(() => setRound((held) => held + 1), []);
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
      <PageHeader
        title={
          <span className="flex min-w-0 items-center gap-1">
            <a href={href.page("team", "runtimes")} className="shrink-0 rounded-sm font-normal text-muted hover:text-fg">Machines</a>
            <Icon as={ChevronRight} size={14} className="shrink-0 text-faint" />
            <span className="min-w-0 truncate">{name}</span>
          </span>
        }
      >
        <MachineMenu id={id} name={name} enrolled={enrolled} onRenamed={onRenamed} />
      </PageHeader>
      <PageBody>
        <p className="text-sm wrap-anywhere text-muted">{[standing, since, online && health?.version !== undefined && `Reemoat ${health.version}`, machine?.disk != null && sizeFree(machine.disk.free)].filter(Boolean).join(" · ")}</p>
        {machine?.disk?.held === true && <Text as="p" tone="danger">{DISK_HELD}</Text>}
        <p className="mt-1 text-sm wrap-anywhere text-muted">
          {here.length === 0 ? "No agent of this workspace lives on it." : "Agents: "}
          {here.map((one, at) => (
            <Fragment key={one.id}>
              {at > 0 && ", "}
              <AgentName agent={one} />
            </Fragment>
          ))}
        </p>
        <section aria-label="Runtimes" className={SECTION}>
          <h2 className={`${HEADING} mb-2`}>Runtimes</h2>
          {online && machine !== undefined ? (
            <Runtimes key={round} machine={machine} daemon={daemon} />
          ) : (
            <p role="status" className="text-sm text-muted">
              {enrolled ? "This machine is offline. Start it to install agents or sign them in." : "Set this machine up from the Machines page first."}
            </p>
          )}
        </section>
        <Suspense fallback={null}>
          {online && machine !== undefined ? (
            <>
              <Part title="Model providers">
                <Providers key={round} daemon={daemon} />
              </Part>
              <Part title="Plugins">
                <Plugins daemon={daemon} onChanged={changed} />
              </Part>
              <Part title="Behaviour">
                <Behaviour daemon={daemon} machineId={id} name={name} />
              </Part>
            </>
          ) : (
            enrolled && (
              <section aria-label="Behaviour" className={SECTION}>
                <h2 className={`${HEADING} mb-2`}>Behaviour</h2>
                <p className="mb-2 text-sm text-muted">Model providers, plugins and the rest of its settings need the machine online.</p>
                <Messaging daemon={null} machineId={id} name={name} />
              </section>
            )
          )}
          {online && <Kept machineId={id} />}
          {online && (
            <Part title="Updates">
              <SelfUpdate daemon={daemon} told={machine?.update} />
            </Part>
          )}
          <Part title="This machine">
            <ThisMachine machineId={id} name={name} linked={machine !== undefined} health={online ? health : null} onRenamed={onRenamed} />
          </Part>
        </Suspense>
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

const stamp = (ms: number): string => new Date(ms).toLocaleString("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: zoneOf() });
