import { TEMPLATE_MARK, triggerMark } from "../automation/marks";
import { TEMPLATES } from "../automation/templates";
import { AlarmClock, ArrowDown, ArrowUp, BarChart3, Blocks, Bot, UsersRound, LayoutGrid, EyeClosed, Link2, Lock, Pencil, Plus, Repeat, Sparkles, Trash2, Users, Monitor } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Choices, Dot, Grow, Icon, IconButton, Inline, PanelItem, PanelNote, PanelRename, PanelRow, PanelSection, Signs, useDismissible, useReorder, type ChoiceItem } from "@reemoat/ui";
import { useAuto } from "../automation/hooks";
import { groupAutopilots } from "../automation/words";
import type { MenuItem } from "../../ui/kit/menuModel";
import { useApp } from "../context";
import { DocTree } from "../docs/DocTree";
import { PlusMenu } from "../PlusMenu";
import { SettingsMenu } from "../settings/SettingsMenu";
import { FolderDialog, FolderTree, useOpenProjects } from "../projects/FolderTree";
import { projectHref } from "../projects/lastTab";
import { ProjectIcon } from "../projects/ProjectIcon";
import { useProjectMenu } from "../projects/menu";
import { offered } from "../projects/words";
import { NewProject } from "../projects/NewProject";
import { RowActions } from "../../ui/kit/RowActions";
import { ConfirmAct } from "../settings/kit";
import { InboxPanel } from "../inbox/InboxList";
import { newTeamItems, NewSquadButton } from "../squads/actions";
import { SquadFace } from "../squads/Face";
import { AgentAvatar, copy, StatusMark } from "../parts";
import { rightsOf } from "../roles";
import { go, href, type Route } from "../route";
import { isActive, type Task } from "../types";
import { arranged, movedIn } from "../views/arrange";
import { setArranging, useArranging } from "../views/arranging";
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

const SHOWN = 20;

