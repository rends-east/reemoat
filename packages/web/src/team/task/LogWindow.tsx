import { Badge, Caption, Confirm, Dialog, DialogBody, DialogHead, Facts, Failure, Figures, Following, MoreMenu, Narrowing, Part, Pill, SearchInput, SideSection, Stack, Stat, Text, type MenuItem } from "@reemoat/ui";
import { zoneOf } from "../prefs";
import { Copy, Eraser, SquareTerminal } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { Spinner } from "../../ui/bits";
import { useApp } from "../context";
import { cutWords, wentOn, wentShort } from "../reasons";
import { machineName } from "./trouble";
import { useNow } from "../hooks";
import { AgentAvatar, copy, duration, useStatuses } from "../parts";
import { rightsOf } from "../roles";
import { href } from "../route";
import { mayOpenSession } from "../session/open";
import { GivenList } from "../skills/Given";
import { foldRun } from "../steps";
import { statusName } from "../statuses";
import { isActive, type Run } from "../types";
import { cachedWords, copySteps, costCell, errorDetail, findSteps, flatSteps, runLine, runTokens, STEP_KINDS, startedBy, stepKind, tokenCell, type StepKind } from "./model";
import { Branches } from "./Branches";
import { CAUSE_WORD, RUN_WORD } from "./RunBlock";
import { Steps } from "./Steps";

const TaskAppCalls = lazy(() => import("../apps/TaskAppCalls").then((module) => ({ default: module.TaskAppCalls })));

/** The kit's rule for a search: from 8 rows on. */
const SEARCH_FROM = 8;

const TONE = { live: "live", waiting: "wait", done: "plain", failed: "danger", stopped: "plain" } as const;

const Plain = ({ children }: { children: ReactNode }): ReactNode => <Text role="small" tone="muted" as="div" wrap>{children}</Text>;

const when = (at: number): string => new Date(at).toLocaleString("en", { dateStyle: "medium", timeStyle: "medium", timeZone: zoneOf() });

