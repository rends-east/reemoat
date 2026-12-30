import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Confirm, Button as KitButton, Inline, List, ListRow, Stack, Text } from "@reemoat/ui";
import { Skeleton } from "../../ui/bits";
import { Retry } from "../automation/Fields";
import { useApp } from "../context";
import { ago, duration } from "../parts";
import { href } from "../route";
import { CAUSE_WORD, RUN_WORD } from "../task/RunBlock";
import type { AgentDetail } from "../types";
import type { AgentRun } from "./api";
import { runErrorWords, runUsageWords } from "../usage/model";
import { mayOf } from "./model";
import { droppedWords, wentShort } from "../reasons";
import { wentAlong } from "./model";
import { machineName, TryNow, useTrouble } from "../task/trouble";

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
  const troubled = useTrouble();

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
  const current = state.agents.find((one) => one.id === agent.id) ?? agent;
  return (
    <Stack gap="s">
      {mayOf(agent).edit && unfinished && (
        <Inline justify="end">
          <KitButton size="sm" kind="danger" onClick={() => setArmed(true)}>Cancel all</KitButton>
        </Inline>
      )}
      {armed && (
        <Confirm
          title="Stop every run of this agent?"
          confirm="Cancel all"
          danger
          onClose={() => setArmed(false)}
          onConfirm={() => {
            setArmed(false);
            void store.act((id) => store.client.agent.cancelRuns(id, agent.id)).then((done) => done && again());
          }}
        >
          <Text as="p">None can be resumed.</Text>
        </Confirm>
      )}
      <List>
        {held.runs.length === 0 && <ListRow title={<span className="font-normal text-muted">It has not run yet.</span>} />}
        {held.runs.map((run) => {
          const trouble = troubled(run);
          const went = wentAlong(run, held.runs, machineName(state.machines, run.machineId));
          const dropped = droppedWords(run.error?.code, agent.name) !== null;
          return (
          <ListRow
            key={run.id}
            title={run.about === null ? <span className="text-faint">something you do not see</span> : run.about.title || "Untitled"}
            {...(run.about !== null && { href: run.about.type === "task" ? href.task(run.about.id) : run.about.type === "chat" ? href.chat(run.about.id) : href.doc(run.about.id) })}
            note={
              <>
                <span className="block tabular-nums">
                  <span className={run.status === "failed" && went === null ? "font-medium text-danger" : ""}>{went !== null ? wentShort(went) : trouble !== null ? (trouble.kind === "away" ? "Away" : "Held") : run.status === "cancelled" && dropped ? "Dropped" : RUN_WORD[run.status]}</span>
                  {run.startedBy != null && ` · by ${run.startedBy.name}`}
                  {` · ${ago(run.queuedAt)}`}
                  {run.startedAt !== null && run.finishedAt !== null && ` · took ${duration(run.finishedAt - run.startedAt)}`}
                  {run.cause !== null && run.cause !== "retry" && ` · ${CAUSE_WORD[run.cause] ?? run.cause.replaceAll("_", " ")}`}
                </span>
                {run.usage !== undefined && (run.about !== null || run.usage !== null) && run.startedAt !== null && run.finishedAt !== null && <span className="block tabular-nums">{runUsageWords(run.usage)}</span>}
                {run.error !== null && <span className={`block wrap-anywhere ${run.status === "failed" && went === null ? "text-danger" : ""}`}>{went ?? runErrorWords(run.error, agent.name, machineName(state.machines, run.machineId))}</span>}
                {trouble !== null && <span className="block wrap-anywhere">{trouble.then === null ? trouble.words : `${trouble.words}. ${trouble.then}`}</span>}
              </>
            }
          >
            {trouble?.kind === "held" && <TryNow agent={current} />}
            {run.canStop === true && open(run) && (
              <KitButton size="sm" kind="quiet" onClick={() => void store.cancelRun(run.id).then(again)}>Stop</KitButton>
            )}
          </ListRow>
          );
        })}
      </List>
      {held.next !== null && <KitButton kind="secondary" wide onClick={() => setPages(pages + 1)}>Show more</KitButton>}
    </Stack>
  );
}