function WorkPanel({ route }: { route: Route }): ReactNode {
  const { store, state, ui } = useApp();
  const current = (task: Task): boolean => route.page === "task" && route.id === task.id;
  const writes = rightsOf(state.workspace?.role).write;
  const views = useViews(store.views);
  const fold = useOpenProjects(state.workspace?.id ?? "");
  const menu = useProjectMenu("panel");
  const at = route.section !== "work" ? null : route.page === "projects" || route.page === "of" ? route.id : route.page === "task" ? (state.tasks.find((task) => task.id === route.id)?.projectId ?? null) : null;
  const projects = offered(state.projects, at);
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
            const under = Math.min(4, depth + 1) as 1 | 2 | 3 | 4;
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
                    <PanelRow key={task.id} to={href.task(task.id)} active={current(task)} sign={<StatusMark status={task.status} size={12} />} label={task.title} indent={under} />
                  ))}
                {open && own.length > SHOWN && <PanelRow faint to={href.projectTasks(project.id)} sign={null} label={`${own.length - SHOWN} more`} indent={under} />}
              </>
            );
          }}
        />
        {state.projects.length === 0 && <PanelNote>No projects yet…</PanelNote>}
        <PanelRow faint to={soon("work", "projects")} active={route.page === "projects" && route.id === null} label="All projects" shortcut="goProjects" />
      </PanelSection>
      {menu.dialogs}
      {making && <NewProject onClose={() => setMaking(false)} />}
      {folder && <FolderDialog asking={{ what: "new", parentId: null }} onClose={() => setFolder(false)} />}
    </>
  );
}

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
  const arranging = useArranging().on;
  const [was, setWas] = useState(arranging);
  const [leaving, setLeaving] = useState(false);
  if (was !== arranging) {
    setWas(arranging);
    setLeaving(!arranging && hidden.length > 0 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  const listed = arranging || leaving ? all : all.filter((id) => !hidden.includes(id));
  const put = (next: string[]): void => {
    const moved = [...next];
    void store.views.arrange({ order: all.map((id) => (listed.includes(id) ? moved.shift()! : id)) });
  };
  const reorder = useReorder({ ids: listed, enabled: true, grip: arranging, onMove: put });
  useDismissible("ask", () => setArranging(false), arranging);
  const block = useRef<HTMLDivElement | null>(null);
  const before = useRef(arranging);
  useLayoutEffect(() => {
    if (before.current === arranging) return;
    before.current = arranging;
    const box = block.current;
    if (box === null || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const one of box.querySelectorAll(arranging ? "[data-swap]" : "[data-open] > span:first-child")) one.animate({ opacity: [0, 1] }, { duration: 120 });
    const rows = [...box.querySelectorAll<HTMLElement>("[data-view]")].filter((one) => hidden.includes(one.dataset["view"]!));
    const folds = rows.map((row) => {
      const open = { height: `${row.offsetHeight}px`, opacity: 1, marginTop: "0px", overflow: "hidden" };
      const shut = { height: "0px", opacity: 0, marginTop: "-2px", overflow: "hidden" };
      return row.animate(arranging ? [shut, open] : [open, shut], { duration: 160, easing: "ease-out", fill: arranging ? "none" : "forwards" });
    });
    if (arranging) return;
    const last = folds.at(-1);
    if (last === undefined) setLeaving(false);
    else last.onfinish = () => setLeaving(false);
  }, [arranging]);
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
      <div ref={block} className="contents">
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
              { kind: "act", label: "Hide", icon: EyeClosed, onPick: () => void store.views.arrange({ hidden: [...hidden, id] }) },
              ...(mayChange ? ([{ kind: "line" }, { kind: "act", label: "Delete…", icon: Trash2, danger: true, onPick: () => setDeleting(id) }] satisfies MenuItem[]) : []),
            ];
            const off = hidden.includes(id);
            const project = view?.projectId == null ? undefined : state.projects.find((one) => one.id === view.projectId);
            const told = [project?.name, view?.visibility === "workspace" ? "Shared" : undefined].filter((one) => one !== undefined).join(" · ");
            const { "data-dragging": held, ...press } = reorder.press(id);
            return (
              <PanelItem key={id} drag={{ ...reorder.item(id), "data-view": id }}>
                <PanelRow
                  icon={viewIcon(id)}
                  {...(builtin && (id === "all" || id === "mine") && { shortcut: id === "all" ? "goTasks" : "goMine" })}
                  to={to}
                  active={active}
                  label={name}
                  {...(told !== "" && { title: told })}
                  {...(arranging
                    ? {
                        faint: off,
                        drag: held === undefined ? {} : { "data-dragging": held },
                        grip: { label: `Move ${name}; arrows move it`, press, onStep: step },
                        eye: { shown: !off, label: `${off ? "Show" : "Hide"} ${name}`, onPress: () => void store.views.arrange({ hidden: off ? hidden.filter((one) => one !== id) : [...hidden, id] }) },
                      }
                    : { drag: reorder.press(id), actions: <RowActions label={`Actions for ${name}`} items={items} /> })}
                  {...(renaming === id && { edit: <PanelRename value={name} label="View name" max={80} onDone={(next) => named(id, next)} onCancel={() => ((cancelled.current = true), setRenaming(null))} /> })}
                />
              </PanelItem>
            );
          })}
          <PanelRow faint open={arranging} onPress={() => setArranging(!arranging)} label={arranging ? "Done" : "All views"} />
        </PanelSection>
      </div>
      {shared !== undefined && <RenameView id={shared.id} name={shared.name} shared={shared.visibility === "workspace"} mine={shared.scope === "my"} onClose={() => setSharing(null)} />}
      {deleting !== null && (
        <ConfirmAct title={`Delete the view ${views.views?.find((one) => one.id === deleting)?.name ?? ""}?`} words="This cannot be undone." act="Delete" onAct={() => void store.views.remove(deleting)} onClose={() => setDeleting(null)} />
      )}
    </>
  );
}

