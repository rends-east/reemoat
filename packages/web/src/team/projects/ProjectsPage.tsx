import { Lock, Plus } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button, Dropdown, FIELD, Icon, tabPill } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import type { ProjectFields } from "../api";
import { leadChat } from "../checkins/api";
import { LeadChat } from "../checkins/LeadChat";
import { useApp } from "../context";
import { PageBody, PriorityMark } from "../parts";
import { Section } from "../people/TeamPage";
import { rightsOf } from "../roles";
import { href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import type { Access, PrivateProject, Project } from "../types";
import { Dates, DayPick, Field, LeadName, LeadPick, PriorityPick, Progress, StatusPick } from "./fields";
import { draggedProject, FolderTree, NewFolderMenu, useDrop } from "./FolderTree";
import { ACCESS_NAME, accessItems } from "./ProjectPage";
import { PROJECT_STATUS_NAME } from "./words";

export function ProjectsPage(): ReactNode {
  const { state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  const [archived, setArchived] = useState(false);
  const shelved = state.projects.filter((one) => one.archived).length;
  const shown = state.projects.filter((one) => one.archived === archived);
  const top = useDrop(null);
  const foldered = !archived && state.folders.length > 0;

  return (
    <>
      <PageHeader title="Projects" />
      <PageBody>
        <Section title="Projects" first>
          {rights.write && !archived && (
            <div className={`flex justify-end rounded-md ${top.over ? "outline-2 outline-edge-strong" : ""}`} {...top.on}>
              <NewFolderMenu />
            </div>
          )}
          {(shelved > 0 || archived) && (
            <div role="group" aria-label="Which projects" className="mb-2 flex gap-1">
              <button type="button" aria-pressed={!archived} onClick={() => setArchived(false)} className={tabPill(!archived)}>Active</button>
              <button type="button" aria-pressed={archived} onClick={() => setArchived(true)} className={tabPill(archived)}>Archived ({shelved})</button>
            </div>
          )}
          {shown.length === 0 && !foldered ? (
            <p className="text-sm text-muted">{archived ? "No archived projects." : "No projects yet."}</p>
          ) : archived ? (
            <ul className="divide-y divide-edge rounded-lg border border-edge">
              {[...shown].sort((a, b) => a.name.localeCompare(b.name)).map((project) => (
                <li key={project.id}>
                  <ProjectRow project={project} />
                </li>
              ))}
            </ul>
          ) : (
            <FolderTree
              className="rounded-lg border border-edge p-1"
              projects={shown}
              row={(project, menu) => (
                <div className="flex items-center" {...draggedProject(project, rights.write)}>
                  <ProjectRow project={project} />
                  {menu}
                </div>
              )}
            />
          )}
          {rights.write && !archived && <NewProject />}
        </Section>
        {rights.joinPrivate && <Closed />}
      </PageBody>
    </>
  );
}

function ProjectRow({ project }: { project: Project }): ReactNode {
  return (
      <a href={href.project(project.id)} className="tap flex min-w-0 flex-1 flex-col gap-1 rounded-md px-3 py-2 hover:bg-raised">
        <span className="flex min-w-0 items-center gap-2">
          {project.access === "private" && (
            <span className="inline-flex shrink-0">
              <Icon as={Lock} size={13} className="text-muted" />
              <span className="sr-only">Private</span>
            </span>
          )}
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{project.name}</span>
          <PriorityMark priority={project.priority} />
          <span className="shrink-0 text-xs text-muted">{PROJECT_STATUS_NAME[project.status]}</span>
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <Progress project={project} />
          <Dates project={project} />
          {project.leadId !== null && (
            <span className="flex max-w-full min-w-0 items-center text-xs">
              <span className="sr-only">Lead</span>
              <LeadName leadType={project.leadType} leadId={project.leadId} />
            </span>
          )}
        </span>
      </a>
  );
}

const BLANK = { description: "", status: "planned", priority: "none", leadType: null, leadId: null, startOn: null, dueOn: null } satisfies ProjectFields;

function NewProject(): ReactNode {
  const { store } = useApp();
  const [greeted, setGreeted] = useState<{ chatId: string; project: string } | null>(null);
  const [name, setName] = useState("");
  const [access, setAccess] = useState<Access>("workspace");
  const [more, setMore] = useState(false);
  const [fields, setFields] = useState<Required<ProjectFields>>(BLANK);
  const [busy, setBusy] = useState(false);
  const set = (patch: ProjectFields): void => setFields((held) => ({ ...held, ...patch }));

  const create = async (): Promise<void> => {
    if (name.trim() === "" || busy) return;
    setBusy(true);
    const openLead = fields.leadType === "agent";
    setGreeted(null);
    const made = await store.act(async (w) => {
      const project = await store.client.createProject(w, name.trim(), access, { ...fields, ...(openLead && { openLead }) });
      const chatId = openLead ? await leadChat(store.client.checkins, w, project.id) : null;
      if (chatId !== null) setGreeted({ chatId, project: project.name });
    });
    setBusy(false);
    if (!made) return;
    setName("");
    setFields(BLANK);
    setMore(false);
    await store.refreshPeople();
  };

  return (
    <form
      className="mt-3 flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void create();
      }}
    >
      <div className="flex flex-wrap gap-2">
        <input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} aria-label="Project name" placeholder="New project" className={`min-w-0 flex-1 basis-40 ${FIELD}`} />
        <Dropdown<Access> className="flex [&>button]:min-h-11" label="Who sees it" items={accessItems} value={access} onChange={setAccess} trigger={<span>{ACCESS_NAME[access]}</span>} />
        <Button type="submit" tone="primary" disabled={name.trim() === "" || busy}>
          <Icon as={Plus} size={14} />
          Create
        </Button>
      </div>
      {greeted !== null && <LeadChat chatId={greeted.chatId} project={greeted.project} onClose={() => setGreeted(null)} />}
      <Button size="sm" tone="ghost" className="self-start" onClick={() => setMore(!more)}>{more ? "Fewer options" : "More options"}</Button>
      {more && (
        <div className="flex flex-col gap-2 rounded-lg border border-edge p-3">
          <textarea
            {...VERBATIM_FIELD}
            value={fields.description}
            onChange={(event) => set({ description: event.target.value })}
            aria-label="Description"
            placeholder="Add a description…"
            className="h-24 w-full resize-none rounded-md border border-edge-strong bg-surface p-3 text-sm outline-none"
          />
          <div className="grid gap-x-8 sm:grid-cols-2">
            <Field name="Status">
              <StatusPick value={fields.status} writes onChange={(status) => set({ status })} />
            </Field>
            <Field name="Priority">
              <PriorityPick value={fields.priority} writes onChange={(priority) => set({ priority })} />
            </Field>
            <Field name="Lead">
              <LeadPick lead={fields} writes onChange={set} />
            </Field>
            <Field name="Start">
              <DayPick value={fields.startOn} label="Start date" writes onChange={(startOn) => set({ startOn })} />
            </Field>
            <Field name="Due">
              <DayPick value={fields.dueOn} label="Due date" writes onChange={(dueOn) => set({ dueOn })} />
            </Field>
          </div>
        </div>
      )}
    </form>
  );
}

