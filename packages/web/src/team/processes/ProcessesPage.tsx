import { ActionMenu, Badge, Button, Confirm, Empty, Inline, List, ListRow, RowActions, Skeleton, Stack, Text, type MenuItem } from "@reemoat/ui";
import type { TeamProcess, TeamStep } from "@reemoat/protocol";
import { Plus, RotateCw, Workflow } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { useApp } from "../context";
import { StatusMark } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { SettingsBody, SettingsGroup } from "../settings/kit";
import { SubPage } from "../settings/SubPage";
import { StatusList, StatusPage } from "../settings/StatusesSection";
import { startNew, TEMPLATE_NAME, templateSteps, type Template } from "./draft";
import { Runner } from "./HandlerMark";
import { useStatusName, useWho } from "./hooks";
import { draftOf, handlerWords, refusalText } from "./model";
import { NewStepStatus, ProcessPage, StepPage } from "./ProcessEditor";

const count = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;
const CHAIN_MAX = 8;

export function ProcessesPage({ id, sub = null }: { id: string | null; sub?: string | null }): ReactNode {
  const { store, state } = useApp();
  if (id === "status" && sub !== null) return <StatusPage which={sub} />;
  if (state.processes === null) {
    const waiting = state.processesFailed ? <Empty page act={{ icon: RotateCw, label: "Try again", onPress: () => void store.loadProcesses(), fill: true }}>The processes did not load</Empty> : <Skeleton rows={3} />;
    if (id === null) return <SettingsBody title="Processes & statuses" wide>{waiting}</SettingsBody>;
    return (
      <SubPage title="Process" back={href.processes} name="Processes">
        {waiting}
      </SubPage>
    );
  }
  if (id === null) return <Processes processes={state.processes} />;
  if (sub === "+status") return <NewStepStatus key={id} id={id} />;
  if (sub !== null) return <StepPage key={`${id}/${sub}`} id={id} step={decodeURIComponent(sub)} />;
  return <ProcessPage key={id} id={id} />;
}

function Chain({ steps }: { steps: readonly TeamStep[] }): ReactNode {
  const name = useStatusName();
  const who = useWho();
  return (
    <span className="relative block">
      <Inline gap="xs" wrap>
        {steps.slice(0, CHAIN_MAX).map((step) => {
          const faced = step.handler.type === "agent" || step.handler.type === "squad";
          return (
            <span key={step.status} title={faced ? `${name(step.status)} · ${handlerWords(step.handler, who)}` : name(step.status)}>
              <Inline gap="2xs">
                <StatusMark status={step.status} />
                {faced && <Runner handler={step.handler} />}
              </Inline>
            </span>
          );
        })}
        {steps.length > CHAIN_MAX && <Text role="caption" tone="muted">+{steps.length - CHAIN_MAX}</Text>}
      </Inline>
    </span>
  );
}

function Processes({ processes }: { processes: readonly TeamProcess[] }): ReactNode {
  const { store, state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const makes = rightsOf(state.workspace?.role).settings;
  const name = useStatusName();
  const anchor = useRef<HTMLSpanElement | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<TeamProcess | null>(null);
  const [error, setError] = useState<string | null>(null);
  const w = state.workspace?.id ?? "";

  const begin = (start?: Parameters<typeof startNew>[1]): void => {
    startNew(w, start);
    go(href.process("new"));
  };
  const copy = (process: TeamProcess): void => begin({ name: `${process.name} copy`.slice(0, 64), description: process.description, steps: draftOf(process.steps) });
  const template = (of: Template): MenuItem => ({ kind: "act", label: TEMPLATE_NAME[of], onPick: () => begin({ name: TEMPLATE_NAME[of], description: "", steps: templateSteps(of, state.statuses, makes) }) });
  const remove = async (process: TeamProcess): Promise<void> => {
    try {
      await store.client.processes.remove(w, process.id);
      await store.loadProcesses();
      setRemoving(null);
    } catch (cause) {
      setError(refusalText(cause, name));
    }
  };

  return (
    <SettingsBody
      title="Processes & statuses"
      wide
      actions={
        writes && processes.length > 0 && (
          <span ref={anchor}>
            <Button size="sm" kind="primary" icon={Plus} onClick={() => setAdding(!adding)}>New process</Button>
          </span>
        )
      }
    >
      {adding && (
        <ActionMenu
          anchor={anchor}
          label="New process"
          items={[
            { kind: "act", label: "Blank", onPick: () => begin() },
            template("build"),
            template("write"),
            { kind: "line" },
            { kind: "sub", label: "Copy of …", items: processes.map((one): MenuItem => ({ kind: "act", label: one.name, onPick: () => copy(one) })) },
          ]}
          onClose={() => setAdding(false)}
        />
      )}
      {processes.length === 0 && <Empty page act={writes ? { icon: Workflow, label: "Create a process", onPress: () => begin() } : undefined}>There are no processes yet</Empty>}
      {processes.length > 0 && <List label="Processes">
        {processes.map((one) => (
          <ListRow
            key={one.id}
            href={href.process(one.id)}
            title={
              <>
                <span className="block wrap-anywhere">{one.name}</span>
                <Chain steps={one.steps} />
              </>
            }
            aside={count(one.projectIds.length, "project")}
            {...(writes && {
              menu: (
                <RowActions
                  label={`Actions for ${one.name}`}
                  items={[
                    { kind: "act", label: "Duplicate", onPick: () => copy(one) },
                    ...(one.may.change && !one.isDefault ? ([{ kind: "line" }, { kind: "act", label: "Delete…", danger: true, onPick: () => (setError(null), setRemoving(one)) }] satisfies MenuItem[]) : []),
                  ]}
                />
              ),
            })}
          >
            {one.steps.some((step) => step.problem !== null) && <Badge>Needs attention</Badge>}
          </ListRow>
        ))}
      </List>}
      {writes && (
        <SettingsGroup title="Statuses" part>
          <StatusList writes={makes} />
        </SettingsGroup>
      )}
      {removing !== null && (
        <Confirm title={`Delete ${removing.name}?`} confirm="Delete" danger onClose={() => setRemoving(null)} onConfirm={() => void remove(removing)}>
          <Stack gap="xs">
            <Text as="p">Its instructions are lost. Tasks and statuses stay.</Text>
            {error !== null && <p role="alert"><Text tone="danger">{error}</Text></p>}
          </Stack>
        </Confirm>
      )}
    </SettingsBody>
  );
}
