import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Button, Icon, Skeleton } from "../../../ui/bits";
import { useApp } from "../../context";
import { useNow } from "../../hooks";
import { ago, duration, HEADING } from "../../parts";
import { go, href } from "../../route";
import { waitsAcceptance } from "../../skills/model";
import { CAUSE_WORD, RUN_WORD } from "../../task/RunBlock";
import type { Agent, AgentDetail } from "../../types";
import { AgentAvatar } from "../Avatar";
import { Restore } from "../Restore";
import { mayOf, readyWords } from "../model";
import { AgentProps } from "./AgentProps";
import { firstLines, nowOf, weekOf, type Section } from "./model";
import { useRuns } from "./useRuns";

const RECENT = 5;

function Block({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <section aria-label={title} className="mt-7">
      <div className="mb-1.5 flex min-h-8 items-center gap-2 [@media(pointer:coarse)]:min-h-11">
        <h2 className={`${HEADING} flex-1`}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function More({ id, to, children }: { id: string; to: Section; children: ReactNode }): ReactNode {
  return (
    <a href={href.agentSection(id, to)} className="tap inline-flex min-h-8 items-center gap-0.5 rounded-md px-2 text-xs text-muted hover:bg-raised hover:text-fg [@media(pointer:coarse)]:min-h-11">
      {children}
      <Icon as={ChevronRight} size={12} />
    </a>
  );
}

/** What waits for the owner to accept: one row with its button, or nothing. */
function Waiting({ agent }: { agent: AgentDetail }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [count, setCount] = useState(0);
  const mine = agent.owner?.id === state.me?.id;
  useEffect(() => {
    if (!mine || agent.archived === true) return;
    let live = true;
    Promise.all([store.client.skills.links(w, agent.id), store.client.tools.links(w, agent.id)]).then(
      ([skills, tools]) => live && setCount(skills.filter(waitsAcceptance).length + tools.filter(waitsAcceptance).length),
      // The skills and tools sections say what went wrong.
      () => {},
    );
    return () => {
      live = false;
    };
  }, [store, w, agent.id, agent.archived, mine, state.skillTick, state.extensionTick, state.agentTicks.get(agent.id)]);
  if (count === 0) return null;
  return (
    <div role="status" className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-raised px-3 py-2">
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-brand" />
      <span className="min-w-0 flex-1 basis-48 text-sm">{count === 1 ? "One thing waits for you." : `${count} things wait for you.`}</span>
      <Button size="sm" onClick={() => go(href.agentWaiting(agent.id))}>Review</Button>
    </div>
  );
}

function SkillNames({ agent }: { agent: AgentDetail }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [names, setNames] = useState<string[] | null>(null);
  useEffect(() => {
    let live = true;
    store.client.skills.links(w, agent.id).then(
      (links) => live && setNames(links.filter((one) => one.enabled).map((one) => one.name)),
      // Not drawn: the skills section says what went wrong.
      () => live && setNames([]),
    );
    return () => {
      live = false;
    };
  }, [store, w, agent.id, state.skillTick, state.extensionTick]);
  if (names === null) return <Skeleton rows={1} />;
  return names.length === 0 ? <p className="text-sm text-muted">None given.</p> : <p className="text-sm wrap-anywhere">{names.join(" · ")}</p>;
}

export function Overview({ agent, detail, docked }: { agent: Agent; detail: AgentDetail | null; docked: boolean }): ReactNode {
  const { state } = useApp();
  const now = useNow(false);
  const may = mayOf(agent);
  const archived = agent.archived === true;
  const runs = useRuns(agent.id, detail !== null);
  const here = nowOf(agent.id, state.tasks);
  const why = readyWords(agent.ready);
  const week = runs !== null && runs !== "failed" ? weekOf(runs.runs, runs.more, now) : null;
  const text = detail === null ? null : firstLines(detail.instructions, 4);
  const panel = <AgentProps agent={agent} detail={detail} week={week} />;
  return (
    <div className="flex min-h-0 flex-1">
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-8">
          <div className="flex min-w-0 items-start gap-3">
            <AgentAvatar agent={agent} size={48} dim={archived || !agent.online} />
            <div className="min-w-0 flex-1">
              <h1 className="text-xl font-semibold wrap-anywhere">{agent.name}</h1>
              {agent.description !== undefined && agent.description !== "" && <p className="mt-1 text-sm wrap-anywhere">{agent.description}</p>}
              {why !== null && <p role="status" className={`mt-1 text-xs ${agent.ready?.state === "no" ? "text-danger" : "text-muted"}`}>{why}</p>}
              {!may.start && !archived && <p className="mt-1 text-xs text-muted">You may not start it: its owner decides who may.</p>}
            </div>
          </div>
          {archived && may.edit && <div className="mt-4 min-w-0 max-w-full"><Restore agent={agent} onDone={() => {}} /></div>}
          {detail !== null && <Waiting agent={detail} />}
          <Block title="Now">
            {here.doing.length === 0 && here.waiting === 0 ? (
              <p className="text-sm text-muted">{agent.load === "working" ? "It is working." : agent.load === "queued" ? "Work is queued." : "Nothing right now."}</p>
            ) : (
              <ul>
                {here.doing.map(({ task, since }) => (
                  <li key={task.id} className="flex min-h-9 items-center gap-2 text-sm">
                    <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-brand" />
                    <a href={href.task(task.id)} className="min-w-0 truncate hover:underline">{task.title}</a>
                    <span className="shrink-0 text-xs text-muted">started {ago(since)}</span>
                  </li>
                ))}
                {here.waiting > 0 && <li className="min-h-8 text-sm text-muted">{here.waiting} waiting to start</li>}
              </ul>
            )}
          </Block>
          {detail === null ? (
            <p className="mt-7 text-sm text-muted">Its owner has not let you start it, so how it is set up is not shown.</p>
          ) : (
            <>
              <Block title="Recent work" action={<More id={agent.id} to="runs">All runs</More>}>
                {runs === null ? (
                  <Skeleton rows={2} />
                ) : runs === "failed" ? (
                  <p className="text-sm text-muted">The runs did not load.</p>
                ) : runs.runs.length === 0 ? (
                  <p className="text-sm text-muted">It has not run yet.</p>
                ) : (
                  <ul className="divide-y divide-edge">
                    {runs.runs.slice(0, RECENT).map((run) => (
                      <li key={run.id} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-baseline sm:gap-x-3">
                        {run.about === null ? (
                          <span className="min-w-0 truncate text-sm sm:flex-1 text-faint">something you do not see</span>
                        ) : (
                          <a href={run.about.type === "task" ? href.task(run.about.id) : run.about.type === "chat" ? href.chat(run.about.id) : href.doc(run.about.id)} className="min-w-0 truncate text-sm sm:flex-1 hover:underline">
                            {run.about.title || "Untitled"}
                          </a>
                        )}
                        <span className="shrink-0 text-xs text-muted tabular-nums">
                          <span className={run.status === "failed" ? "font-medium text-danger" : ""}>{RUN_WORD[run.status]}</span>
                          {run.startedAt !== null && run.finishedAt !== null && ` · ${duration(run.finishedAt - run.startedAt)}`}
                          {` · ${ago(run.finishedAt ?? run.queuedAt)}`}
                          {run.cause !== null && run.cause !== "retry" && run.status === "queued" && ` · ${CAUSE_WORD[run.cause] ?? run.cause.replaceAll("_", " ")}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Block>
              <Block title="Instructions" action={may.edit && !archived ? <More id={agent.id} to="instructions">Edit</More> : <More id={agent.id} to="instructions">View</More>}>
                {text !== null && text.lines.length > 0 ? (
                  <p className="text-sm whitespace-pre-line wrap-anywhere text-muted">{text.lines.join("\n")}{text.more ? "\n…" : ""}</p>
                ) : (
                  <p className="text-sm text-muted">None written.</p>
                )}
              </Block>
              <Block title="Skills" action={<More id={agent.id} to="skills">{may.edit && !archived ? "Manage" : "All"}</More>}>
                <SkillNames agent={detail} />
              </Block>
            </>
          )}
          {!docked && <div className="mt-8 border-t border-edge pt-4">{panel}</div>}
        </div>
      </div>
      {docked && <aside aria-label="Properties" className="w-72 shrink-0 overflow-y-auto border-l border-edge p-4">{panel}</aside>}
    </div>
  );
}
