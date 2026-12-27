import { Stack, Segments } from "@reemoat/ui";
import { Ellipsis, Lock, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Empty, Icon, IconButton } from "../../ui/bits";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { Table } from "../../ui/kit/Table";
import { LeadChat } from "../checkins/LeadChat";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { Section } from "../people/TeamPage";
import { rightsOf } from "../roles";
import { href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import type { PrivateProject } from "../types";
import { FolderDialog } from "./FolderTree";
import { NewProject } from "./NewProject";
import { ProjectTable, projectColumns } from "./ProjectTable";

const archivedColumns = projectColumns(false);

export function ProjectsPage(): ReactNode {
  const { state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  const [archived, setArchived] = useState(false);
  const [making, setMaking] = useState(false);
  const [folder, setFolder] = useState(false);
  const [greeted, setGreeted] = useState<{ chatId: string; project: string } | null>(null);
  const shelved = state.projects.filter((one) => one.archived).length;
  const shown = state.projects.filter((one) => one.archived === archived);
  const menu = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);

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
        {greeted !== null && <LeadChat chatId={greeted.chatId} project={greeted.project} onClose={() => setGreeted(null)} />}
        <Stack gap="s">
        {(shelved > 0 || archived) && (
          <Segments label="Which projects" items={[{ value: "active", label: "Active" }, { value: "archived", label: `Archived (${shelved})` }]} value={archived ? "archived" : "active"} onChange={(next) => setArchived(next === "archived")} />
        )}
        {shown.length === 0 && (archived || state.folders.length === 0) ? (
          <Empty action={rights.write && !archived ? <Button size="sm" onClick={() => setMaking(true)}>New project</Button> : undefined}>
            {archived ? "No archived projects." : "No projects yet."}
          </Empty>
        ) : archived ? (
          <Table
            label="Archived projects"
            columns={archivedColumns}
            rows={[...shown].sort((a, b) => a.name.localeCompare(b.name))}
            rowKey={(project) => project.id}
            href={(project) => href.project(project.id)}
          />
        ) : (
          <ProjectTable projects={shown} />
        )}
        </Stack>
        {rights.joinPrivate && <Closed />}
      </PageBody>
      {making && <NewProject onClose={() => setMaking(false)} onGreeted={setGreeted} />}
      {folder && <FolderDialog asking={{ what: "new", parentId: null }} onClose={() => setFolder(false)} />}
    </>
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
