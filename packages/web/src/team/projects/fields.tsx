import { CalendarDays, UserRound } from "lucide-react";
import { Unset, Inline } from "@reemoat/ui";
import type { ReactNode } from "react";
import { Icon, type DropdownItem } from "../../ui/bits";
import { QuietPick } from "../../ui/kit/QuietPick";
import { assigneeItems, AssigneeLabel } from "../board/Assign";
import { useApp } from "../context";
import { PRIORITY_NAME, PriorityMark } from "../parts";
import { dayWords } from "../ties";
import { PROJECT_STATUSES, type LeadType, type Priority, type Project, type ProjectStatus } from "../types";
import { late, progressOf, PROJECT_STATUS_NAME } from "./words";

export const READ = "flex min-h-9 items-center text-sm [@media(pointer:coarse)]:min-h-11";

export function Field({ name, children }: { name: string; children: ReactNode }): ReactNode {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2 py-1">
      <span className="text-xs text-muted">{name}</span>
      <div className="min-w-0 text-sm">{children}</div>
    </div>
  );
}

export function StatusPick({ value, writes, onChange }: { value: ProjectStatus; writes: boolean; onChange: (next: ProjectStatus) => void }): ReactNode {
  if (!writes) return <span className={READ}>{PROJECT_STATUS_NAME[value]}</span>;
  return (
    <QuietPick<ProjectStatus>
      label="Status"
      items={PROJECT_STATUSES.map((one) => ({ value: one, label: PROJECT_STATUS_NAME[one] }))}
      value={value}
      onChange={onChange}
      trigger={<span className="truncate">{PROJECT_STATUS_NAME[value]}</span>}
    />
  );
}

export function PriorityPick({ value, writes, onChange, bare = false }: { value: Priority; writes: boolean; onChange: (next: Priority) => void; bare?: boolean }): ReactNode {
  const empty = bare && value === "none";
  const shown = empty ? (
    <span title={PRIORITY_NAME.none} className="inline-flex">
      <PriorityMark priority="none" choice />
    </span>
  ) : (
    <>
      <PriorityMark priority={value} />
      <span className="truncate">{PRIORITY_NAME[value]}</span>
    </>
  );
  if (!writes) return <span className={`${READ} gap-2`}>{shown}</span>;
  return (
    <QuietPick<Priority>
      label="Priority"
      items={(Object.keys(PRIORITY_NAME) as Priority[]).map((one) => ({ value: one, label: PRIORITY_NAME[one], adornment: <PriorityMark priority={one} size={12} /> }))}
      value={value}
      onChange={onChange}
      trigger={shown}
      {...(empty && { className: "w-[calc(100%+1rem)]" })}
    />
  );
}

export type Lead = { leadType: LeadType | null; leadId: string | null };

export function LeadName({ leadType, leadId, chip = false }: Lead & { chip?: boolean }): ReactNode {
  const { state } = useApp();
  if (leadType === "person") return <AssigneeLabel agent={undefined} people={leadId === null ? [] : [leadId]} chip={chip} />;
  const agent = leadType === "agent" ? state.agents.find((one) => one.id === leadId) : undefined;
  if (agent !== undefined) return <AssigneeLabel agent={agent} chip={chip} />;
  return (
    <span className="min-w-0 text-muted">
      <Inline gap={chip ? "2xs" : "xs"}>
        <Icon as={UserRound} size={chip ? 12 : 16} />
        <span className="truncate">{leadId === null ? "No lead" : "An archived agent"}</span>
      </Inline>
    </span>
  );
}

export function LeadPick({ lead, writes, onChange, bare = false }: { lead: Lead; writes: boolean; onChange: (next: Lead) => void; bare?: boolean }): ReactNode {
  const { state } = useApp();
  if (!writes) return <span className={READ}><LeadName {...lead} /></span>;
  const [none, ...rest] = assigneeItems(state.agents, state.members, false, false, [], state);
  const items: DropdownItem<string>[] = [{ ...none!, label: "No lead" }, ...rest.map((one) => ({ ...one, description: null }))];
  const value = lead.leadId === null ? "" : lead.leadType === "person" ? `person:${lead.leadId}` : lead.leadId;
  return (
    <QuietPick
      label="Lead"
      items={items}
      search
      value={value}
      onChange={(next) => {
        if (next === value) return;
        if (next === "") onChange({ leadType: null, leadId: null });
        else if (next.startsWith("person:")) onChange({ leadType: "person", leadId: next.slice("person:".length) });
        else onChange({ leadType: "agent", leadId: next });
      }}
      trigger={bare && lead.leadId === null ? <Unset label="No lead" /> : <LeadName {...lead} />}
      {...(bare && lead.leadId === null && { look: "face" as const, className: "-ml-[0.59375rem]" })}
    />
  );
}

export function Progress({ project }: { project: Pick<Project, "progress"> }): ReactNode {
  const { done, total } = progressOf(project);
  if (total === 0) return <span className="text-xs text-faint">No tasks</span>;
  return (
    <span className="inline-flex items-center gap-2 text-xs text-muted tabular-nums">
      <span aria-hidden="true" className="h-1.5 w-16 overflow-hidden rounded-full bg-raised">
        <span className="block h-full bg-brand" style={{ width: `${(done / total) * 100}%` }} />
      </span>
      {done} of {total} done
    </span>
  );
}

export function Dates({ project }: { project: Pick<Project, "startOn" | "dueOn" | "status"> }): ReactNode {
  const { startOn, dueOn } = project;
  if (startOn === null && dueOn === null) return null;
  const overdue = late(project, Date.now());
  return (
    <span className={`inline-flex items-center gap-1 text-xs tabular-nums ${overdue ? "font-medium text-danger" : "text-muted"}`}>
      <Icon as={CalendarDays} size={12} />
      {startOn !== null && dueOn !== null ? `${dayWords(startOn)} to ${dayWords(dueOn)}` : dueOn !== null ? `Due ${dayWords(dueOn)}` : `Starts ${dayWords(startOn!)}`}
      {overdue && <span className="sr-only">overdue</span>}
    </span>
  );
}

export function ProgressRing({ project }: { project: Pick<Project, "progress"> }): ReactNode {
  const { done, total } = progressOf(project);
  if (total === 0) return null;
  const radius = 6.5;
  const around = 2 * Math.PI * radius;
  return (
    <span className="inline-flex items-center gap-2 text-xs tabular-nums">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" className="shrink-0 -rotate-90">
        <circle cx="8" cy="8" r={radius} fill="none" strokeWidth="2" className="stroke-edge-strong" />
        <circle cx="8" cy="8" r={radius} fill="none" strokeWidth="2" strokeLinecap="round" strokeDasharray={`${(done / total) * around} ${around}`} className="stroke-brand" />
      </svg>
      <span className="truncate">{done} of {total}</span>
    </span>
  );
}
