import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, DangerButton, Skeleton, TwoStep } from "../../ui/bits";
import { Square } from "lucide-react";
import { Retry } from "../automation/Fields";
import { useApp } from "../context";
import { ago, duration } from "../parts";
import { rightsOf } from "../roles";
import { href } from "../route";
import { CAUSE_WORD, RUN_WORD } from "../task/RunBlock";
import type { AgentDetail } from "../types";
import type { AgentRun } from "./api";
import { runErrorWords, runUsageWords } from "../usage/model";
import { mayOf } from "./model";

const PAGE = 50;

const open = (run: AgentRun): boolean => run.status === "queued" || run.status === "claimed" || run.status === "waiting_folder" || run.status === "running";

export function RunsTab({ agent }: { agent: AgentDetail }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const tick = state.agentTicks.get(agent.id) ?? 0;
  const [pages, setPages] = useState(1);
  const [held, setHeld] = useState<{ runs: AgentRun[]; next: string | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [armed, setArmed] = useState(false);
  const write = rightsOf(state.workspace?.role).write;

  // The pages shown are read again whole, so that a run that moved is not left as it was.
  useEffect(() => {
    let live = true;
    const load = async (): Promise<void> => {
      const runs: AgentRun[] = [];
      let next: string | null = null;
      for (let page = 0; page < pages && (page === 0 || next !== null); page += 1) {
        const answer: { runs: AgentRun[]; next: string | null } = await store.client.agent.runs(w, agent.id, next, PAGE);
        runs.push(...answer.runs);
        next = answer.next;
      }
      if (live) {
        setHeld({ runs, next });
        setFailed(false);
      }
    };
    load().catch((cause) => {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else if (live) setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [store, w, agent.id, tick, pages, attempt]);

  const again = (): void => setAttempt((now) => now + 1);
  if (held === null) return failed ? <Retry onRetry={again}>The runs did not load.</Retry> : <Skeleton rows={3} />;
  const unfinished = held.runs.some(open);
  return (
    <div className="flex flex-col gap-2">
      {mayOf(agent).edit && unfinished && (
        <TwoStep
          armed={armed}
          onArm={setArmed}
          question="Stop every run of this agent? None can be resumed."
          act={{ label: "Cancel all", danger: true, icon: Square }}
          onAct={async () => {
            if (await store.act((id) => store.client.agent.cancelRuns(id, agent.id))) again();
          }}
          rest={
            <DangerButton icon={Square} size="sm" onClick={() => setArmed(true)}>
              Cancel all
            </DangerButton>
          }
        />
      )}
      {held.runs.length === 0 ? (
        <p className="text-sm text-muted">It has not run yet.</p>
      ) : (
        <ul className="divide-y divide-edge rounded-lg border border-edge">
          {held.runs.map((run) => (
            <li key={run.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
              <span className="min-w-0 flex-1 basis-40">
                {run.about === null ? (
                  <span className="block truncate text-sm text-faint">something you do not see</span>
                ) : (
                  <a href={run.about.type === "task" ? href.task(run.about.id) : run.about.type === "chat" ? href.chat(run.about.id) : href.doc(run.about.id)} className="block truncate text-sm underline-offset-2 hover:underline">
                    {run.about.title || "Untitled"}
                  </a>
                )}
                <span className="block text-2xs text-faint tabular-nums">
                  <span className={run.status === "failed" ? "font-medium text-danger" : ""}>{RUN_WORD[run.status]}</span>
                  {` · ${ago(run.queuedAt)}`}
                  {run.startedAt !== null && run.finishedAt !== null && ` · took ${duration(run.finishedAt - run.startedAt)}`}
                  {run.cause !== null && run.cause !== "retry" && ` · ${CAUSE_WORD[run.cause] ?? run.cause.replaceAll("_", " ")}`}
                </span>
                {run.about !== null && run.startedAt !== null && run.finishedAt !== null && <span className="block text-2xs text-faint tabular-nums">{runUsageWords(run.usage)}</span>}
                {run.error !== null && <span className="block text-2xs text-danger wrap-anywhere">{runErrorWords(run.error)}</span>}
              </span>
              {write && run.about !== null && open(run) && (
                <Button size="sm" tone="ghost" onClick={() => void store.cancelRun(run.id).then(again)}>Cancel</Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {held.next !== null && (
        <span>
          <Button size="sm" tone="ghost" onClick={() => setPages(pages + 1)}>Show more</Button>
        </span>
      )}
    </div>
  );
}
