import { Archive, ArchiveRestore, ArrowLeft, Bell, BellRing, Lock, MoreHorizontal, PanelRight, Plus, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Badge, Button, Icon, IconButton } from "../../ui/bits";
import { ActionMenu, type MenuItem } from "../../ui/kit/ActionMenu";
import { QuietPick } from "../../ui/kit/QuietPick";
import { RowActions } from "../../ui/kit/RowActions";
import type { ProjectPatch } from "../api";
import { leadChat } from "../checkins/api";
import { CheckinSection } from "../checkins/CheckinSection";
import { LeadChat } from "../checkins/LeadChat";
import { LeadButton } from "../chat/LeadButton";
import { useApp } from "../context";
import { ProjectRepos } from "../git/ProjectRepos";
import { useMedia, useStored } from "../hooks";
import { PageBody, PersonAvatar, PriorityMark, StatusMark } from "../parts";
import { Section } from "../people/TeamPage";
import { projectRights, rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { Trail } from "../shell/Trail";
import { byPosition, closed } from "../ties";
import type { Access, Member, Project } from "../types";
import { Editable } from "../task/Editable";
import { DeleteProject } from "./DeleteProject";
import { ProjectActivity } from "./ProjectActivity";
import { LEAD_FIELD, ProjectProps } from "./ProjectProps";
import type { Lead } from "./fields";
import { projectCan } from "./words";

export { ACCESS_NAME, accessItems } from "./words";

const list = (): void => go(href.page("work", "projects"));

const pickLead = (): void => {
  const button = document.getElementById(LEAD_FIELD)?.querySelector("button");
  button?.scrollIntoView({ block: "center" });
  button?.focus();
};

export function ProjectPage({ id }: { id: string }): ReactNode {
  const { store, state, ui } = useApp();
  const [deleting, setDeleting] = useState(false);
  const [menu, setMenu] = useState(false);
  const [greeted, setGreeted] = useState<{ projectId: string; chatId: string } | null>(null);
  const [hidden, setHidden] = useStored("reemoat.team.propsHidden", "0");
  const [inline, setInline] = useState(true);
  const [scrolled, setScrolled] = useState(false);
  const wide = useMedia("(min-width: 1024px)");
  const more = useRef<HTMLButtonElement | null>(null);
  const project = state.projects.find((one) => one.id === id);
  const back = <IconButton icon={ArrowLeft} label="All projects" size="bar" onClick={list} />;
  if (project === undefined) {
    return (
      <>
        <PageHeader title="Project" back={back} />
        <PageBody>
          <p role="status" className="text-sm text-muted">This project is not here. It was deleted, or it is not shared with you.</p>
          <Button size="sm" className="mt-3" onClick={list}>All projects</Button>
        </PageBody>
      </>
    );
  }
  const role = state.workspace?.role ?? "guest";
  const rights = projectRights(role, state.me?.id ?? "", project);
  const can = projectCan(role, state.me?.id ?? "", project);
  const writes = rightsOf(role).write;
  const docked = wide && hidden !== "1";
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

  const actions: MenuItem[] = [
    ...(can.edit
      ? [
          {
            kind: "act",
            label: project.archived ? "Restore project" : "Archive project",
            icon: project.archived ? ArchiveRestore : Archive,
            onPick: () => void store.archiveProject(project.id, !project.archived),
          } satisfies MenuItem,
        ]
      : []),
    ...(can.remove ? [{ kind: "line" } satisfies MenuItem, { kind: "act", label: "Delete…", icon: Trash2, danger: true, onPick: () => setDeleting(true) } satisfies MenuItem] : []),
  ];
  const following = project.following === true;
  const props = (
    <ProjectProps
      project={project}
      can={can}
      access={rights.close || rights.open}
      onAccess={(next) => void access(next)}
      onSave={(patch) => void save(patch)}
      onLead={(lead) => void chooseLead(lead)}
      titled={wide}
    />
  );

  return (
    <>
      <PageHeader
        back={back}
        title={
          <Trail parent="Projects" to={href.page("work", "projects")}>
            {scrolled && (
              <>
                {project.access === "private" && <Icon as={Lock} size={13} className="shrink-0 text-muted" />}
                <span className="truncate">{project.name}</span>
              </>
            )}
          </Trail>
        }
      >
        <button
          type="button"
          aria-pressed={following}
          onClick={() => void store.follow(project.id, !following)}
          className="tap press inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-xs whitespace-nowrap text-muted hover:bg-raised hover:text-fg aria-pressed:text-fg [@media(pointer:coarse)]:min-h-11"
        >
          <Icon as={following ? BellRing : Bell} size={14} />
          {following ? "Following" : "Follow"}
        </button>
        {writes && !project.archived && <IconButton icon={Plus} label={`New task in ${project.name}`} size="nav" onClick={() => ui.newTask({ projectId: project.id })} />}
        {actions.length > 0 && <IconButton ref={more} icon={MoreHorizontal} label="Project actions" size="nav" expanded={menu} haspopup="menu" onClick={() => setMenu(!menu)} />}
        <IconButton icon={PanelRight} label="Properties" size="nav" active={wide ? docked : inline} onClick={() => (wide ? setHidden(hidden === "1" ? "0" : "1") : setInline(!inline))} />
      </PageHeader>
      {menu && <ActionMenu anchor={more} label="Project actions" items={actions} onClose={() => setMenu(false)} />}
      <div className="flex min-h-0 flex-1">
        <div onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 56)} className="relative min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-8">
            {project.archived && (
              <div role="status" className="mb-4 flex flex-wrap items-center gap-2 rounded-md bg-raised px-3 py-2">
                <span className="min-w-0 flex-1 basis-48 text-xs">Archived. No task can be made here or moved here; the ones here go on as before.</span>
                {can.edit && <Button size="sm" onClick={() => void store.archiveProject(project.id, false)}>Restore</Button>}
              </div>
            )}
            <Editable value={project.name} label="Project name" placeholder="Project name" title readOnly={!can.edit} onSave={(name) => save({ name })} />
            <div className="mt-1">
              <Editable value={project.description ?? ""} label="Description" placeholder={can.edit ? "Add a description…" : "No description"} readOnly={!can.edit} onSave={(description) => save({ description })} />
            </div>
            {!wide && inline && <div className="mt-3 border-t border-edge pt-3">{props}</div>}
            {greeted?.projectId === project.id && <LeadChat chatId={greeted.chatId} project={project.name} onClose={() => setGreeted(null)} />}
            {writes && !project.archived && project.leadType === "agent" && project.leadId !== null && <LeadButton projectId={project.id} leadId={project.leadId} />}
            <Tasks project={project} />
            {writes && <ProjectRepos projectId={project.id} />}
            {writes && <CheckinSection project={project} onPickLead={can.lead ? pickLead : null} />}
            <ProjectActivity key={project.id} projectId={project.id} />
            {writes && (
              <Section title="People">
                <People project={project} editable={rights.people} />
              </Section>
            )}
          </div>
        </div>
        {docked && (
          <aside aria-label="Properties" className="relative w-80 shrink-0 overflow-y-auto border-l border-edge p-4">
            {props}
          </aside>
        )}
      </div>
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
          <ul>
            {own.slice(0, shown).map((task) => (
              <li key={task.id}>
                <a href={href.task(task.id)} className="tap -mx-2 flex min-h-10 items-center gap-2 rounded-md px-2 hover:bg-raised focus-visible:bg-raised">
                  <StatusMark status={task.status} />
                  <span className="shrink-0 text-xs text-faint tabular-nums">{task.key}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">{task.title}</span>
                  <PriorityMark priority={task.priority} />
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-1 flex flex-wrap gap-2">
            {own.length > shown && <Button size="sm" tone="ghost" onClick={() => setShown(shown + PAGE)}>Show more ({own.length - shown})</Button>}
            <Button size="sm" tone="ghost" onClick={() => go(href.projectTasks(project.id))}>Show on the board</Button>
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
      {project.access === "workspace" && <p className="mb-1 text-xs text-muted">Everybody but guests sees it. The list lets guests in, and stays if the project is closed.</p>}
      <ul aria-label={`People of ${project.name}`}>
        {people.map((person) => {
          const name = person.name || person.email || "Somebody";
          return (
            <li key={person.userId} className="group/row relative -mx-2 flex min-h-9 items-center gap-2 rounded-md px-2 pr-10 hover:bg-raised focus-within:bg-raised">
              <PersonAvatar name={name} size={20} />
              <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
              {person.role === "guest" && <Badge>Guest</Badge>}
              {editable && (
                <RowActions
                  label={`Actions for ${name}`}
                  items={[
                    { kind: "act", label: `Remove from ${project.name}`, icon: X, danger: true, onPick: () => void store.act((w) => store.client.removePerson(w, project.id, person.userId)).then(then) },
                  ]}
                />
              )}
            </li>
          );
        })}
      </ul>
      {people.length === 0 && <p className="py-1 text-xs text-faint">Nobody is listed.</p>}
      {editable && outside.length > 0 && (
        <QuietPick
          label="Add a person"
          search
          items={outside.map((one) => ({ value: one.userId, label: one.name || (one.email ?? "Somebody") }))}
          value={null}
          onChange={(userId) => void store.act((w) => store.client.addPeople(w, project.id, [userId])).then(then)}
          trigger={
            <>
              <Icon as={Plus} size={14} />
              <span>Add a person</span>
            </>
          }
          className="text-muted"
        />
      )}
    </div>
  );
}
