import type { ReactNode } from "react";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import type { Run } from "../types";
import { NumberTable } from "./Chart";
import { useTaskUsage } from "./hooks";
import { costWords, countWords, coverageWords, timeWords, TOKEN_KINDS, tokenWords } from "./model";

const ENDED = ["succeeded", "failed", "cancelled"];

export function TaskUsageBlock({ taskId, runs }: { taskId: string; runs: readonly Run[] }): ReactNode {
  const { state } = useApp();
  const ended = runs.filter((run) => ENDED.includes(run.status)).map((run) => run.id).join(" ");
  const read = useTaskUsage(taskId, ended, ended !== "" && rightsOf(state.workspace?.role).write);
  const usage = read.data;
  if (usage === null || usage.finished === 0) return null;
  const tokens = usage.tokens;
  return (
    <section aria-label="Usage" className="mt-4 rounded-lg border border-edge p-3">
      <h2 className="text-sm font-semibold">Usage</h2>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
        <dt className="text-muted">Cost</dt>
        <dd>{costWords({ costUsd: usage.costUsd, priced: usage.priced, runs: usage.finished })}</dd>
        <dt className="text-muted">Tokens</dt>
        <dd className="wrap-anywhere">
          {tokenWords(tokens)}
          {tokens !== null && ` · ${TOKEN_KINDS.map((one) => `${one.name.toLowerCase()} ${countWords(tokens[one.key])}`).join(", ")}`}
        </dd>
        <dt className="text-muted">Run time</dt>
        <dd>{timeWords(usage.seconds)}</dd>
        <dt className="text-muted">Runs</dt>
        <dd>
          {usage.finished} finished, {coverageWords(usage.reported, usage.finished)}
        </dd>
      </dl>
      {usage.models.length > 0 && (
        <NumberTable
          label="Tokens by model"
          head={["Model", ...TOKEN_KINDS.map((one) => one.name)]}
          rows={usage.models.map((one) => [one.model === "" ? "Model not named" : one.model, ...TOKEN_KINDS.map((kind) => countWords(one.tokens[kind.key]))])}
        />
      )}
    </section>
  );
}
