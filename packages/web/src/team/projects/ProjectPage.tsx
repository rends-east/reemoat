import { Archive, ArchiveRestore, ArrowLeft, Bell, BellRing, Lock, Plus, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Badge, Button, Dropdown, Icon, IconButton, tabPill } from "../../ui/bits";
import type { ProjectPatch } from "../api";
import { leadChat } from "../checkins/api";
import { CheckinSection } from "../checkins/CheckinSection";
import { LeadChat } from "../checkins/LeadChat";
import { LeadButton } from "../chat/LeadButton";
import { useApp } from "../context";
import { ProjectRepos } from "../git/ProjectRepos";
import { PageBody, PersonAvatar, PriorityMark, StatusMark } from "../parts";
import { Section } from "../people/TeamPage";
import { projectRights, rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { ProjectProcess } from "../processes/ProjectProcess";
import { byPosition, closed } from "../ties";
import type { Access, Member, Project } from "../types";
import { Editable } from "../task/Editable";
import { DeleteProject } from "./DeleteProject";
import { ProjectActivity } from "./ProjectActivity";
import { DayPick, Field, LeadPick, PriorityPick, Progress, StatusPick, type Lead } from "./fields";
import { late, projectCan } from "./words";

export const ACCESS_NAME: Record<Access, string> = { workspace: "Open to the workspace", private: "Private" };
export const accessItems = (Object.keys(ACCESS_NAME) as Access[]).map((value) => ({ value, label: ACCESS_NAME[value] }));

const list = (): void => go(href.page("work", "projects"));

const LEAD_FIELD = "project-lead";
const pickLead = (): void => {
  const button = document.getElementById(LEAD_FIELD)?.querySelector("button");
  button?.scrollIntoView({ block: "center" });
  button?.focus();
};

export function ProjectPage({ id }: { id: string }): ReactNode {
  const { store, state, ui } = useApp();
  const [deleting, setDeleting] = useState(false);
  const [greeted, setGreeted] = useState<{ projectId: string; chatId: string } | null>(null);
  const project = state.projects.find((one) => one.id === id);
  const back = <IconButton icon={ArrowLeft} label="All projects" size="bar" onClick={list} />;
  if (project === undefined) {
    return (
      <>
        <PageHeader title="Project" back={back} />
        <PageBody>
          <p role="status" className="text-sm text-muted">This project is not here. It was deleted, or it is not shared with you.</p>
          <Button className="mt-3" onClick={list}>All projects</Button>
        </PageBody>
      </>
    );
  }
  const role = state.workspace?.role ?? "guest";
  const rights = projectRights(role, state.me?.id ?? "", project);
  const can = projectCan(role, state.me?.id ?? "", project);
  const writes = rightsOf(role).write;
  const save = async (patch: ProjectPatch): Promise<void> => void (await store.patchProject(project.id, patch));
  const access = async (next: Access): Promise<void> => {
    if (next !== project.access && (await store.patchProject(project.id, { access: next }))) await store.refreshPeople();
  };

  const chooseLead = async (lead: Lead): Promise<void> => {
    const w = state.workspace?.id ?? "";
    const openLead = lead.leadType === "agent";
    setGreeted(null);
    const before = openLead ? await leadChat(store.client.checkins, w, project.id) : null;
    if (!(await store.patchProject(project.id, { ...lead, ...(openLead && { openLead }) }))) return;
    await store.refreshPeople();
    const chatId = openLead && before === null ? await leadChat(store.client.checkins, w, project.id) : null;
    if (chatId !== null) setGreeted({ projectId: project.id, chatId });
  };

  return (
    <>
      <PageHeader
        back={back}
        title={
          <>
            {project.access === "private" && <Icon as={Lock} size={13} className="shrink-0 text-muted" />}
            <span className="truncate">{project.name}</span>
          </>
        }
      >
        <button type="button" aria-pressed={project.following === true} onClick={() => void store.follow(project.id, project.following !== true)} className={tabPill(project.following === true)}>
          <Icon as={project.following === true ? BellRing : Bell} size={13} />
          {project.following === true ? "Following" : "Follow"}
        </button>
        {writes && !project.archived && <IconButton icon={Plus} label={`New task in ${project.name}`} size="nav" onClick={() => ui.newTask({ projectId: project.id })} />}
        {can.edit && (
          <IconButton
            icon={project.archived ? ArchiveRestore : Archive}
            label={project.archived ? "Restore project" : "Archive project"}
            size="nav"
            onClick={() => void store.archiveProject(project.id, !project.archived)}
          />
        )}
        {can.remove && <IconButton icon={Trash2} label="Delete project" size="nav" onClick={() => setDeleting(true)} />}
      </PageHeader>
      <PageBody>
        {project.archived && (
          <div role="status" className="mb-4 flex flex-wrap items-center gap-2 rounded-md bg-raised px-3 py-2">
            <span className="min-w-0 flex-1 basis-48 text-xs">Archived. No task can be made here or moved here; the ones here go on as before.</span>
            {can.edit && <Button size="sm" onClick={() => void store.archiveProject(project.id, false)}>Restore</Button>}
          </div>
        )}
        <Editable value={project.name} label="Project name" placeholder="Project name" title readOnly={!can.edit} onSave={(name) => save({ name })} />
        {project.description !== undefined && (
          <div className="mt-1">
            <Editable value={project.description} label="Description" placeholder="Add a description…" readOnly={!can.edit} onSave={(description) => save({ description })} />
          </div>
        )}
        <section aria-label="Properties" className="mt-4 grid gap-x-8 sm:grid-cols-2">
          <Field name="Status">
            <StatusPick value={project.status} writes={can.edit} onChange={(status) => void save({ status })} />
          </Field>
          <Field name="Priority">
            <PriorityPick value={project.priority} writes={can.edit} onChange={(priority) => void save({ priority })} />
          </Field>
          <Field name="Lead">
            <div id={LEAD_FIELD}>
              <LeadPick lead={project} writes={can.lead} onChange={(lead) => void chooseLead(lead)} />
            </div>
          </Field>
          <Field name="Access">
            {rights.close || rights.open ? (
              <Dropdown<Access>
                label={`Who sees ${project.name}`}
                items={accessItems}
                value={project.access}
                onChange={(next) => void access(next)}
                trigger={<span className="truncate">{ACCESS_NAME[project.access]}</span>}
              />
            ) : (
              ACCESS_NAME[project.access]
            )}
          </Field>
          <Field name="Start">
            <DayPick value={project.startOn} label="Start date" writes={can.edit} onChange={(startOn) => void save({ startOn })} />
          </Field>
          <Field name="Due">
            <span className="flex flex-col items-start gap-0.5">
              <DayPick value={project.dueOn} label="Due date" writes={can.edit} onChange={(dueOn) => void save({ dueOn })} />
              {late(project, Date.now()) && <span className="text-2xs font-medium text-danger">Overdue</span>}
            </span>
          </Field>
          <Field name="Process">
            <ProjectProcess key={project.id} project={project} />
          </Field>
          <Field name="Progress">
            <Progress project={project} />
          </Field>
        </section>
        {greeted?.projectId === project.id && <LeadChat chatId={greeted.chatId} project={project.name} onClose={() => setGreeted(null)} />}
        {writes && !project.archived && project.leadType === "agent" && project.leadId !== null && <LeadButton projectId={project.id} leadId={project.leadId} />}
        {writes && <CheckinSection project={project} onPickLead={can.lead ? pickLead : null} />}
        {writes && <ProjectRepos projectId={project.id} />}
        <Tasks project={project} />
        <ProjectActivity key={project.id} projectId={project.id} />
        {writes && (
          <Section title="People">
            <People project={project} editable={rights.people} />
          </Section>
        )}
      </PageBody>
      {deleting && (
        <DeleteProject
          project={project}
          onClose={() => setDeleting(false)}
          onDone={() => {
            setDeleting(false);
            list();
          }}
        />
      )}
    </>
  );
}

const PAGE = 30;

function Tasks({ project }: { project: Project }): ReactNode {
  const { state } = useApp();
  const [shown, setShown] = useState(PAGE);
  const own = state.tasks.filter((task) => task.projectId === project.id).sort((a, b) => Number(closed(a)) - Number(closed(b)) || byPosition(a, b));
  return (
    <Section title="Tasks">
      {own.length === 0 ? (
        <p className="text-sm text-muted">No tasks in this project.</p>
      ) : (
        <>
          <ul className="divide-y divide-edge rounded-lg border border-edge">
            {own.slice(0, shown).map((task) => (
              <li key={task.id}>
                <a href={href.task(task.id)} className="tap flex min-h-10 items-center gap-2 px-3 hover:bg-raised">
                  <StatusMark status={task.status} />
                  <span className="shrink-0 text-xs text-faint tabular-nums">{task.key}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">{task.title}</span>
                  <PriorityMark priority={task.priority} />
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap gap-2">
            {own.length > shown && <Button size="sm" onClick={() => setShown(shown + PAGE)}>Show more ({own.length - shown})</Button>}
            <Button
              size="sm"
              tone="ghost"
              onClick={() => {
                go(href.projectTasks(project.id));
              }}
            >
              Show on the board
            </Button>
          </div>
        </>
      )}
    </Section>
  );
}

function People({ project, editable }: { project: Project; editable: boolean }): ReactNode {
  const { store, state } = useApp();
  const [people, setPeople] = useState<Member[]>([]);
  const load = useCallback(async (): Promise<void> => {
    await store.act(async (w) => setPeople(await store.client.projectPeople(w, project.id)));
  }, [store, project.id]);
  useEffect(() => void load(), [load, state.peopleTick]);
  const outside = state.members.filter((member) => !people.some((one) => one.userId === member.userId));
  const then = async (done: boolean): Promise<void> => {
    if (!done) return;
    await load();
    await store.refreshPeople();
  };
  return (
    <div>
      {project.access === "workspace" && <p className="text-xs text-muted">Everybody but guests sees it. The list lets guests in, and stays if the project is closed.</p>}
      <ul aria-label={`People of ${project.name}`}>
        {people.map((person) => (
          <li key={person.userId} className="flex min-h-9 items-center gap-2">
            <PersonAvatar name={person.name || (person.email ?? "?")} size={20} />
            <span className="min-w-0 flex-1 truncate text-sm">{person.name || person.email}</span>
            {person.role === "guest" && <Badge>Guest</Badge>}
            {editable && (
              <IconButton
                icon={X}
                label={`Remove ${person.name} from ${project.name}`}
                size="sm"
                onClick={() => void store.act((w) => store.client.removePerson(w, project.id, person.userId)).then(then)}
              />
            )}
          </li>
        ))}
      </ul>
      {people.length === 0 && <p className="py-1 text-xs text-faint">Nobody is listed.</p>}
      {editable && outside.length > 0 && (
        <Dropdown
          variant="chip"
          label="Add a person"
          items={outside.map((one) => ({ value: one.userId, label: one.name || (one.email ?? "Somebody") }))}
          value=""
          onChange={(userId) => void store.act((w) => store.client.addPeople(w, project.id, [userId])).then(then)}
          trigger={<span className="text-xs">Add a person</span>}
        />
      )}
    </div>
  );
}
