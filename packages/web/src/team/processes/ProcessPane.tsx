import { ActionMenu, Button, Confirm, Float, FormGroup, FormRow, IconButton, Inline, MoreMenu, Stack, Text, type MenuItem } from "@reemoat/ui";
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { StatusMark, useStatuses } from "../parts";
import { go, href } from "../route";
import type { Project } from "../types";
import { Runner } from "./HandlerMark";
import { useHeldAddress } from "./draft";
import { useStatusName, useWho } from "./hooks";
import { draftOf, handled, handlerWords, refOf, refusalText, statusOfStep, stepsInput, type DraftStep } from "./model";
import { useChooses, useProjectProcess, useSwitching } from "./ProjectProcess";
import { StepForm } from "./StepForm";

/** Asked before the pane is shut with a changed step in it: true when it took over and runs `then` itself. */
export type LeaveGuard = MutableRefObject<((then: () => void) => boolean) | null>;

interface Edit {
  key: string;
  step: DraftStep;
  revision: number;
}

/** A project's process in the place of its properties: its steps, and one step deeper a step. */
export function ProcessPane({ project, at, onAt, onBack, guard }: { project: Project; at: string | null; onAt: (step: string | null) => void; onBack: () => void; guard: LeaveGuard }): ReactNode {
  const { store, state } = useApp();
  const statuses = useStatuses();
  const statusName = useStatusName();
  const who = useWho();
  const chooses = useChooses(project);
  const process = useProjectProcess(project);
  const switching = useSwitching(project);
  const may = process?.may.change === true || chooses;
  const [edit, setEdit] = useState<Edit | null>(null);
  const [scope, setScope] = useState<"all" | "only">("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ then: () => void } | null>(null);
  const [sharers, setSharers] = useState(false);
  const shared = useRef<HTMLDivElement | null>(null);

  const steps = process === undefined ? [] : draftOf(process.steps);
  const found = at === null ? undefined : steps.find((one) => one.status === at);
  const key = `${process?.id ?? ""}:${at ?? ""}`;
  const mine = edit !== null && edit.key === key ? edit : null;
  const step = mine?.step ?? found;
  const dirty = mine !== null && found !== undefined && JSON.stringify(stepsInput([mine.step])) !== JSON.stringify(stepsInput([found]));
  const leaving = (then: () => void): void => {
    if (dirty) setAsking({ then });
    else then();
  };
  const unsaved = useRef(dirty);
  unsaved.current = dirty;
  useHeldAddress(
    () => unsaved.current,
    (to) =>
      setAsking({
        then: () => {
          unsaved.current = false;
          window.location.hash = to;
        },
      }),
  );
  useEffect(() => {
    guard.current = (then) => (dirty ? (setAsking({ then }), true) : false);
    return () => void (guard.current = null);
  });
  if (process === undefined) return <Text tone="muted">{state.processesFailed ? "Did not load" : "Loading…"}</Text>;

  const drop = (): void => {
    setEdit(null);
    setError(null);
  };
  const back = (): void => leaving(() => (drop(), step === undefined ? onBack() : onAt(null)));
  const own = !process.may.change || scope === "only";
  const isShared = process.isDefault || process.projectIds.length > 1;
  const save = async (): Promise<void> => {
    if (mine === null || step === undefined) return;
    const w = state.workspace!.id;
    setBusy(true);
    setError(null);
    try {
      const next = steps.map((one) => (one.status === step.status ? step : one));
      if (own) {
        const { status: _status, newStatus: _newStatus, ...input } = stepsInput([step])[0]!;
        const made = await store.client.processes.copyFor(w, process.id, step.status, input, project.id);
        await Promise.all([store.refreshPeople(), store.refreshTasks(), store.loadProcesses()]);
        toast("ok", `Saved in ${made.name}`);
      } else {
        await store.client.processes.change(w, process.id, { steps: stepsInput(next), baseRevision: mine.revision });
        await store.loadProcesses();
        toast("ok", "Saved");
      }
      drop();
    } catch (cause) {
      setError(refusalText(cause, statusName));
      await store.loadProcesses();
    }
    setBusy(false);
  };

  const menu: MenuItem[] = [
    ...(chooses ? ([{ kind: "act", label: "Switch process…", onPick: switching.switching }] satisfies MenuItem[]) : []),
    ...(switching.sources.length > 0 ? ([{ kind: "act", label: "Copy from another project…", onPick: switching.copying }] satisfies MenuItem[]) : []),
    { kind: "act", label: "Edit the whole process", onPick: () => go(href.process(process.id)) },
  ];
  const sharing = state.projects.filter((one) => process.projectIds.includes(one.id));
  const title = step === undefined ? process.name : statusName(step.status);

  return (
    <section aria-label={step === undefined ? "Process" : `Step ${title}`}>
      <Stack gap="s" align="stretch">
        <Inline gap="xs">
          <IconButton icon={ArrowLeft} label={step === undefined ? "Back to properties" : "Back to the steps"} onClick={back} />
          <div className="min-w-0 flex-1 truncate" title={title}>
            <Text role="heading" as="h2">{title}</Text>
          </div>
          {step === undefined && <MoreMenu label="Process actions" items={menu} />}
        </Inline>
        {step === undefined ? (
          <>
            {process.projectIds.length > 1 && (
              <div ref={shared}>
                <Button size="sm" kind="quiet" expanded={sharers} haspopup="menu" onClick={() => setSharers(!sharers)}>Shared by {process.projectIds.length} projects</Button>
              </div>
            )}
            {sharers && <ActionMenu anchor={shared} label="Projects with this process" items={sharing.map((one) => ({ kind: "act", label: one.name, onPick: () => go(href.project(one.id)) }))} onClose={() => setSharers(false)} />}
            <FormGroup>
              {steps.map((one) => {
                const status = statusOfStep(statuses, one);
                const named = one.handler.type !== "none";
                return (
                  <FormRow
                    key={refOf(one)}
                    marker={false}
                    {...((handled(status) || named) && { onPress: () => onAt(one.status) })}
                    label={
                      <Inline gap="xs">
                        <StatusMark status={one.status} />
                        <span className="min-w-0 truncate" title={statusName(one.status)}>{statusName(one.status)}</span>
                      </Inline>
                    }
                    {...(named && {
                      value: (
                        <span className="block max-w-32" title={handlerWords(one.handler, who)}>
                          <Inline gap="2xs">
                            <Runner handler={one.handler} />
                            <span className="min-w-0 truncate">{handlerWords(one.handler, who)}</span>
                          </Inline>
                        </span>
                      ),
                    })}
                  />
                );
              })}
            </FormGroup>
          </>
        ) : (
          <>
            <StepForm
              key={key}
              w={state.workspace!.id}
              processId={process.id}
              projectId={project.id}
              steps={steps.map((one) => (one.status === step.status ? step : one))}
              wanted={step.status}
              problem={process.steps.find((one) => one.status === step.status)?.problem ?? null}
              may={may}
              words={statusName}
              onChange={(patch) => {
                setError(null);
                setEdit((held) => {
                  const was = held !== null && held.key === key ? held : { key, step, revision: process.revision };
                  return { ...was, step: { ...was.step, ...patch } };
                });
              }}
            />
            {may && (
              <Float>
                <Stack gap="xs" align="stretch">
                  {(isShared || !process.may.change) && chooses && (
                    <FormGroup>
                      {process.may.change && (
                        <FormRow kind="choose" chosen={!own} marker={false} label={process.isDefault ? "Everywhere Default is used" : `All ${process.projectIds.length} projects`} onPress={() => setScope("all")} />
                      )}
                      <FormRow kind="choose" chosen={own} marker={false} label={<span className="wrap-anywhere">Only {project.name}</span>} onPress={() => setScope("only")} />
                    </FormGroup>
                  )}
                  {error !== null && <p role="alert"><Text role="small" tone="danger">{error}</Text></p>}
                  <Button wide kind="finish" busy={busy} disabled={!dirty} onClick={() => void save()}>Save</Button>
                </Stack>
              </Float>
            )}
          </>
        )}
      </Stack>
      {switching.node}
      {asking !== null && (
        <Confirm title="Discard changes?" confirm="Discard" danger onClose={() => setAsking(null)} onConfirm={() => (setAsking(null), drop(), asking.then())}>
          <Text as="p">The step is not saved.</Text>
        </Confirm>
      )}
    </section>
  );
}
