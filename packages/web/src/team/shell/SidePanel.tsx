import { TEMPLATE_MARK, triggerMark } from "../automation/marks";
import { TEMPLATES } from "../automation/templates";
import { AlarmClock, ArrowDown, ArrowUp, BarChart3, Blocks, EyeOff, Link2, Lock, Pencil, Plus, Repeat, Sparkles, Trash2, Users, Monitor } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActionMenu, Dot, Icon, IconButton, PanelItem, PanelNote, PanelRename, PanelRow, PanelSection, useReorder } from "@reemoat/ui";
import { useAuto } from "../automation/hooks";
import { groupAutopilots } from "../automation/words";
import type { MenuItem } from "../../ui/kit/menuModel";
import { useApp } from "../context";
import { DocTree } from "../docs/DocTree";
import { SettingsMenu } from "../settings/SettingsMenu";
import { FolderDialog, FolderTree, useOpenProjects } from "../projects/FolderTree";
import { projectHref } from "../projects/lastTab";
import { ProjectIcon } from "../projects/ProjectIcon";
import { useProjectMenu } from "../projects/menu";
import { finished } from "../projects/words";
import { NewProject } from "../projects/NewProject";
import { RowActions } from "../../ui/kit/RowActions";
import { ConfirmAct } from "../settings/kit";
import { InboxPanel } from "../inbox/InboxList";
import { NewSquadButton } from "../squads/actions";
import { SquadFace } from "../squads/Face";
import { AgentAvatar, copy, StatusMark } from "../parts";
import { rightsOf } from "../roles";
import { go, href, type Route } from "../route";
import { isActive, type Task } from "../types";
import { arranged, movedIn } from "../views/arrange";
import { useViews } from "../views/box";
import { viewIcon } from "../views/icons";
import { Pinned } from "../views/Pinned";
import { BUILTIN, BUILTIN_NAME, isBuiltin } from "../views/places";
import { RenameView } from "../views/TasksPage";
import { closed as finishedTask } from "../ties";

const soon = href.page;

export function SidePanel({ route }: { route: Route }): ReactNode {
  if (route.section === "settings") return <SettingsMenu />;
  if (route.section === "work") return <WorkPanel route={route} />;
  if (route.section === "team") return <TeamPanel route={route} />;
  if (route.section === "automations") return <AutomationPanel route={route} />;
  if (route.section === "docs") return <DocTree openId={route.page === "d" ? route.id : null} />;
  return (
    <PanelSection>
      <PanelRow to={soon(route.section, "")} active={route.page === ""} label="Overview" />
    </PanelSection>
  );
}

function AutomationPanel({ route }: { route: Route }): ReactNode {
  const { store } = useApp();
  const auto = useAuto();
  useEffect(() => void store.automation.load(), [store]);
  const shown = groupAutopilots(auto.list ?? []).flatMap((group) => group.items);
  return (
    <>
      <PanelSection>
        <PanelRow icon={Repeat} to={href.section("automations")} active={route.page === ""} label="All autopilots" {...(auto.list !== null && { count: shown.length })} />
        <PanelRow icon={AlarmClock} to={href.page("automations", "wakeups")} active={route.page === "wakeups"} label="Wake-ups" />
      </PanelSection>
      {shown.length > 0 && (
        <PanelSection title="Autopilots">
          {shown.map((one) => (
            <PanelRow key={one.id} icon={triggerMark(one)} faint={one.status === "paused"} to={href.autopilot(one.id)} active={route.id === one.id} label={one.title} />
          ))}
        </PanelSection>
      )}
      <PanelSection title="From a template">
        {TEMPLATES.slice(0, 3).map((one) => (
          <PanelRow key={one.id} icon={TEMPLATE_MARK[one.mark]} to={href.page("automations", `new/${one.id}`)} active={route.page === "new" && route.id === one.id} label={one.name} />
        ))}
      </PanelSection>
    </>
  );
}

/** A project lists its first few open tasks here; the board holds the rest. */
const SHOWN = 20;

