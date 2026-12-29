import { CalendarDays, Plus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { ActionMenu, type MenuItem } from "../../ui/kit/ActionMenu";
import { Calendar } from "../../ui/kit/Calendar";
import { DayField } from "../../ui/kit/DayField";
import { Popover } from "../../ui/kit/Popover";
import type { ProjectPatch } from "../api";
import { useApp } from "../context";
import { SMALL_HEADING } from "../parts";
import { today as todayIn } from "../prefs";
import { ProjectProcess } from "../processes/ProjectProcess";
import { projectRights, rightsOf } from "../roles";
import { PropRow } from "../task/PropRow";
import type { Member, Project } from "../types";
import { AccessDialog, ACCESS_CHOICE, type AccessNext } from "./AccessDialog";
import { LeadPick, PriorityPick, Progress, READ, StatusPick, type Lead } from "./fields";
import { late, projectCan } from "./words";

/** A project's properties as rows: a muted name and the value as quiet text until touched. */
export function ProjectProps({ project }: { project: Project }): ReactNode {
  const { store, state } = useApp();
  const role = state.workspace?.role ?? "guest";
  const me = state.me?.id ?? "";
  const can = projectCan(role, me, project);
  const today = todayIn();
  const [menu, setMenu] = useState(false);
  const [picking, setPicking] = useState<"startOn" | "dueOn" | null>(null);
  const adder = useRef<HTMLButtonElement | null>(null);
  const unset: { key: "startOn" | "dueOn"; label: string }[] = [
    ...(project.startOn === null ? [{ key: "startOn" as const, label: "Start" }] : []),
    ...(project.dueOn === null ? [{ key: "dueOn" as const, label: "Due" }] : []),
  ];
  const items: MenuItem[] = unset.map((one) => ({ kind: "act", label: one.label, icon: CalendarDays, onPick: () => setPicking(one.key) }));
  const overdue = late(project, Date.now());
  const save = (patch: ProjectPatch): void => void store.patchProject(project.id, patch);
  const chooseLead = async (lead: Lead): Promise<void> => {
    if (await store.patchProject(project.id, { ...lead, ...(lead.leadType === "agent" && { openLead: true }) })) await store.refreshPeople();
  };

  return (
    <section aria-label="Properties">
      <p className={`${SMALL_HEADING} mb-1`}>Properties</p>
      <PropRow name="Status">
        <StatusPick value={project.status} writes={can.edit} onChange={(status) => save({ status })} />
      </PropRow>
      <PropRow name="Lead">
        <LeadPick lead={project} writes={can.lead} onChange={(lead) => void chooseLead(lead)} />
      </PropRow>
      <PropRow name="Priority">
        <PriorityPick value={project.priority} writes={can.edit} onChange={(priority) => save({ priority })} />
      </PropRow>
      {project.startOn !== null && (
        <PropRow name="Start">
          <DayField value={project.startOn} label="Start date" disabled={!can.edit} onChange={(startOn) => save({ startOn })} />
        </PropRow>
      )}
      {project.dueOn !== null && (
        <PropRow name="Due" title={overdue ? "Overdue" : undefined}>
          <DayField value={project.dueOn} label="Due date" disabled={!can.edit} tone={overdue ? "late" : "normal"} onChange={(dueOn) => save({ dueOn })} />
        </PropRow>
      )}
      <PropRow name="Process">
        <ProjectProcess key={project.id} project={project} />
      </PropRow>
      <PropRow name="Access">
        <Access key={project.id} project={project} />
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
        <Popover anchor={adder} label={picking === "startOn" ? "Start date" : "Due date"} width="21.25rem" initialFocus={(panel) => panel.querySelector<HTMLElement>("[data-cursor='true']")} onClose={() => setPicking(null)}>
          <Calendar
            value={null}
            today={today}
            onPick={(day) => {
              const which = picking;
              setPicking(null);
              if (day !== null) save({ [which]: day });
            }}
          />
        </Popover>
      )}
    </section>
  );
}

/** "Everyone" or "3 people", which opens the one window where access and the list are kept together. */
function Access({ project }: { project: Project }): ReactNode {
  const { store, state } = useApp();
  const role = state.workspace?.role ?? "guest";
  const me = state.me?.id ?? "";
  const rights = projectRights(role, me, project);
  const [people, setPeople] = useState<Member[] | null>(null);
  const [open, setOpen] = useState(false);
  const listed = rightsOf(role).write;
  useEffect(() => {
    if (listed) void store.act(async (w) => setPeople(await store.client.projectPeople(w, project.id)));
  }, [store, project.id, project.access, state.peopleTick, listed]);
  const words = project.access === "workspace" ? ACCESS_CHOICE.workspace : people === null ? ACCESS_CHOICE.private : `${people.length} ${people.length === 1 ? "person" : "people"}`;
  if (!listed) return <span className={READ}>{words}</span>;
  const onSave = async (next: AccessNext): Promise<string | null> => {
    const done = await store.patchProject(project.id, {
      ...(next.access !== project.access && { access: next.access }),
      ...(next.add.length > 0 && { people: next.add }),
      ...(next.drop.length > 0 && { dropPeople: next.drop }),
    });
    // The refusal is told by the store; the window stays with what was chosen.
    if (done) await store.refreshPeople();
    return done ? null : "That was not saved.";
  };
  const keep = [me, ...(project.leadType === "person" && project.leadId !== null ? [project.leadId] : [])];
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-label={`Who sees ${project.name}: ${words}`} disabled={people === null} onClick={() => setOpen(true)} className="tap press -mx-2 inline-flex min-h-9 max-w-full items-center rounded-md px-2 text-sm hover:bg-raised [@media(pointer:coarse)]:min-h-11">
        <span className="truncate">{words}</span>
      </button>
      {open && people !== null && (
        <AccessDialog
          access={project.access}
          people={people.map((one) => one.userId)}
          keep={keep}
          mayAccess={rights.close || rights.open}
          mayList={rights.people}
          onSave={onSave}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
