import { ListLink } from "@reemoat/ui";
import { Button as KitButton, List, ListRow, Confirm, Stack, Text } from "@reemoat/ui";
import type { TeamProcess, TeamStep } from "@reemoat/protocol";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Badge, Button, Empty, IconButton, Skeleton } from "../../ui/bits";
import type { MenuItem } from "../../ui/kit/menuModel";
import { MoreMenu } from "../MoreMenu";
import { useApp } from "../context";
import { PageBody, StatusMark, useStatuses } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { SettingsBody, SettingsCard, SettingsGroup } from "../settings/kit";
import { StatusList } from "../settings/StatusesSection";
import { useStatusName, useWho } from "./hooks";
import { defaultNext, handlerWords, PROBLEM_WORDS, refusalText } from "./model";
import { ProcessEditor } from "./ProcessEditor";

const list = (): void => go(href.processes);
const count = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;

export function ProcessesPage({ id }: { id: string | null }): ReactNode {
  const { store, state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const back = id === null ? undefined : <IconButton icon={ArrowLeft} label="All processes" size="bar" onClick={list} />;
  if (state.processes === null) {
    const waiting = state.processesFailed ? <Empty failed action={<Button size="sm" onClick={() => void store.loadProcesses()}>Retry</Button>}>The processes did not load.</Empty> : <Skeleton rows={3} />;
    if (id === null) return <SettingsBody title="Processes & statuses" wide>{waiting}</SettingsBody>;
    return (
      <>
        <PageHeader title="Process" back={back} />
        <PageBody>{waiting}</PageBody>
      </>
    );
  }
  if (id === "new" && writes) {
    return (
      <>
        <PageHeader title="New process" back={back} />
        <PageBody>
          <ProcessEditor process={null} onDone={(made) => go(made === null ? href.processes : href.process(made))} />
        </PageBody>
      </>
    );
  }
  if (id !== null) {
    const process = state.processes.find((one) => one.id === id);
    if (process !== undefined) return <One key={process.id} process={process} />;
    return (
      <>
        <PageHeader title="Process" back={back} />
        <PageBody>
          <p role="status" className="text-sm text-muted">This process is not here. It was deleted, or it is not shared with you.</p>
          <Button size="sm" className="mt-3" onClick={list}>All processes</Button>
        </PageBody>
      </>
    );
  }
  return (
    <SettingsBody
      title="Processes & statuses"
      note="A process says which statuses a project's tasks go through, who gets a task in each, and what they are told."
      wide
      actions={
        writes && (
          <Button size="sm" tone="primary" onClick={() => go(href.process("new"))}>
            <Plus size={14} aria-hidden="true" /> New process
          </Button>
        )
      }
    >
      <SettingsGroup>
        <SettingsCard>
          {state.processes.map((one) => (
            <ListLink key={one.id} href={href.process(one.id)}>
              <span className="min-w-0 flex-1 basis-40">
                <span className="block text-sm font-medium wrap-anywhere">{one.name}</span>
                {one.description !== "" && <span className="block text-xs text-muted wrap-anywhere">{one.description}</span>}
              </span>
              {one.steps.some((step) => step.problem !== null) && <Badge>Needs attention</Badge>}
              <span className="text-xs text-muted">{count(one.steps.length, "step")} · {count(one.projectIds.length, "project")}</span>
            </ListLink>
          ))}
          {state.processes.length === 0 && <p className="px-4 py-3 text-sm text-muted">No processes yet.</p>}
        </SettingsCard>
      </SettingsGroup>
      {writes && (
        <SettingsGroup title="Statuses">
          <StatusList writes={rightsOf(state.workspace?.role).settings} />
        </SettingsGroup>
      )}
    </SettingsBody>
  );
}

function One({ process }: { process: TeamProcess }): ReactNode {
  const { store, state } = useApp();
  const name = useStatusName();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = process.may.change;
  const projects = state.projects.filter((one) => process.projectIds.includes(one.id));
  const remove = async (): Promise<void> => {
    try {
      await store.client.processes.remove(state.workspace!.id, process.id);
      await store.loadProcesses();
      list();
    } catch (cause) {
      setError(refusalText(cause, name));
    }
  };
  return (
    <>
      <PageHeader back={<IconButton icon={ArrowLeft} label="All processes" size="bar" onClick={list} />} title={<span className="truncate">{process.name}</span>}>
        {change && !editing && <KitButton kind="primary" size="sm" onClick={() => setEditing(true)}>Edit process</KitButton>}
        {change && (!editing || !process.isDefault) && (
          <MoreMenu
            label="Process actions"
            items={[
              ...(editing ? [] : ([{ kind: "act", label: "Edit…", icon: Pencil, onPick: () => setEditing(true) }] satisfies MenuItem[])),
              ...(process.isDefault ? [] : ([{ kind: "line" }, { kind: "act", label: "Delete…", icon: Trash2, danger: true, onPick: () => (setError(null), setRemoving(true)) }] satisfies MenuItem[])),
            ]}
          />
        )}
      </PageHeader>
      <PageBody>
        {editing && change ? (
          <ProcessEditor process={process} onDone={() => setEditing(false)} />
        ) : (
          <>
            {process.description !== "" && <p className="mb-2 text-sm wrap-anywhere">{process.description}</p>}
            <p className="mb-3 text-xs text-muted">
              {process.isDefault ? "Used by projects with no process of their own. " : ""}
              {projects.length === 0 ? "No project uses it." : "Used by "}
              {projects.map((project, at) => (
                <span key={project.id}>
                  {at > 0 && ", "}
                  <a href={href.project(project.id)} className="underline underline-offset-2">{project.name}</a>
                </span>
              ))}
              {!change && " You may read it and not change it."}
            </p>
            <List>
              {process.steps.map((step) => (
                <StepShown key={step.status} process={process} step={step} />
              ))}
            </List>
          </>
        )}
      </PageBody>
      {removing && (
        <Confirm title={`Delete ${process.name}?`} confirm="Delete" danger onClose={() => setRemoving(false)} onConfirm={() => void remove()}>
          <Stack gap="xs">
            <Text as="p">Its instructions are lost. Tasks and statuses stay.</Text>
            {error !== null && <p role="alert"><Text tone="danger">{error}</Text></p>}
          </Stack>
        </Confirm>
      )}
    </>
  );
}

function StepShown({ process, step }: { process: TeamProcess; step: TeamStep }): ReactNode {
  const statuses = useStatuses();
  const name = useStatusName();
  const who = useWho();
  const handled = step.handler.type !== "none";
  const next = step.next ?? (handled && !step.byInstructions ? defaultNext(statuses, process.steps.map((one) => one.status), step.status) : null);
  const route = (handled || step.next !== undefined || step.back !== undefined)
    ? `${step.byInstructions ? "Goes on as the instructions say." : next === null ? "" : `Next: ${name(next)}.`}${step.back !== undefined ? ` Back: ${name(step.back)}.` : ""}`.trim()
    : "";
  return (
    <ListRow
      lead={<StatusMark status={step.status} />}
      title={name(step.status)}
      aside={handled ? handlerWords(step.handler, who) : "Nobody is handed the task"}
      note={
        <>
          {step.instructions !== "" && <span className="block whitespace-pre-wrap wrap-anywhere">{step.instructions}</span>}
          {route !== "" && <span className="block">{route}</span>}
          {step.problem !== null && <Text as="span" role="small" tone="danger">{PROBLEM_WORDS[step.problem]}</Text>}
        </>
      }
    />
  );
}
