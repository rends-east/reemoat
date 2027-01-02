import { Empty, FormGroup, FormRow, IconButton, Section, Text } from "@reemoat/ui";
import { Plus } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { RuntimeMark } from "../agents/new/StepWhere";
import { useApp } from "../context";
import { AgentAvatar, day, PageBody } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { Trail } from "../shell/Trail";
import type { Machine } from "../types";

export function Theirs({ machine }: { machine: Machine }): ReactNode {
  const { store, state } = useApp();
  useEffect(() => void store.refreshMachines(), [store, machine.id]);
  const yours = state.agents.filter((one) => one.machineId === machine.id && one.archived !== true && one.owner?.id === state.me?.id);
  const adds = machine.usable === true && rightsOf(state.workspace?.role).write;
  const standing = machine.online ? "Online" : machine.offlineSince != null ? `Offline since ${day(machine.offlineSince)}` : "Offline";
  return (
    <>
      <PageHeader
        title={
          <Trail parent="Machines" to={href.page("team", "runtimes")}>
            <span className="min-w-0 truncate">{machine.name}</span>
          </Trail>
        }
      />
      <PageBody blocks>
        <Text as="p" tone="muted" wrap>{[machine.ownerName === undefined ? null : `${machine.ownerName}’s`, standing].filter(Boolean).join(" · ")}</Text>
        {machine.harnesses.length > 0 && (
          <Section title="Runtimes">
            <FormGroup>
              {machine.harnesses.map((one) => (
                <FormRow key={one.id} lead={<RuntimeMark id={one.id} name={one.name} />} label={one.name} />
              ))}
            </FormGroup>
          </Section>
        )}
        {(yours.length > 0 || adds) && (
          <Section title="Your agents" {...(adds && { action: <IconButton icon={Plus} flush label="Add an agent" onClick={() => go(href.newAgent({ on: machine.id }))} /> })}>
            <FormGroup>
              {yours.map((one) => (
                <FormRow key={one.id} lead={<AgentAvatar agent={one} size={16} />} label={one.name} onPress={() => go(href.agent(one.id))} />
              ))}
              {yours.length === 0 && <FormRow label={<Text tone="muted">None here yet.</Text>} />}
            </FormGroup>
          </Section>
        )}
        {machine.usable !== true && yours.length === 0 && machine.harnesses.length === 0 && <Empty>This machine is not open to you</Empty>}
      </PageBody>
    </>
  );
}