type Roster = "all" | "agents" | "squads";

let kept: { person: string | null; value: Roster; at: string } = { person: null, value: "all", at: "" };

const shownKind = (route: Route): "agents" | "squads" | null =>
  route.page === "agents" && route.id !== "new" ? "agents" : route.page === "squads" && route.id !== "new" && route.id !== "import" ? "squads" : null;

function TeamPanel({ route }: { route: Route }): ReactNode {
  const { state, ui } = useApp();
  const working = new Set(state.tasks.filter((task) => isActive(task.run) && task.run?.status === "running").map((task) => task.run?.agentId));
  const writes = rightsOf(state.workspace?.role).write;
  const online = state.machines.filter((one) => one.online).length;
  const person = state.me?.id ?? null;
  const here = `${route.page}/${route.id ?? ""}`;
  const [, redraw] = useState(0);
  if (kept.person !== person) kept = { person, value: "all", at: "" };
  if (kept.at !== here) {
    const list: Roster | null = route.page === "" ? "all" : route.id === null && (route.page === "agents" || route.page === "squads") ? route.page : null;
    const shown = shownKind(route);
    kept = { person, at: here, value: list ?? (kept.value === "all" || shown === null ? kept.value : shown) };
  }
  const roster = kept.value;
  const pages = { all: href.section("team"), agents: href.page("team", "agents"), squads: href.page("team", "squads") };
  const choose = (next: Roster): void => {
    kept = { ...kept, value: next };
    redraw((turn) => turn + 1);
    go(pages[next]);
  };
  const choices: ChoiceItem<Roster>[] = [
    { value: "all", label: "All", icon: LayoutGrid, href: pages.all },
    { value: "agents", label: "Agents", icon: Bot, href: pages.agents },
    { value: "squads", label: "Squads", icon: UsersRound, href: pages.squads },
  ];
  const agents = state.agents.filter((one) => one.archived !== true).map((agent) => (
    <PanelRow
      key={agent.id}
      to={writes ? href.agent(agent.id) : pages.agents}
      active={route.page === "agents" && route.id === agent.id}
      slim face={<AgentAvatar agent={agent} size={16} dim={!agent.online} />}
      note={agent.online ? undefined : "offline"}
      label={agent.name}
      {...(working.has(agent.id) && { mark: <Dot tone="live" />, labelAria: `${agent.name}, working` })}
    />
  ));
  const squads = state.squads.map((squad) => (
    <PanelRow key={squad.id} to={href.squad(squad.id)} active={route.page === "squads" && route.id === squad.id} slim face={<SquadFace squad={squad} size={16} />} label={squad.name} />
  ));
  const listed = roster === "all" ? [...agents, ...squads] : roster === "agents" ? agents : squads;
  const none = roster === "all" ? "Nothing here yet…" : roster === "agents" ? "No agents yet…" : "No squads yet…";
  return (
    <>
      {writes ? (
        <PanelSection
          label={choices.find((one) => one.value === roster)!.label}
          lead={
            <Inline gap="2xs" controls="sm">
              <Choices label="Agents and squads" items={choices} value={roster} onChange={choose} />
              <Grow />
              <Signs>
                {roster === "all" && <PlusMenu label="New in the team" items={newTeamItems(ui.newAgent)} />}
                {roster === "agents" && <IconButton icon={Plus} label="New agent" onClick={ui.newAgent} />}
                {roster === "squads" && <NewSquadButton label="New squad" />}
              </Signs>
            </Inline>
          }
        >
          {listed}
          {listed.length === 0 && <PanelNote>{none}</PanelNote>}
        </PanelSection>
      ) : (
        <PanelSection title="Agents" to={pages.agents} active={route.page === "" || (route.page === "agents" && route.id === null)}>
          {agents}
          {agents.length === 0 && <PanelNote>No agents yet…</PanelNote>}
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
