import { ChevronRight, Lock, Plus, X } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Badge, Button, Dropdown, FIELD, Icon, IconButton } from "../../ui/bits";
import { useApp } from "../context";
import { PageBody, PersonAvatar } from "../parts";
import { Section } from "../people/TeamPage";
import { projectRights, rightsOf } from "../roles";
import { PageHeader } from "../shell/PageHeader";
import type { Access, Member, PrivateProject, Project } from "../types";

const ACCESS_NAME: Record<Access, string> = { workspace: "Open to the workspace", private: "Private" };
const accessItems = (Object.keys(ACCESS_NAME) as Access[]).map((value) => ({ value, label: ACCESS_NAME[value] }));

export function ProjectsPage(): ReactNode {
  const { store, state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  const [name, setName] = useState("");
  const [access, setAccess] = useState<Access>("workspace");

  const create = async (): Promise<void> => {
    if (name.trim() === "") return;
    if (!(await store.act((w) => store.client.createProject(w, name.trim(), access)))) return;
    setName("");
    await store.refreshPeople();
  };

  return (
    <>
      <PageHeader title="Projects" />
      <PageBody>
        <Section title="Projects" first>
          {state.projects.length === 0 ? (
            <p className="text-sm text-muted">No projects yet.</p>
          ) : (
            <ul className="divide-y divide-edge rounded-lg border border-edge">
              {state.projects.map((project) => (
                <ProjectRow key={project.id} project={project} />
              ))}
            </ul>
          )}
          {rights.write && (
            <form
              className="mt-3 flex flex-wrap gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void create();
              }}
            >
              <input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} aria-label="Project name" placeholder="New project" className={`min-w-0 flex-1 basis-40 ${FIELD}`} />
              <Dropdown<Access> className="flex [&>button]:min-h-11" label="Who sees it" items={accessItems} value={access} onChange={setAccess} trigger={<span>{ACCESS_NAME[access]}</span>} />
              <Button type="submit" tone="primary" disabled={name.trim() === ""}>
                <Icon as={Plus} size={14} />
                Create
              </Button>
            </form>
          )}
        </Section>
        {rights.joinPrivate && <Closed />}
      </PageBody>
    </>
  );
}

function ProjectRow({ project }: { project: Project }): ReactNode {
  const { store, state } = useApp();
  const [open, setOpen] = useState(false);
  const role = state.workspace?.role ?? "guest";
  const rights = projectRights(role, state.me?.id ?? "", project);
  // A guest is told nobody's place in a project.
  const lists = rightsOf(role).write;
  const count = state.tasks.filter((task) => task.projectId === project.id).length;
  const change = async (access: Access): Promise<void> => {
    if (access !== project.access && (await store.act((w) => store.client.patchProject(w, project.id, { access })))) await store.refreshPeople();
  };
  return (
    <li className="px-3 py-1">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} disabled={!lists} className="tap flex min-h-10 min-w-0 flex-1 basis-40 items-center gap-2 text-left">
          {lists && <Icon as={ChevronRight} size={14} className={`text-faint transition-transform ${open ? "rotate-90" : ""}`} />}
          {project.access === "private" && <Icon as={Lock} size={13} className="text-muted" />}
          <span className="truncate text-sm font-medium">{project.name}</span>
          <span className="text-xs text-faint tabular-nums">{count}</span>
        </button>
        {rights.close || rights.open ? (
          <Dropdown<Access>
            variant="chip"
            label={`Who sees ${project.name}`}
            align="right"
            items={accessItems}
            value={project.access}
            onChange={(access) => void change(access)}
            trigger={<span className="text-xs">{ACCESS_NAME[project.access]}</span>}
          />
        ) : (
          <span className="text-xs text-muted">{ACCESS_NAME[project.access]}</span>
        )}
      </div>
      {open && lists && <People project={project} editable={rights.people} />}
    </li>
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
    <div className="pb-2 pl-6">
      {project.access === "workspace" && <p className="text-xs text-muted">Everybody but guests sees it. The list lets guests in, and stays if the project is closed.</p>}
      <ul aria-label={`People of ${project.name}`}>
        {people.map((person) => (
          <li key={person.userId} className="flex min-h-9 items-center gap-2">
            <PersonAvatar name={person.name || (person.email ?? "?")} size={20} />
            <span className="min-w-0 flex-1 truncate text-sm">{person.name || person.email}</span>
            {person.role === "guest" && <Badge>Guest</Badge>}
            {editable && (
              <IconButton icon={X} label={`Remove ${person.name} from ${project.name}`} size="sm" onClick={() => void store.act((w) => store.client.removePerson(w, project.id, person.userId)).then(then)} />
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
