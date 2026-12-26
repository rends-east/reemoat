import { CalendarDays, Plus } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { ActionMenu, type MenuItem } from "../../ui/kit/ActionMenu";
import { Calendar } from "../../ui/kit/Calendar";
import { DayField } from "../../ui/kit/DayField";
import { todayOf } from "../../ui/kit/days";
import { Popover } from "../../ui/kit/Popover";
import { QuietPick } from "../../ui/kit/QuietPick";
import { ProjectProcess } from "../processes/ProjectProcess";
import { SMALL_HEADING } from "../parts";
import type { ProjectPatch } from "../api";
import { PropRow } from "../task/PropRow";
import type { Access, Project } from "../types";
import { LeadPick, PriorityPick, Progress, READ, StatusPick, type Lead } from "./fields";
import { ACCESS_NAME, accessItems, late, type ProjectCan } from "./words";

export const LEAD_FIELD = "project-lead";

/** A project's properties as rows: a muted name and the value as quiet text until touched. */
export function ProjectProps({
  project,
  can,
  access,
  onAccess,
  onSave,
  onLead,
  titled = true,
}: {
  project: Project;
  can: ProjectCan;
  access: boolean;
  onAccess: (next: Access) => void;
  onSave: (patch: ProjectPatch) => void;
  onLead: (lead: Lead) => void;
  titled?: boolean;
}): ReactNode {
  const today = todayOf(new Date());
  const [menu, setMenu] = useState(false);
  const [picking, setPicking] = useState<"startOn" | "dueOn" | null>(null);
  const adder = useRef<HTMLButtonElement | null>(null);
  const unset: { key: "startOn" | "dueOn"; label: string }[] = [
    ...(project.startOn === null ? [{ key: "startOn" as const, label: "Start" }] : []),
    ...(project.dueOn === null ? [{ key: "dueOn" as const, label: "Due" }] : []),
  ];
  const items: MenuItem[] = unset.map((one) => ({ kind: "act", label: one.label, icon: CalendarDays, onPick: () => setPicking(one.key) }));
  const overdue = late(project, Date.now());

  return (
    <section aria-label="Properties">
      {titled && <p className={`${SMALL_HEADING} mb-1`}>Properties</p>}
      <PropRow name="Status">
        <StatusPick value={project.status} writes={can.edit} onChange={(status) => onSave({ status })} />
      </PropRow>
      <PropRow name="Lead">
        <div id={LEAD_FIELD}>
          <LeadPick lead={project} writes={can.lead} onChange={onLead} />
        </div>
      </PropRow>
      <PropRow name="Priority">
        <PriorityPick value={project.priority} writes={can.edit} onChange={(priority) => onSave({ priority })} />
      </PropRow>
      {project.startOn !== null && (
        <PropRow name="Start">
          <DayField value={project.startOn} label="Start date" disabled={!can.edit} onChange={(startOn) => onSave({ startOn })} />
        </PropRow>
      )}
      {project.dueOn !== null && (
        <PropRow name="Due" title={overdue ? "Overdue" : undefined}>
          <DayField value={project.dueOn} label="Due date" disabled={!can.edit} tone={overdue ? "late" : "normal"} onChange={(dueOn) => onSave({ dueOn })} />
        </PropRow>
      )}
      <PropRow name="Process">
        <ProjectProcess key={project.id} project={project} />
      </PropRow>
      <PropRow name="Access">
        {access ? (
          <QuietPick<Access>
            label={`Who sees ${project.name}`}
            items={accessItems}
            value={project.access}
            onChange={onAccess}
            trigger={<span className="truncate">{ACCESS_NAME[project.access]}</span>}
          />
        ) : (
          <span className={READ}>{ACCESS_NAME[project.access]}</span>
        )}
      </PropRow>
      {project.progress.total - project.progress.cancelled > 0 && (
        <PropRow name="Progress">
          <span className={READ}>
            <Progress project={project} />
          </span>
        </PropRow>
      )}
      {can.edit && unset.length > 0 && (
        <div className="mt-1">
          <button
            ref={adder}
            type="button"
            aria-haspopup="menu"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
            className="tap press -mx-2 inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-sm text-muted hover:bg-raised hover:text-fg aria-expanded:bg-raised [@media(pointer:coarse)]:min-h-11"
          >
            <Icon as={Plus} size={14} />
            Add
          </button>
        </div>
      )}
      {menu && <ActionMenu anchor={adder} label="Add a property" items={items} onClose={() => setMenu(false)} />}
      {picking !== null && (
        <Popover
          anchor={adder}
          label={picking === "startOn" ? "Start date" : "Due date"}
          width="19rem"
          initialFocus={(panel) => panel.querySelector<HTMLElement>("[data-cursor='true']")}
          onClose={() => setPicking(null)}
        >
          <Calendar
            value={null}
            today={today}
            onPick={(day) => {
              const which = picking;
              setPicking(null);
              if (day !== null) onSave({ [which]: day });
            }}
          />
        </Popover>
      )}
    </section>
  );
}
