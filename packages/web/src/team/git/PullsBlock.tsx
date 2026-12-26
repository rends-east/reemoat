import { Unlink } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, IconButton, TwoStep } from "../../ui/bits";
import { CHECKBOX } from "../../ui/kit/Field";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { useStatuses } from "../parts";
import { statusName as nameIn } from "../statuses";
import { rightsOf } from "../roles";
import type { Task } from "../types";
import { useGit } from "./hooks";
import { LinkPull } from "./LinkPull";
import { Outside, PullMark } from "./Marks";
import { autoLine, blockTitle, isMergeRequest, pullNumber, refusalWords, sizeWords, staleWords, switchShown, verdict, type Tone } from "./model";
import type { Pull, TaskPulls } from "./types";

const FIRST = 3;
const TONE: Record<Tone, string> = { good: "text-brand", bad: "text-danger", warn: "text-fg", quiet: "text-muted", done: "text-muted" };

export function PullsBlock({ task }: { task: Task }): ReactNode {
  const { store, state } = useApp();
  const git = useGit();
  const statuses = useStatuses();
  const statusName = (id: string): string => nameIn(statuses, id);
  const [all, setAll] = useState(false);
  const [linking, setLinking] = useState(false);
  const held = git.pulls.get(task.id);
  const { epoch } = git;
  const hidden = state.workspace?.github?.sidebar === false;
  useEffect(() => {
    if (!hidden) void store.git.loadPulls(task.id);
  }, [store, task.id, hidden, epoch]);
  if (hidden || held === undefined || held === "failed" || held.pulls.length === 0) return null;

  const writes = rightsOf(state.workspace?.role).write;
  const change = async (work: (w: string) => Promise<TaskPulls>): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined) return;
    try {
      store.git.said(task.id, await work(w));
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else toast("error", refusalWords(cause));
    }
  };
  const unlink = (pull: Pull): Promise<void> => change((w) => store.client.git.unlink(w, task.id, pull.id));
  const said = held.autoComplete;
  const line = autoLine(said, held.pulls, statusName);
  const title = blockTitle(held.pulls);
  const shown = all ? held.pulls : held.pulls.slice(0, FIRST);

  return (
    <section aria-label={title} className="mt-6">
      <div className="mb-2 flex items-center gap-2">
        <h2 className="min-w-0 flex-1 text-base font-semibold">{title}</h2>
        {writes && <Button size="sm" tone="ghost" onClick={() => setLinking(true)}>Link by address</Button>}
      </div>
      <ul className="divide-y divide-edge rounded-lg border border-edge">
        {shown.map((pull) => (
          <Row key={pull.id} pull={pull} writes={writes} onUnlink={() => unlink(pull)} />
        ))}
      </ul>
      {held.pulls.length > FIRST && (
        <Button size="sm" tone="ghost" className="mt-1" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${held.pulls.length - FIRST} more`}</Button>
      )}
      {(line.words !== null || switchShown(said)) && (
        <div className="mt-2 flex flex-col gap-1 text-xs text-muted">
          {line.words !== null && (
            <p className="flex flex-wrap items-center gap-2">
              <span>{line.words}</span>
              {writes && line.unlink !== null && <Button size="sm" onClick={() => void unlink(line.unlink!)}>Unlink {pullNumber(isMergeRequest(line.unlink), line.unlink.number)}</Button>}
            </p>
          )}
          {switchShown(said) && (
            <label className="flex min-h-9 items-center gap-2 text-sm text-fg">
              <input
                type="checkbox"
                className={CHECKBOX}
                checked={!said.issueDisabled}
                disabled={!writes}
                onChange={(event) => {
                  const disabled = !event.target.checked;
                  void change((w) => store.client.git.setAutoComplete(w, task.id, disabled));
                }}
              />
              <span>Move to {statusName(said.targetStatus!)} when merged</span>
            </label>
          )}
        </div>
      )}
      {linking && <LinkPull taskId={task.id} merge={title === "Merge requests"} onClose={() => setLinking(false)} />}
    </section>
  );
}

function Row({ pull, writes, onUnlink }: { pull: Pull; writes: boolean; onUnlink: () => Promise<void> }): ReactNode {
  const [armed, setArmed] = useState(false);
  const merge = isMergeRequest(pull);
  const name = `${pull.repo}${pullNumber(merge, pull.number)}`;
  const said = verdict(pull);
  const stale = staleWords(pull);
  const size = sizeWords(pull);
  return (
    <li className="flex flex-wrap items-start gap-x-2 px-3 py-2">
      <span className="mt-0.5 flex">
        <PullMark state={pull.state} merge={merge} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm wrap-anywhere">
          <Outside url={pull.url}>{pull.title}</Outside>
        </p>
        <p className="text-xs text-faint wrap-anywhere">
          {name}
          {pull.author !== "" && ` by ${pull.author}`}
          {size !== null && <span className="tabular-nums"> · {size}</span>}
        </p>
        {said !== null && (
          <p className={`text-xs wrap-anywhere ${TONE[said.tone]} ${stale === null ? "" : "opacity-60"}`}>
            {said.words}
            {stale !== null && <span className="text-faint"> · {stale}</span>}
          </p>
        )}
      </div>
      {writes && (
        <TwoStep
          armed={armed}
          onArm={setArmed}
          question="Unlink it? It will not link itself again."
          act={{ label: "Unlink" }}
          onAct={onUnlink}
          rest={<IconButton icon={Unlink} label={`Unlink ${name}`} size="sm" onClick={() => setArmed(true)} />}
          className={armed ? "basis-full" : ""}
        />
      )}
    </li>
  );
}