/** Private projects an owner is not in: their names and people, never what is inside. */
function Closed(): ReactNode {
  const { store, state } = useApp();
  const [closed, setClosed] = useState<PrivateProject[]>([]);
  const w = state.workspace?.id;
  const load = useCallback(async (): Promise<void> => {
    await store.act(async (id) => setClosed(await store.client.privateProjects(id)));
  }, [store]);
  useEffect(() => void load(), [load, w, state.peopleTick]);
  const hidden = closed.filter((one) => !state.projects.some((mine) => mine.id === one.id));
  if (hidden.length === 0) return null;
  return (
    <Section title="Private projects you are not in">
      <ul className="divide-y divide-edge rounded-lg border border-edge">
        {hidden.map((project) => (
          <li key={project.id} className="flex items-center gap-2 px-3 py-2">
            <Icon as={Lock} size={13} className="text-muted" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{project.name}</span>
              <span className="block truncate text-xs text-muted">{project.people.map((one) => one.name || one.email).join(", ") || "Nobody"}</span>
            </span>
            <Button
              size="sm"
              onClick={() =>
                void store.act((id) => store.client.joinProject(id, project.id)).then(async (done) => {
                  if (!done) return;
                  await store.refreshPeople();
                  await store.refreshTasks();
                })
              }
            >
              Join
            </Button>
          </li>
        ))}
      </ul>
    </Section>
  );
}
