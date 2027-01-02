import { useKept } from "../kept";
import { Button as KitButton, Empty, SearchInput, Stack, Tabs } from "@reemoat/ui";
import { Ellipsis, Lock, Plus, Box } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Icon, IconButton } from "../../ui/bits";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { Section } from "../people/TeamPage";
import { rightsOf } from "../roles";
import { Scene } from "../scene/Scene";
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
const EMPTY: Record<Which, string> = { active: "No active projects", closed: "No closed projects", archived: "No archived projects" };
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

  const none = shown.length === 0 && !(every && state.folders.length > 0);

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
              className="tap press inline-flex min-h-9 min-w-9 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg aria-expanded:bg-chosen [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
            >
              <Icon as={Ellipsis} size={16} />
            </button>
            {open && <ActionMenu anchor={menu} label="Project list" items={[{ kind: "act", label: "New folder", onPick: () => setFolder(true) }]} onClose={() => setOpen(false)} />}
            <IconButton icon={Plus} label="New project" size="nav" onClick={() => setMaking(true)} />
          </>
        )}
      </PageHeader>
      <PageBody wide pulls>
        <Stack gap="s">
          {state.projects.length > 0 && (
            <Tabs<Which>
              label="Which projects"
              items={(["active", "closed", "archived"] as const).map((value) => ({ value, label: WHICH_NAME[value], count: count(value) }))}
              value={which}
              onChange={setWhich}
              end={searching && <div className="w-full sm:w-64"><SearchInput label="Search projects" value={query} onChange={setQuery} /></div>}
            />
          )}
          {none && state.projects.length > 0 ? (
            <Empty {...(needle !== "" && { action: <KitButton size="sm" kind="quiet" flush="start" onClick={() => setQuery("")}>Clear the search</KitButton> })}>
              {needle !== "" ? "Nothing matches…" : `${EMPTY[which]}…`}
            </Empty>
          ) : none ? (
            <Empty
              page
              foot={rights.joinPrivate && <Closed first />}
              act={rights.write ? { icon: Box, label: "Create your first project", onPress: () => setMaking(true) } : undefined}
              scene={rights.write && <Scene name="projects" onPress={() => setMaking(true)} />}
            >
              {rights.write ? "Group tasks into projects" : "There are no projects yet"}
            </Empty>
          ) : (
            <ProjectTable projects={shown} every={every} sort={sort} onSort={turn} menu={rows} />
          )}
        </Stack>
        {rights.joinPrivate && (!none || state.projects.length > 0) && <Closed />}
      </PageBody>
      {rows.dialogs}
      {making && <NewProject onClose={() => setMaking(false)} />}
      {folder && <FolderDialog asking={{ what: "new", parentId: null }} onClose={() => setFolder(false)} />}
    </>
  );
}

const WHICH_NAME: Record<Which, string> = { active: "Active", closed: "Closed", archived: "Archived" };

function Closed({ first = false }: { first?: boolean }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id;
  const [held, setClosed] = useKept<PrivateProject[]>(`closed-projects ${w}`);
  const closed = held ?? [];
  const load = useCallback(async (): Promise<void> => {
    await store.act(async (id) => setClosed(await store.client.privateProjects(id)));
  }, [store]);
  useEffect(() => void load(), [load, w, state.peopleTick]);
  const hidden = closed.filter((one) => !state.projects.some((mine) => mine.id === one.id));
  if (hidden.length === 0) return null;
  return (
    <Section title="Private projects you are not in" first={first}>
      <ul className="divide-y divide-edge">
        {hidden.map((project) => (
          <li key={project.id} className="flex items-center gap-2 py-3">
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