function WorkPanel({ route }: { route: Route }): ReactNode {
  const { store, state, ui } = useApp();
  const current = (task: Task): boolean => route.page === "task" && route.id === task.id;
  const writes = rightsOf(state.workspace?.role).write;
  const views = useViews(store.views);
  const fold = useOpenProjects(state.workspace?.id ?? "");
  const menu = useProjectMenu("panel");
  // The project one stands in: on any of its tabs, and on the page of one of its tasks.
  const at = route.section !== "work" ? null : route.page === "projects" || route.page === "of" ? route.id : route.page === "task" ? (state.tasks.find((task) => task.id === route.id)?.projectId ?? null) : null;
  const projects = state.projects.filter((one) => one.id === at || (!one.archived && !finished(one)));
  const [making, setMaking] = useState(false);
  const [folder, setFolder] = useState(false);
  return (
    <>
      <Pinned route={route} />
      <InboxPanel />
      <ViewsSection route={route} />
      <PanelSection title="Projects" {...(writes && { dropId: "" })} action={writes && <PlusMenu label="New in projects" items={[{ kind: "act", label: "New project", onPick: () => setMaking(true) }, { kind: "act", label: "New folder", onPick: () => setFolder(true) }]} />}>
        <FolderTree
          projects={projects}
          order={views.preferences.projects}
          onOrder={(next) => void store.views.arrange({ projects: next })}
          row={(project, { move, depth, drag, heldOver }) => {
            const open = fold.open.includes(project.id);
            const own = state.tasks.filter((task) => task.projectId === project.id && !finishedTask(task));
            // A finger finds "New task" in the "…", and the name needs the room.
            return (
              <>
                <div onContextMenu={(event) => menu.context(event, project, move)}>
                  <PanelRow
                    expanded={open}
                    onFold={{ label: `${open ? "Fold" : "Unfold"} ${project.name}`, press: () => fold.toggle(project.id) }}
                    to={projectHref(project.id)}
                    active={at === project.id}
                    sign={<ProjectIcon project={project} />}
                    label={project.name}
                    title={project.name}
                    note={heldOver ?? (project.access === "private" ? <Icon as={Lock} size={14} /> : undefined)}
                    {...(heldOver === null && own.length > 0 && { count: own.length })}
                    indent={depth}
                    drag={drag}
                    {...(writes && !project.archived && { act: { icon: Plus, label: `New task in ${project.name}`, onPress: () => ui.newTask({ projectId: project.id }), touch: false } })}
                    actions={<RowActions label={`Actions for ${project.name}`} items={() => menu.items(project, move)} />}
                  />
                </div>
                {open &&
                  own.slice(0, SHOWN).map((task) => (
                    <PanelRow key={task.id} to={href.task(task.id)} active={current(task)} sign={<StatusMark status={task.status} size={12} />} label={task.title} indent={depth} />
                  ))}
                {open && own.length > SHOWN && <PanelRow faint to={href.projectTasks(project.id)} sign={null} label={`${own.length - SHOWN} more`} indent={depth} />}
              </>
            );
          }}
        />
        {state.projects.length === 0 && <PanelNote>No projects yet.</PanelNote>}
        <PanelRow faint to={soon("work", "projects")} active={route.page === "projects" && route.id === null} label="All projects" />
      </PanelSection>
      {menu.dialogs}
      {making && <NewProject onClose={() => setMaking(false)} />}
      {folder && <FolderDialog asking={{ what: "new", parentId: null }} onClose={() => setFolder(false)} />}
    </>
  );
}

