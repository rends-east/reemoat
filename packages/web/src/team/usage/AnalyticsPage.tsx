import { Card, FormGroup, FormRow, QuietPick, Skeleton, Tabs, Text, useSettled } from "@reemoat/ui";
import { Box, Calendar } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Icon } from "../../ui/bits";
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
import { projectItems } from "../projects/picks";
import { useOrderedProjects } from "../projects/FolderTree";
import { ProjectIcon } from "../projects/ProjectIcon";

const TABS = { usage: "Usage", errors: "Errors" };

export function AnalyticsPage({ machineId }: { machineId: string | null }): ReactNode {
  const { state } = useApp();
  const [days, setDays] = useState("30");
  const [projectId, setProjectId] = useState("");
  const [tab, setTab] = useState<keyof typeof TABS>("usage");
  const machine = state.machines.find((one) => one.id === machineId);
  const project = state.projects.find((one) => one.id === projectId);
  const ordered = useOrderedProjects();
  const read = useAnalytics({ days: Number(days), ...(projectId !== "" && { projectId }), ...(machineId !== null && { machineId }) });
  const settled = useSettled(read.data !== null || read.failed !== null);
  const projects = [{ value: "", label: "All projects" }, ...projectItems(ordered)];

  return (
    <>
      <PageHeader
        title={
          <>
            <span className="max-w-[65%] shrink-0">{machineId === null ? "Analytics" : `Analytics of ${machine?.name ?? "a machine"}`}</span>
            <span className="flex overflow-visible!">
              <QuietPick
                look="head"
                label="Project"
                title="Project"
                value={projectId}
                items={projects}
                onChange={setProjectId}
                search={projects.length > 8}
                trigger={
                  <>
                    {project === undefined ? <Icon as={Box} size={16} /> : <ProjectIcon project={project} size={16} />}
                    <span className="truncate max-sm:sr-only">{project?.name ?? "All projects"}</span>
                  </>
                }
              />
            </span>
          </>
        }
      >
        <QuietPick
          look="head"
          align="right"
          label="Period"
          title="Period"
          value={days}
          items={PERIODS.map((one) => ({ value: String(one), label: periodName(one) }))}
          onChange={setDays}
          trigger={
            <>
              <Icon as={Calendar} size={16} />
              <span className="whitespace-nowrap">{periodName(Number(days))}</span>
            </>
          }
        />
      </PageHeader>
      <PageBody wide>
        <Tabs label="What to show" items={(Object.keys(TABS) as (keyof typeof TABS)[]).map((one) => ({ value: one, label: TABS[one] }))} value={tab} onChange={setTab} idOf={(one) => `analytics-${one}`} />
        <div id="analytics-panel" className="sm:-mx-1" role="tabpanel" aria-labelledby={`analytics-${tab}`}>
          {read.failed !== null && <Retry onRetry={read.retry}>{read.failed}</Retry>}
          {!settled ? (
            <Skeleton rows={4} />
          ) : read.data === null ? null : read.data.totals.runs === 0 && read.data.totals.failed === 0 && read.data.totals.cancelled === 0 ? (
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
        <Card><MeasureChart name={`${MEASURE_NAME[measure]} ${data.days >= 90 ? "by week" : "by day"}`} measure={measure} buckets={by} /></Card>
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
          <FormGroup><FormRow label={<Text tone="muted">No run here reported its tokens.</Text>} /></FormGroup>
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
      {of.costUsd !== null && of.priced < of.runs && <span className="sr-only">at least </span>}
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
