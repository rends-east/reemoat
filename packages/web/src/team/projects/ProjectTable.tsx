import { Text, Unset } from "@reemoat/ui";
import { ChevronRight, Folder, Lock, UserRoundPlus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { Table, type Column } from "../../ui/kit/Table";
import type { MenuItem } from "../../ui/kit/ActionMenu";
import { RowActions } from "../../ui/kit/RowActions";
import { NARROW, useMedia } from "../../ui/kit/Floating";
import type { ProjectPatch } from "../api";
import { useApp } from "../context";
import { PRIORITY_NAME, PriorityMark } from "../parts";
import { rightsOf } from "../roles";
import { dayWords } from "../ties";
import { href } from "../route";
import type { Project, ProjectFolder } from "../types";
import { Dates, LeadName, LeadPick, PriorityPick, ProgressRing, StatusPick } from "./fields";
import { FolderDialog, useDrop, useShut, type Asking } from "./FolderTree";
import { parts, type Part } from "./folders";
import type { useProjectMenu } from "./menu";
import { NewProject } from "./NewProject";
import { ProjectName } from "./ProjectName";
import { pressed, type Sort, type SortBy } from "./sort";
import { late, projectCan, PROJECT_STATUS_NAME } from "./words";

/** What a dragged project carries is `FolderTree`'s; the name is the grip, since a table row cannot be dragged. */
const DRAGGED = "application/x-reemoat-project";

function Name({ project, grip }: { project: Project; grip: boolean }): ReactNode {
  return (
    <span
      draggable={grip}
      onDragStart={(event) => event.dataTransfer.setData(DRAGGED, project.id)}
      className="block min-w-0 font-medium"
      title={project.name}
    >
      <ProjectName project={project}>
        {project.access === "private" && (
          <span className="inline-flex shrink-0">
            <Icon as={Lock} size={13} className="text-muted" />
            <span className="sr-only">Private</span>
          </span>
        )}
      </ProjectName>
    </span>
  );
}

/** The heads sort and the cells change for who may; a phone has the name, the status and a date that is past. */
export function useProjectColumns(grip: boolean, sort: Sort, onSort: (next: Sort) => void): Column<Project>[] {
  const { store, state } = useApp();
  const phone = useMedia(NARROW);
  const role = state.workspace?.role ?? "guest";
  const can = (project: Project) => projectCan(role, state.me?.id ?? "", project);
  const save = async (project: Project, patch: ProjectPatch): Promise<void> => {
    if ((await store.patchProject(project.id, patch)) && patch.leadId !== undefined) await store.refreshPeople();
  };
  const head = (by: SortBy): Pick<Column<Project>, "sort"> => ({ sort: { by: sort?.by !== by ? null : sort.turned ? "descending" : "ascending", press: () => onSort(pressed(sort, by)) } });
  const name: Column<Project> = { id: "name", name: "Name", ...head("name"), cell: (project) => <Name project={project} grip={grip} /> };
  if (phone) {
    return [
      name,
      { id: "status", name: "Status", width: "6.5rem", cell: (project) => PROJECT_STATUS_NAME[project.status] },
      { id: "due", name: "Due", width: "6rem", cell: (project) => (late(project, Date.now()) ? <Text tone="danger" weight={500}>Due {dayWords(project.dueOn!)}</Text> : null) },
    ];
  }
  return [
    name,
    {
      id: "status",
      name: "Status",
      width: "8.5rem",
      ...head("status"),
      cell: (project) => (can(project).edit ? <StatusPick value={project.status} writes onChange={(status) => void save(project, { status })} /> : PROJECT_STATUS_NAME[project.status]),
    },
    {
      id: "priority",
      name: "Priority",
      width: "8.5rem",
      hideBelow: "md",
      ...head("priority"),
      cell: (project) =>
        can(project).edit ? (
          <PriorityPick bare value={project.priority} writes onChange={(priority) => void save(project, { priority })} />
        ) : project.priority === "none" ? (
          <PriorityMark priority="none" choice />
        ) : (
          <span className="flex min-w-0 items-center gap-2">
            <PriorityMark priority={project.priority} />
            <span className="truncate">{PRIORITY_NAME[project.priority]}</span>
          </span>
        ),
    },
    {
      id: "lead",
      name: "Lead",
      width: "9rem",
      hideBelow: "md",
      ...head("lead"),
      cell: (project) => {
        const lead = { leadType: project.leadType, leadId: project.leadId };
        if (!can(project).lead) return project.leadId === null ? <Unset icon={UserRoundPlus} label="No lead" /> : <LeadName {...lead} />;
        return <LeadPick bare lead={lead} writes onChange={(next) => void save(project, { ...next, ...(next.leadType === "agent" && { openLead: true }) })} />;
      },
    },
    { id: "progress", name: "Progress", width: "6.5rem", ...head("progress"), cell: (project) => <ProgressRing project={project} /> },
    { id: "dates", name: "Dates", width: "10.5rem", hideBelow: "lg", ...head("dates"), cell: (project) => <Dates project={project} /> },
  ];
}

/** The projects in folders that open and close, as tables under one set of column heads. */
export function ProjectTable({
  projects,
  every,
  sort,
  onSort,
  menu,
}: {
  /** In the order drawn. */
  projects: Project[];
  /** Every folder is drawn, an empty one too: the whole list, not a part of it. */
  every: boolean;
  sort: Sort;
  onSort: (next: Sort) => void;
  menu: ReturnType<typeof useProjectMenu>;
}): ReactNode {
  const { state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const phone = useMedia(NARROW);
  const { shut, toggle } = useShut(state.workspace?.id ?? "");
  const [asking, setAsking] = useState<Asking | null>(null);
  const [making, setMaking] = useState<string | null>(null);
  const at = new Map(projects.map((one, index) => [one.id, index]));
  const held = parts(state.folders, projects).map((part) => ({ ...part, projects: [...part.projects].sort((a, b) => at.get(a.id)! - at.get(b.id)!) }));
  const above = (id: string | null | undefined): string[] => {
    const folder = state.folders.find((one) => one.id === id);
    return folder === undefined ? [] : [folder.id, ...above(folder.parentId)];
  };
  const filled = new Set(projects.flatMap((one) => above(one.folderId)));
  const all = every ? held : held.filter((part) => (part.folder === null ? part.projects.length > 0 : filled.has(part.folder.id)));
  const open = (part: Part): boolean => part.folder === null || !every || !shut.includes(part.folder.id);
  const grip = writes && !phone;
  const cols = useProjectColumns(grip, sort, onSort);
  const bare = state.folders.length === 0;
  const heads = !phone && !bare && all.some((one) => one.projects.length > 0 && open(one));
  return (
    <div>
      {heads && <Table bare="inset" label="Columns" columns={cols} rows={[]} rowKey={(project) => project.id} actions={() => []} />}
      {all.map((part) => (
        <Section key={part.folder?.id ?? ""} part={part} columns={cols} open={open(part)} writes={writes} onToggle={toggle} ask={setAsking} newProject={setMaking} menu={menu} bare={bare} first={part === all[0]} />
      ))}
      {asking !== null && <FolderDialog asking={asking} onClose={() => setAsking(null)} />}
      {making !== null && <NewProject folderId={making} onClose={() => setMaking(null)} />}
    </div>
  );
}

function Section({
  part,
  columns,
  open,
  writes,
  onToggle,
  ask,
  newProject,
  menu,
  bare,
  first,
}: {
  part: Part;
  columns: Column<Project>[];
  open: boolean;
  writes: boolean;
  onToggle: (id: string) => void;
  ask: (asking: Asking) => void;
  newProject: (folderId: string) => void;
  menu: ReturnType<typeof useProjectMenu>;
  bare: boolean;
  first: boolean;
}): ReactNode {
  const drop = useDrop(part.folder?.id ?? null);
  const { folder } = part;
  return (
    <div {...(writes ? drop.on : {})} className={`rounded-md ${drop.over ? "outline-2 outline-edge-strong" : ""}`}>
      {!bare && <Head folder={folder} depth={part.depth} count={part.projects.length} open={open} writes={writes} onToggle={onToggle} ask={ask} newProject={newProject} first={first} />}
      {open && part.projects.length > 0 && (
        <div>
          <Table
            headless={!bare}
            label={folder?.name ?? "Projects"}
            columns={columns}
            rows={part.projects}
            rowKey={(project) => project.id}
            href={(project) => href.project(project.id)}
            rowName={(project) => project.name}
            actions={menu.items}
            onRowMenu={(project, event) => menu.context(event, project)}
          />
        </div>
      )}
    </div>
  );
}

function Head({
  folder,
  depth,
  count,
  open,
  writes,
  onToggle,
  ask,
  first,
  newProject,
}: {
  folder: ProjectFolder | null;
  depth: number;
  count: number;
  open: boolean;
  writes: boolean;
  onToggle: (id: string) => void;
  ask: (asking: Asking) => void;
  first: boolean;
  newProject: (folderId: string) => void;
}): ReactNode {
  const { state } = useApp();
  const phone = useMedia(NARROW);
  const pad = phone ? undefined : { paddingLeft: depth * 16 };
  if (folder === null) {
    return (
      <div style={pad} className={`flex min-h-9 items-center gap-2 text-2xs font-semibold text-faint ${first ? "" : "mt-4"}`}>
        <span>No folder</span>
        <span className="tabular-nums">{count}</span>
      </div>
    );
  }
  const menu: MenuItem[] = [
    { kind: "act", label: "New project", onPick: () => newProject(folder.id) },
    { kind: "act", label: "New folder inside", onPick: () => ask({ what: "new", parentId: folder.id }) },
    { kind: "act", label: "Rename", onPick: () => ask({ what: "rename", folder }) },
    { kind: "act", label: "Move to…", onPick: () => ask({ what: "move", folder }) },
    { kind: "line" },
    { kind: "act", label: "Delete…", danger: true, onPick: () => ask({ what: "delete", folder }) },
  ];
  return (
    <div style={pad} className={`group/row relative flex items-center ${first ? "" : "mt-4"}`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onToggle(folder.id)}
        className="tap flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-0 text-left text-2xs font-semibold text-faint hover:text-fg [@media(pointer:coarse)]:min-h-11"
      >
        <Icon as={ChevronRight} size={13} className={`transition-transform ${open ? "rotate-90" : ""}`} />
        <Icon as={Folder} size={14} />
        <span className="min-w-0 truncate">
          {phone &&
            ways(state.folders, folder).map((one) => (
              <Text key={one.id} role="caption" tone="muted" weight={400}>{one.name} / </Text>
            ))}
          {folder.name}
        </span>
        <span className="tabular-nums">{count}</span>
      </button>
      {writes && <RowActions label={`Folder ${folder.name}`} items={menu} />}
    </div>
  );
}

/** The folders above this one, outermost first, for a phone's heading, which has no step to the right. */
function ways(folders: readonly ProjectFolder[], folder: ProjectFolder): ProjectFolder[] {
  const out: ProjectFolder[] = [];
  for (let up = folders.find((one) => one.id === folder.parentId); up !== undefined; up = folders.find((one) => one.id === up?.parentId)) out.unshift(up);
  return out;
}