/** The one "+" of a heading that makes more than one thing. */
function PlusMenu({ label, items }: { label: string; items: MenuItem[] }): ReactNode {
  const button = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton ref={button} icon={Plus} label={label} expanded={open} haspopup="menu" onClick={() => setOpen(!open)} />
      {open && <ActionMenu anchor={button} label={label} items={items} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The built-in views and the saved ones in the person's order, dragged into it, with a "+" that makes one and names it in place. */
function ViewsSection({ route }: { route: Route }): ReactNode {
  const { store, state } = useApp();
  const views = useViews(store.views);
  const writes = rightsOf(state.workspace?.role).write;
  const [renaming, setRenaming] = useState<string | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const cancelled = useRef(false);
  const { hidden } = views.preferences;
  const all = arranged([...BUILTIN, ...(views.views ?? []).map((one) => one.id)], views.preferences);
  const listed = all.filter((id) => !hidden.includes(id));
  const put = (next: string[]): void => void store.views.arrange({ order: [...next, ...all.filter((id) => !next.includes(id))] });
  const reorder = useReorder({ ids: listed, enabled: true, onMove: put });
  const made = async (): Promise<void> => {
    const view = await store.views.newView();
    if (view === null) return;
    cancelled.current = false;
    go(href.view(view.id));
    setRenaming(view.id);
  };
  const named = (id: string, next: string): void => {
    setRenaming(null);
    const view = views.views?.find((one) => one.id === id);
    const name = next.trim();
    if (cancelled.current || view === undefined || name === "" || name === view.name) return;
    void store.views.patch(id, { name });
  };
  const shared = views.views?.find((one) => one.id === sharing);
  return (
    <>
      <PanelSection title="Views" action={writes && <IconButton icon={Plus} label="New view" onClick={() => void made()} />}>
        {listed.map((id, index) => {
          const builtin = isBuiltin(id);
          const view = views.views?.find((one) => one.id === id);
          const name = builtin ? BUILTIN_NAME[id] : (view?.name ?? "");
          const to = id === "all" ? href.board : id === "mine" ? href.mine() : href.view(id);
          const active = id === "all" ? route.page === "" : id === "mine" ? route.page === "mine" : route.page === "views" && route.id === id;
          const mayChange = view !== undefined && (view.ownerId === state.me?.id || (view.visibility === "workspace" && (state.workspace?.role === "owner" || state.workspace?.role === "admin")));
          const step = (by: -1 | 1): void => put(movedIn(listed, index, index + by));
          const items = (): MenuItem[] => [
            ...(mayChange ? ([{ kind: "act", label: "Rename or share…", icon: Pencil, onPick: () => setSharing(id) }] satisfies MenuItem[]) : []),
            { kind: "act", label: "Copy link", icon: Link2, onPick: () => copy(`${window.location.origin}${window.location.pathname}${to}`, "Link") },
            { kind: "act", label: "Move up", icon: ArrowUp, disabled: index === 0, onPick: () => step(-1) },
            { kind: "act", label: "Move down", icon: ArrowDown, disabled: index === listed.length - 1, onPick: () => step(1) },
            { kind: "act", label: "Remove from the side panel", icon: EyeOff, onPick: () => void store.views.arrange({ hidden: [...hidden, id] }) },
            ...(mayChange ? ([{ kind: "line" }, { kind: "act", label: "Delete…", icon: Trash2, danger: true, onPick: () => setDeleting(id) }] satisfies MenuItem[]) : []),
          ];
          return (
            <PanelItem key={id} drag={reorder.item(id)}>
              <PanelRow
                icon={viewIcon(id)}
                to={to}
                active={active}
                label={name}
                drag={reorder.press(id)}
                actions={<RowActions label={`Actions for ${name}`} items={items} />}
                {...(renaming === id && { edit: <PanelRename value={name} label="View name" max={80} onDone={(next) => named(id, next)} onCancel={() => ((cancelled.current = true), setRenaming(null))} /> })}
              />
            </PanelItem>
          );
        })}
        <PanelRow faint to={soon("work", "saved")} active={route.page === "saved"} label="All views" />
      </PanelSection>
      {shared !== undefined && <RenameView id={shared.id} name={shared.name} shared={shared.visibility === "workspace"} mine={shared.scope === "my"} onClose={() => setSharing(null)} />}
      {deleting !== null && (
        <ConfirmAct title={`Delete the view ${views.views?.find((one) => one.id === deleting)?.name ?? ""}?`} words="This cannot be undone." act="Delete" onAct={() => void store.views.remove(deleting)} onClose={() => setDeleting(null)} />
      )}
    </>
  );
}

function TeamPanel({ route }: { route: Route }): ReactNode {
  const { state, ui } = useApp();
  const working = new Set(state.tasks.filter((task) => isActive(task.run) && task.run?.status === "running").map((task) => task.run?.agentId));
  const writes = rightsOf(state.workspace?.role).write;
  const online = state.machines.filter((one) => one.online).length;
  const agentsHere = route.page === "" || (route.page === "agents" && route.id === null);
  return (
    <>
      <PanelSection title="Agents" to={href.page("team", "agents")} active={agentsHere} action={writes && <IconButton icon={Plus} label="New agent" onClick={ui.newAgent} />}>
        {state.agents.filter((one) => one.archived !== true).map((agent) => (
          <PanelRow
            key={agent.id}
            to={writes ? href.agent(agent.id) : href.section("team")}
            active={route.page === "agents" && route.id === agent.id}
            slim face={<AgentAvatar agent={agent} size={16} dim={!agent.online} />}
            note={agent.online ? undefined : "offline"}
            label={agent.name}
            {...(working.has(agent.id) && { mark: <Dot tone="live" />, labelAria: `${agent.name}, working` })}
          />
        ))}
        {state.agents.length === 0 && <PanelNote>No agents yet.</PanelNote>}
      </PanelSection>
      {writes && (
        <PanelSection title="Squads" to={href.page("team", "squads")} active={route.page === "squads" && route.id === null} action={<NewSquadButton />}>
          {state.squads.map((squad) => (
            <PanelRow key={squad.id} to={href.squad(squad.id)} active={route.page === "squads" && route.id === squad.id} slim face={<SquadFace squad={squad} size={16} />} label={squad.name} />
          ))}
          {state.squads.length === 0 && <PanelNote>No squads yet.</PanelNote>}
        </PanelSection>
      )}
      <PanelSection title="Resources">
        <PanelRow icon={Users} to={href.page("team", "people")} active={route.page === "people"} count={state.members.length} label="Members" />
        {writes && (
          <>
            <PanelRow icon={Sparkles} to={soon("team", "skills")} active={route.page === "skills"} count={state.skills?.length} label="Skills" />
            <PanelRow icon={Blocks} to={href.apps} active={route.page === "apps"} label="Apps" />
            <PanelRow icon={Monitor} to={soon("team", "runtimes")} active={route.page === "runtimes" || route.page === "machines"} count={`${online} online`} label="Machines" />
            <PanelRow icon={BarChart3} to={href.analytics()} active={route.page === "analytics"} label="Analytics" />
          </>
        )}
      </PanelSection>
    </>
  );
}
