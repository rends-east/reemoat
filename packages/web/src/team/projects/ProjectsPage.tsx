import { Inline, SearchInput, Segments, Stack } from "@reemoat/ui";
import { Ellipsis, Lock, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Empty, Icon, IconButton } from "../../ui/bits";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { Section } from "../people/TeamPage";
import { rightsOf } from "../roles";
import { PageHeader } from "../shell/PageHeader";
import type { PrivateProject, Project } from "../types";
import { personName } from "../board/Assign";
import { FolderDialog, useOrderedProjects } from "./FolderTree";
import { useProjectMenu } from "./menu";
import { readSort, sorted, writeSort, type Sort } from "./sort";
import { finished } from "./words";
import { NewProject } from "./NewProject";
import { ProjectTable } from "./ProjectTable";

type Which = "active" | "closed" | "archived";

const whichOf = (project: Project): Which => (project.archived ? "archived" : finished(project) ? "closed" : "active");
const EMPTY: Record<Which, string> = { active: "No active projects.", closed: "None closed.", archived: "None archived." };
/** A search stands over a list long enough to need one. */
const SEARCH_FROM = 10;

export function ProjectsPage(): ReactNode {
  const { state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  const [which, setWhich] = useState<Which>("active");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>(() => readSort(window.localStorage));
  const [making, setMaking] = useState(false);
  const [folder, setFolder] = useState(false);
  const rows = useProjectMenu("list");
  const ordered = useOrderedProjects();
  const searching = state.projects.length >= SEARCH_FROM;
  const needle = searching ? query.trim().toLowerCase() : "";
  const named = (project: Project): string | null =>
    project.leadId === null ? null : project.leadType === "person" ? personName(state.members, project.leadId) : (state.agents.find((one) => one.id === project.leadId)?.name ?? null);
  const shown = sorted(ordered.filter((one) => whichOf(one) === which && one.name.toLowerCase().includes(needle)), sort, named);
  const count = (of: Which): number => state.projects.filter((one) => whichOf(one) === of).length;
  const every = which === "active" && needle === "";
  const menu = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const turn = (next: Sort): void => {
    setSort(next);
    writeSort(window.localStorage, next);
  };

  return (
    <>
      <PageHeader title="Projects">
        {rights.write && (
          <>
            <button
              ref={menu}
              type="button"
              aria-label="Project list"
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              className="tap press inline-flex min-h-9 min-w-9 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-fg aria-expanded:bg-raised [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
            >
              <Icon as={Ellipsis} size={16} />
            </button>
            {open && <ActionMenu anchor={menu} label="Project list" items={[{ kind: "act", label: "New folder", onPick: () => setFolder(true) }]} onClose={() => setOpen(false)} />}
            <IconButton icon={Plus} label="New project" size="nav" onClick={() => setMaking(true)} />
          </>
        )}
      </PageHeader>
      <PageBody wide>
        <Stack gap="s">
          {state.projects.length > 0 && (
            <Inline gap="s" wrap>
              <Segments label="Which projects" items={(["active", "closed", "archived"] as const).map((value) => ({ value, label: `${WHICH_NAME[value]} (${count(value)})` }))} value={which} onChange={(next) => setWhich(next as Which)} />
              {searching && <SearchInput label="Search projects" value={query} onChange={setQuery} />}
            </Inline>
          )}
          {shown.length === 0 && !(every && state.folders.length > 0) ? (
            <Empty action={rights.write && every ? <Button size="sm" onClick={() => setMaking(true)}>New project</Button> : undefined}>
              {needle !== "" ? "Nothing matches." : state.projects.length === 0 ? "No projects yet." : EMPTY[which]}
            </Empty>
          ) : (
            <ProjectTable projects={shown} every={every} sort={sort} onSort={turn} menu={rows} />
          )}
        </Stack>
        {rights.joinPrivate && <Closed />}
      </PageBody>
      {rows.dialogs}
      {making && <NewProject onClose={() => setMaking(false)} />}
      {folder && <FolderDialog asking={{ what: "new", parentId: null }} onClose={() => setFolder(false)} />}
    </>
  );
}

const WHICH_NAME: Record<Which, string> = { active: "Active", closed: "Closed", archived: "Archived" };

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
      <ul className="divide-y divide-edge rounded-lg bg-surface">
        {hidden.map((project) => (
          <li key={project.id} className="flex items-center gap-2 px-3 py-3">
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1 text-sm font-medium">
                <span className="truncate">{project.name}</span>
                <span className="inline-flex shrink-0">
                  <Icon as={Lock} size={13} className="text-muted" />
                  <span className="sr-only">Private</span>
                </span>
              </span>
              <span className="block truncate text-xs text-muted">{project.people.map((one) => one.name || one.email).join(", ") || "Nobody"}</span>
            </span>
            <Button
              size="sm"
              tone="ghost"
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
