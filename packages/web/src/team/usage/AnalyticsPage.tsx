import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Skeleton, tabPill } from "../../ui/bits";
import { QuietPick } from "../../ui/kit/QuietPick";
import { Choice, Retry } from "../automation/Fields";
import { useApp } from "../context";
import { runtimeName } from "../machine/model";
import { PageBody } from "../parts";
import { Section } from "../people/TeamPage";
import { PageHeader } from "../shell/PageHeader";
import { Chart, NumberTable, ONE_FILL } from "./Chart";
import { useAnalytics } from "./hooks";
import {
  buckets, costShort, countWords, coverageWords, dayIn, failureShare, PERIODS, periodName, reasonName, TOKEN_KINDS, tokenWords, timeWords,
  type Analytics,
} from "./model";
import { MEASURE_NAME, MeasureChart, numberTiles, Tiles, type Measure } from "./parts";

const TABS = { usage: "Usage", errors: "Errors" };

export function AnalyticsPage({ machineId }: { machineId: string | null }): ReactNode {
  const { state } = useApp();
  const [days, setDays] = useState("30");
  const [projectId, setProjectId] = useState("");
  const [tab, setTab] = useState<keyof typeof TABS>("usage");
  const machine = state.machines.find((one) => one.id === machineId);
  const project = state.projects.find((one) => one.id === projectId);
  const read = useAnalytics({ days: Number(days), ...(projectId !== "" && { projectId }), ...(machineId !== null && { machineId }) });
  const projects = [{ value: "", label: "All projects" }, ...state.projects.map((one) => ({ value: one.id, label: one.name }))];

  const arrow = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next: keyof typeof TABS = tab === "usage" ? "errors" : "usage";
    setTab(next);
    document.getElementById(`analytics-${next}`)?.focus();
  };

  return (
    <>
      <PageHeader title={machineId === null ? "Analytics" : `Analytics of ${machine?.name ?? "a machine"}`} />
      <PageBody>
        <div className="flex flex-wrap items-center gap-x-4">
          <QuietPick
            label="Period"
            value={days}
            items={PERIODS.map((one) => ({ value: String(one), label: periodName(one) }))}
            onChange={setDays}
            trigger={<span className="truncate">{periodName(Number(days))}</span>}
          />
          <QuietPick
            label="Project"
            value={projectId}
            items={projects}
            onChange={setProjectId}
            search={projects.length > 8}
            trigger={<span className="truncate">{project?.name ?? "All projects"}</span>}
          />
        </div>
        <div role="tablist" aria-label="What to show" onKeyDown={arrow} className="mt-1 mb-4 flex gap-1">
          {(Object.keys(TABS) as (keyof typeof TABS)[]).map((one) => (
            <button key={one} id={`analytics-${one}`} type="button" role="tab" aria-selected={tab === one} aria-controls="analytics-panel" tabIndex={tab === one ? 0 : -1} onClick={() => setTab(one)} className={tabPill(tab === one)}>
              {TABS[one]}
            </button>
          ))}
        </div>
        <div id="analytics-panel" role="tabpanel" aria-labelledby={`analytics-${tab}`}>
          {read.failed !== null && <Retry onRetry={read.retry}>{read.failed}</Retry>}
          {read.data === null ? (
            read.failed === null && <Skeleton rows={4} />
          ) : read.data.totals.runs === 0 && read.data.totals.failed === 0 && read.data.totals.cancelled === 0 ? (
            <p className="text-sm text-muted">No runs in this period.</p>
          ) : tab === "usage" ? (
            <Usage data={read.data} />
          ) : (
            <Errors data={read.data} />
          )}
        </div>
      </PageBody>
    </>
  );
}

function Usage({ data }: { data: Analytics }): ReactNode {
  const { state } = useApp();
  const [measure, setMeasure] = useState<Measure>("cost");
  const by = buckets(data.series, data.days, dayIn(data.tz, Date.now()));
  const agent = (id: string | null): string => (id === null ? "Other agents" : (state.agents.find((one) => one.id === id)?.name ?? "An archived agent"));
  return (
    <>
      <Tiles tiles={numberTiles(data.totals)} />
      <p className="mt-2 text-xs text-muted">{coverageWords(data.totals.reported, data.totals.runs)}. Only runs given by reemoat are counted.</p>
      <Section title={data.days >= 90 ? "By week" : "By day"}>
        <div className="mb-2">
          <Choice label="Chart shows" names={MEASURE_NAME} value={measure} onChange={setMeasure} />
        </div>
        <MeasureChart name={`${MEASURE_NAME[measure]} ${data.days >= 90 ? "by week" : "by day"}`} measure={measure} buckets={by} />
      </Section>
      <Section title="By agent">
        <NumberTable
          label="By agent"
          head={["Agent", "Runs", "Tokens", "Cost", "Time"]}
          rows={data.agents.map((one) => [agent(one.agentId), one.runs, tokenWords(one.tokens), <Cost of={one} />, timeWords(one.seconds)])}
        />
      </Section>
      <Section title="By model">
        {data.models.length === 0 ? (
          <p className="text-sm text-muted">No run here reported its tokens.</p>
        ) : (
          <NumberTable
            label="By model"
            head={["Model", ...TOKEN_KINDS.map((one) => one.name)]}
            rows={data.models.map((one) => [
              <>
                {one.model === "" ? "Model not named" : one.model}
                <span className="block text-faint">{runtimeName(one.harness, state.machines)}</span>
              </>,
              ...TOKEN_KINDS.map((kind) => countWords(one[kind.key])),
            ])}
          />
        )}
      </Section>
    </>
  );
}

function Cost({ of }: { of: { costUsd: number | null; priced: number; runs: number } }): ReactNode {
  return (
    <>
      {costShort(of)}
      {of.costUsd !== null && of.priced < of.runs && <span className="block text-faint">price known for {of.priced} of {of.runs} runs</span>}
    </>
  );
}

function Errors({ data }: { data: Analytics }): ReactNode {
  const by = buckets(data.series, data.days, dayIn(data.tz, Date.now()));
  const { failed, succeeded } = data.totals;
  return (
    <>
      <Tiles
        tiles={[
          { name: "Failure share", value: failureShare(data.totals), note: "of runs that succeeded or failed" },
          { name: "Failed", value: String(failed) },
          { name: "Succeeded", value: String(succeeded) },
        ]}
      />
      <Section title={data.days >= 90 ? "Failed by week" : "Failed by day"}>
        <Chart
          name="Failed runs"
          series={[{ name: "Failed", ...ONE_FILL }]}
          columns={by.map((one) => ({ key: one.key, label: one.label, title: `${one.title}: ${one.numbers?.failed ?? 0} failed, share ${failureShare(one.numbers ?? { succeeded: 0, failed: 0 })}`, values: [one.numbers?.failed ?? 0] }))}
          format={(value) => String(Math.round(value * 10) / 10)}
          table={{ head: ["When", "Failed", "Share"], rows: by.flatMap((one) => (one.numbers === null ? [] : [[one.title, String(one.numbers.failed), failureShare(one.numbers)]])) }}
        />
      </Section>
      <Section title="Reasons">
        {data.failures.length === 0 ? (
          <p className="text-sm text-muted">Nothing failed in this period.</p>
        ) : (
          <NumberTable label="Reasons" head={["Reason", "Runs"]} rows={data.failures.map((one) => [reasonName(one.code), one.runs])} />
        )}
      </Section>
    </>
  );
}
