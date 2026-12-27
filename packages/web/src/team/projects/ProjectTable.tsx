import { Text } from "@reemoat/ui";
import { ChevronRight, Folder, Lock } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { Table, type Column } from "../../ui/kit/Table";
import type { MenuItem } from "../../ui/kit/ActionMenu";
import { RowActions } from "../../ui/kit/RowActions";
import { NARROW, useMedia } from "../../ui/kit/Floating";
import { useApp } from "../context";
import { PRIORITY_NAME, PriorityMark } from "../parts";
import { rightsOf } from "../roles";
import { href } from "../route";
import type { Project, ProjectFolder } from "../types";
import { Dates, LeadName, ProgressRing } from "./fields";
import { FolderDialog, useDrop, useShut, type Asking } from "./FolderTree";
import { parts, type Part } from "./folders";
import { PROJECT_STATUS_NAME } from "./words";

/** What a dragged project carries is `FolderTree`'s; the name is the grip, since a table row cannot be dragged. */
const DRAGGED = "application/x-reemoat-project";

function Name({ project, grip }: { project: Project; grip: boolean }): ReactNode {
  return (
    <span
      draggable={grip}
      onDragStart={(event) => event.dataTransfer.setData(DRAGGED, project.id)}
      className="flex min-w-0 items-center gap-1 font-medium"
    >
      <span className="min-w-0 truncate">{project.name}</span>
      {project.access === "private" && (
        <span className="inline-flex shrink-0">
          <Icon as={Lock} size={13} className="text-muted" />
          <span className="sr-only">Private</span>
        </span>
      )}
    </span>
  );
}

export function projectColumns(grip: boolean): Column<Project>[] {
  return [
    { id: "name", name: "Name", cell: (project) => <Name project={project} grip={grip} /> },
    { id: "state", name: "State", width: "7.5rem", cell: (project) => PROJECT_STATUS_NAME[project.status] },
    {
      id: "priority",
      name: "Priority",
      width: "6.5rem",
      hideBelow: "md",
      cell: (project) =>
        project.priority === "none" ? null : (
          <span className="flex min-w-0 items-center gap-2">
            <PriorityMark priority={project.priority} />
            <span className="truncate">{PRIORITY_NAME[project.priority]}</span>
          </span>
        ),
    },
    { id: "lead", name: "Lead", width: "8rem", hideBelow: "md", cell: (project) => (project.leadId === null ? null : <LeadName leadType={project.leadType} leadId={project.leadId} />) },
    { id: "progress", name: "Progress", width: "6rem", cell: (project) => <ProgressRing project={project} /> },
    { id: "dates", name: "Dates", width: "10.5rem", hideBelow: "lg", cell: (project) => <Dates project={project} /> },
  ];
}

/** The projects in folders that open and close, as tables under one set of column heads. */
export function ProjectTable({ projects }: { projects: Project[] }): ReactNode {
  const { state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const phone = useMedia(NARROW);
  const { shut, toggle } = useShut(state.workspace?.id ?? "");
  const [asking, setAsking] = useState<Asking | null>(null);
  const all = parts(state.folders, projects);
  const cols = projectColumns(writes && !phone);
  const heads = !phone && state.folders.length > 0 && all.some((one) => one.projects.length > 0 && (one.folder === null || !shut.includes(one.folder.id)));
  return (
    <div>
      {heads && (
        <div aria-hidden="true">
          <Table bare="inset" label="Columns" columns={cols} rows={[]} rowKey={(project) => project.id} {...(writes && state.folders.length > 0 && { actions: () => [] })} />
        </div>
      )}
      {all.map((part) => (
        <Section key={part.folder?.id ?? ""} part={part} grip={writes && !phone} open={part.folder === null || !shut.includes(part.folder.id)} writes={writes} onToggle={toggle} ask={setAsking} bare={state.folders.length === 0} first={part === all[0]} />
      ))}
      {asking !== null && <FolderDialog asking={asking} onClose={() => setAsking(null)} />}
    </div>
  );
}

function Section({
  part,
  grip,
  open,
  writes,
  onToggle,
  ask,
  bare,
  first,
}: {
  part: Part;
  grip: boolean;
  open: boolean;
  writes: boolean;
  onToggle: (id: string) => void;
  ask: (asking: Asking) => void;
  bare: boolean;
  first: boolean;
}): ReactNode {
  const { state } = useApp();
  const drop = useDrop(part.folder?.id ?? null);
  const { folder } = part;
  const items = (project: Project): MenuItem[] => [{ kind: "act", label: "Move to folder…", onPick: () => ask({ what: "file", project }) }];
  return (
    <div {...(writes ? drop.on : {})} className={`rounded-md ${drop.over ? "outline-2 outline-edge-strong" : ""}`}>
      {!bare && <Head folder={folder} depth={part.depth} count={part.projects.length} open={open} writes={writes} onToggle={onToggle} ask={ask} first={first} />}
      {open && part.projects.length > 0 && (
        <div>
          <Table
            headless={!bare}
            label={folder?.name ?? "Projects"}
            columns={projectColumns(grip)}
            rows={part.projects}
            rowKey={(project) => project.id}
            href={(project) => href.project(project.id)}
            rowName={(project) => project.name}
            {...(writes && state.folders.length > 0 && { actions: items })}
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
}: {
  folder: ProjectFolder | null;
  depth: number;
  count: number;
  open: boolean;
  writes: boolean;
  onToggle: (id: string) => void;
  ask: (asking: Asking) => void;
  first: boolean;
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