export function LogWindow({ run: opened, onClose }: { run: Run; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const statuses = useStatuses();
  const run = state.runs.get(opened.taskId)?.find((one) => one.id === opened.id) ?? opened;
  const active = isActive(run);
  const rights = rightsOf(state.workspace?.role);
  const now = useNow(run.status === "running");
  const [query, setQuery] = useState("");
  const [kinds, setKinds] = useState<ReadonlySet<StepKind>>(new Set());
  const [details, setDetails] = useState(false);
  const [clearing, setClearing] = useState(false);
  const events = state.events.get(run.id);

  useEffect(() => {
    void store.loadEvents(run.id);
  }, [store, run.id, run.lastEvent]);

  const steps = useMemo(() => flatSteps(foldRun(events ?? [], false).rows), [events]);
  const found = useMemo(() => findSteps(steps, query, kinds), [steps, query, kinds]);
  const present = STEP_KINDS.filter((kind) => steps.some((one) => stepKind(one) === kind.key));
  const tools = steps.filter((one) => one.kind === "tool").length;

  const agent = state.agents.find((one) => one.id === run.agentId);
  const name = agent?.name ?? "Agent";
  const said = (state.talk.get(run.taskId) ?? []).find((one) => one.type === "comment" && one.comment.id === (run.triggerCommentId ?? run.commentIds?.[0]));
  const words = startedBy(run, said?.type === "comment" ? said.comment.text : null, (key) => statusName(statuses, key));
  const machineCalled = machineName(state.machines, run.machineId);
  const went = wentOn(run, state.runs.get(run.taskId) ?? [], machineCalled);
  const line = runLine(run, null, agent?.name, went, machineCalled);
  const took = run.startedAt === null ? "—" : duration((run.finishedAt ?? now) - run.startedAt);
  const tokens = runTokens(run);
  const cached = cachedWords(tokens);
  const models = (run.usage?.models ?? []).map((one) => one.model).filter((one) => one !== "");
  const cleared = run.logCleared ?? null;
  const readsWhole = rights.people || agent?.toolDetails !== "restricted" || agent.owner?.id === state.me?.id;
  const clearable = !active && run.startedAt !== null && cleared === null && rights.write && readsWhole && run.taskId !== "";
  const person = (id: string): string => state.members.find((one) => one.userId === id)?.name ?? state.agents.find((one) => one.id === id)?.name ?? "somebody";
  const machine = state.machines.find((one) => one.id === run.machineId)?.name;
  const detail = run.error === null || went !== null || cutWords(run.error.code) !== null ? null : (errorDetail(run.error.message, line.words) ?? run.error.message);

  const menu: MenuItem[] = [
    { kind: "act", label: "Copy all", icon: Copy, disabled: steps.length === 0, onPick: () => copy(copySteps(steps, (seq) => events?.find((one) => one.seq === seq)?.at ?? null), "Log") },
    ...(run.sessionId !== null && mayOpenSession(state.machines, run.machineId)
      ? [{ kind: "act" as const, label: "Open the session", icon: SquareTerminal, onPick: () => void (window.location.hash = href.session(run.machineId, run.sessionId!)) }]
      : []),
    ...(clearable ? [{ kind: "act" as const, label: "Clear the log…", icon: Eraser, danger: true, onPick: () => setClearing(true) }] : []),
  ];

  const facts: [string, string | null][] = [
    ["Started by", run.startedBy === undefined ? null : person(run.startedBy)],
    ["Cause", run.cause === undefined || run.cause === "" ? null : (CAUSE_WORD[run.cause] ?? run.cause.replaceAll("_", " "))],
    ["Attempt", String(run.try ?? run.attempt)],
    ["Ended", went ?? (run.error === null ? null : cutWords(run.error.code, machineCalled))],
    ["Machine", machine ?? null],
    ["Model", models.length === 0 ? null : models.join(", ")],
    ["Created", when(run.queuedAt)],
    ["Started", run.startedAt === null ? null : when(run.startedAt)],
    ["Ended", run.finishedAt === null ? null : when(run.finishedAt)],
  ];

  const toggle = (key: StepKind): void => {
    const next = new Set(kinds);
    if (!next.delete(key)) next.add(key);
    setKinds(next);
  };
  const filtering = query.trim() !== "" || kinds.size > 0;

  return (
    <>
      <Dialog title={name} width="lg" tall onClose={onClose}>
        <DialogHead lead={<AgentAvatar agent={agent} size={24} />} actions={<MoreMenu label="Log actions" items={menu} />} />
        <DialogBody>
          <Caption words={words} mark={<Badge tone={TONE[line.state]}>{run.cancelling && active ? "Stopping" : went !== null ? wentShort(went) : RUN_WORD[run.status]}</Badge>} />
          <Figures across={rights.write ? 3 : 2}>
            <Stat label="Duration" value={took} />
            {rights.write && <Stat label="Cost" value={costCell(run.usage?.costUsd)} note={tokens === null ? undefined : `${tokenCell(tokens)} tokens${cached === null ? "" : ` · ${cached}`}`} />}
            <Stat label="Steps" value={cleared === null ? steps.length : "—"} note={cleared === null ? `${tools} ${tools === 1 ? "tool" : "tools"}` : undefined} />
          </Figures>
          {steps.length >= SEARCH_FROM && (
            <Narrowing
              search={<SearchInput label="Search the steps" placeholder="Search the steps" value={query} onChange={setQuery} />}
              picks={
                present.length > 1
                  ? present.map((kind) => (
                      <Pill key={kind.key} selected={kinds.has(kind.key)} onClick={() => toggle(kind.key)}>
                        {kind.name}
                      </Pill>
                    ))
                  : null
              }
              count={filtering ? `${found.length} of ${steps.length} ${steps.length === 1 ? "step" : "steps"}` : null}
            />
          )}
          <Following on={active} mark={events?.length ?? 0}>
            {events === undefined && cleared === null ? (
              <Spinner />
            ) : steps.length === 0 ? (
              <Text role="small" tone="muted" as="p">
                {active ? "Nothing yet." : cleared !== null ? `The log was cleared by ${person(cleared.by)}.` : "No steps were recorded."}
              </Text>
            ) : found.length === 0 ? (
              <Text role="small" tone="muted" as="p">No steps match.</Text>
            ) : (
              <Steps rows={found} />
            )}
          </Following>
          <Part>
            <SideSection title="Details" open={details} onToggle={() => setDetails(!details)}>
              <Stack gap="s">
                <Facts rows={facts} />
                <Branches run={run} box={Plain} />
                {detail !== null && <Failure code={run.error!.code.replaceAll("_", " ")}>{detail}</Failure>}
                {run.given != null && <GivenList given={run.given} />}
                {run.taskId !== "" && (
                  <Suspense fallback={null}>
                    <TaskAppCalls taskId={run.taskId} runId={run.id} seen={run.lastEvent} />
                  </Suspense>
                )}
              </Stack>
            </SideSection>
          </Part>
        </DialogBody>
      </Dialog>
      {clearing && (
        <Confirm
          title="Clear the log of this run?"
          confirm="Clear"
          danger
          onClose={() => setClearing(false)}
          onConfirm={() => {
            void store.clearLog(run.id);
            setClearing(false);
          }}
        >
          <Text role="body">Its result stays; the steps are gone for good.</Text>
        </Confirm>
      )}
    </>
  );
}
