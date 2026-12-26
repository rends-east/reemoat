import { AlertCircle, BarChart3, Blocks, ChevronRight, FolderCog, Inbox, LayoutGrid, Lock, Plus, Repeat, SlidersHorizontal, Sparkles, UserRound, Users, Monitor } from "lucide-react";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { useAuto } from "../automation/hooks";
import { groupAutopilots } from "../automation/words";
import { Icon, IconButton } from "../../ui/bits";
import { useApp } from "../context";
import { DocTree } from "../docs/DocTree";
import { SettingsMenu } from "../settings/SettingsMenu";
import { draggedProject, FolderTree } from "../projects/FolderTree";
import { InboxList } from "../inbox/InboxList";
import { SquadMark } from "../board/Assign";
import { newSquad } from "../squads/Squads";
import { AgentAvatar, StatusMark } from "../parts";
import { rightsOf } from "../roles";
import { go, href, type Route } from "../route";
import { isActive, type Task } from "../types";
import { arranged } from "../views/arrange";
import { useViews } from "../views/box";
import { Pinned } from "../views/Pinned";
import { BUILTIN, BUILTIN_NAME, isBuiltin } from "../views/places";
import { closed as finishedTask } from "../ties";

function Title({ children, action, to, active = false }: { children: ReactNode; action?: ReactNode; to?: string; active?: boolean }): ReactNode {
  return (
    <div className="mt-3 flex min-h-8 items-center gap-2 px-2 first:mt-0">
      <h3 className="min-w-0 flex-1 truncate text-2xs font-semibold text-faint">
        {to === undefined ? children : <a href={to} aria-current={active ? "page" : undefined} className={`tap block truncate hover:text-fg ${active ? "text-fg" : ""}`}>{children}</a>}
      </h3>
      {action}
    </div>
  );
}

export function Row({
  icon,
  lead,
  children,
  to,
  active = false,
  trailing,
}: {
  icon?: ComponentType<{ size?: number | string; className?: string }>;
  lead?: ReactNode;
  children: ReactNode;
  to: string;
  active?: boolean;
  trailing?: ReactNode;
}): ReactNode {
  return (
    <button
      type="button"
      onClick={() => go(to)}
      aria-current={active ? "page" : undefined}
      className={`tap mb-0.5 flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm [@media(pointer:coarse)]:min-h-11 ${
        active ? "bg-raised font-medium" : "hover:bg-raised/60"
      }`}
    >
      {icon !== undefined && <Icon as={icon} size={15} className="text-muted" />}
      {lead}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing}
    </button>
  );
}

const soon = href.page;

export function SidePanel({ route }: { route: Route }): ReactNode {
  if (route.section === "settings") return <SettingsMenu />;
  if (route.section === "work") return <WorkPanel route={route} />;
  if (route.section === "team") return <TeamPanel route={route} />;
  if (route.section === "automations") return <AutomationPanel route={route} />;
  if (route.section === "docs") return <DocTree openId={route.page === "d" ? route.id : null} />;
  return (
    <Row to={soon(route.section, "")} active={route.page === ""}>
      Overview
    </Row>
  );
}

function AutomationPanel({ route }: { route: Route }): ReactNode {
  const { store } = useApp();
  const auto = useAuto();
  useEffect(() => void store.automation.load(), [store]);
  return (
    <>
      <Row icon={Repeat} to={href.section("automations")} active={route.page === ""}>All autopilots</Row>
      {groupAutopilots(auto.list ?? []).map((group) => (
        <div key={group.title}>
          <Title>{group.title}</Title>
          {group.items.map((one) => (
            <Row
              key={one.id}
              to={href.autopilot(one.id)}
              active={route.id === one.id}
            >
              {one.title}
            </Row>
          ))}
        </div>
      ))}
    </>
  );
}

/** A project lists its first few open tasks here; the board holds the rest. */
const SHOWN = 20;
const SHOWN_ROWS = 8;

function WorkPanel({ route }: { route: Route }): ReactNode {
  const { store, state, ui } = useApp();
  const [closed, setClosed] = useState<readonly string[]>([]);
  const current = (task: Task): boolean => route.page === "task" && route.id === task.id;
  const writes = rightsOf(state.workspace?.role).write;
  const views = useViews(store.views);
  const listed = arranged([...BUILTIN, ...(views.views ?? []).map((one) => one.id)], views.preferences).filter((id) => !views.preferences.hidden.includes(id));
  const projects = state.projects.filter((one) => !one.archived);
  return (
    <>
      <Pinned route={route} />
      {route.page === "inbox" ? (
        <Row icon={Inbox} to={href.page("work", "inbox")} active>Inbox</Row>
      ) : (
        <div className="mt-3">
          <InboxList limit={SHOWN_ROWS} />
        </div>
      )}
      <Title action={<IconButton icon={SlidersHorizontal} label="Manage views" size="sm" onClick={() => go(href.page("work", "saved"))} />}>Views</Title>
      {listed.map((id) => {
        const builtin = isBuiltin(id);
        const to = id === "all" ? href.board : id === "mine" ? href.mine() : href.view(id);
        const active = id === "all" ? route.page === "" : id === "mine" ? route.page === "mine" : route.page === "views" && route.id === id;
        return (
          <Row key={id} icon={id === "mine" ? UserRound : LayoutGrid} to={to} active={active}>
            {builtin ? BUILTIN_NAME[id] : views.views?.find((one) => one.id === id)?.name}
          </Row>
        );
      })}
      <Title>Projects</Title>
      <FolderTree
        projects={projects}
        row={(project, menu) => {
        const open = !closed.includes(project.id);
        const own = state.tasks.filter((task) => task.projectId === project.id && !finishedTask(task));
        return (
          <div {...draggedProject(project, writes)}>
            <div className="flex items-center">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setClosed(open ? [...closed, project.id] : closed.filter((one) => one !== project.id))}
                className="tap flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-raised"
              >
                <Icon as={ChevronRight} size={13} className={`text-faint transition-transform ${open ? "rotate-90" : ""}`} />
                <span className="min-w-0 flex-1 truncate">{project.name}</span>
                {project.access === "private" && <Icon as={Lock} size={11} className="text-faint" />}
                <span className="text-2xs text-faint tabular-nums">{own.length}</span>
              </button>
              <IconButton icon={LayoutGrid} label={`Tasks of ${project.name}`} size="sm" active={route.page === "of" && route.id === project.id} onClick={() => go(href.projectTasks(project.id))} />
              {writes && <IconButton icon={Plus} label={`New task in ${project.name}`} size="sm" onClick={() => ui.newTask({ projectId: project.id })} />}
              {menu}
            </div>
            {open &&
              own.slice(0, SHOWN).map((task) => (
                <Row key={task.id} to={href.task(task.id)} active={current(task)} lead={<span className="ml-4 flex"><StatusMark status={task.status} size={12} /></span>}>
                  {task.title}
                </Row>
              ))}
            {open && own.length > SHOWN && <p className="ml-6 px-2 py-1 text-2xs text-faint">{own.length - SHOWN} more on the board</p>}
          </div>
        );
        }}
      />
      {projects.length === 0 && <p className="px-2 py-1 text-xs text-faint">No projects yet.</p>}
      <Row icon={FolderCog} to={soon("work", "projects")} active={route.page === "projects"}>{writes ? "Manage projects" : "All projects"}</Row>
    </>
  );
}

function TeamPanel({ route }: { route: Route }): ReactNode {
  const { state, ui } = useApp();
  const waiting = state.tasks.filter((task) => task.status === "in_review" || task.status === "blocked");
  const working = state.tasks.filter((task) => isActive(task.run) && task.run?.status === "running");
  const writes = rightsOf(state.workspace?.role).write;
  const count = (value: number | string): ReactNode => <span className="text-2xs text-faint tabular-nums">{value}</span>;
  const online = state.machines.filter((one) => one.online).length;
  const agentsHere = route.page === "" || (route.page === "agents" && route.id === null);
  return (
    <>
      {waiting.length > 0 && <Title>Needs attention</Title>}
      {waiting.map((task) => (
        <Row key={task.id} icon={AlertCircle} to={href.task(task.id)}>{task.title}</Row>
      ))}
      {working.length > 0 && <Title>Working now</Title>}
      {working.map((task) => (
        <Row key={task.id} to={href.task(task.id)} lead={<AgentAvatar agent={state.agents.find((one) => one.id === task.run?.agentId)} size={20} />}>{task.title}</Row>
      ))}
      <Title to={href.page("team", "agents")} active={agentsHere} action={writes && <IconButton icon={Plus} label="New agent" size="sm" onClick={ui.newAgent} />}>Agents</Title>
      {state.agents.filter((one) => one.archived !== true).map((agent) => (
        <Row
          key={agent.id}
          to={writes ? href.agent(agent.id) : href.section("team")}
          active={route.page === "agents" && route.id === agent.id}
          lead={<AgentAvatar agent={agent} size={20} dim={!agent.online} />}
          trailing={!agent.online && <span className="text-2xs text-faint">offline</span>}
        >
          {agent.name}
        </Row>
      ))}
      {state.agents.length === 0 && <p className="px-2 py-1 text-xs text-faint">No agents yet.</p>}
      {writes && (
        <>
          <Title to={href.page("team", "squads")} active={route.page === "squads" && route.id === null} action={<IconButton icon={Plus} label="New squad" size="sm" onClick={newSquad} />}>Squads</Title>
          {state.squads.map((squad) => (
            <Row key={squad.id} to={href.squad(squad.id)} active={route.page === "squads" && route.id === squad.id} lead={<SquadMark size={15} />}>
              {squad.name}
            </Row>
          ))}
          {state.squads.length === 0 && <p className="px-2 py-1 text-xs text-faint">No squads yet.</p>}
        </>
      )}
      <Title>Resources</Title>
      <Row icon={Users} to={href.page("team", "people")} active={route.page === "people"} trailing={count(state.members.length)}>Members</Row>
      {writes && (
        <>
          <Row icon={Sparkles} to={soon("team", "skills")} active={route.page === "skills"} trailing={state.skills === null ? undefined : count(state.skills.length)}>Skills</Row>
          <Row icon={Blocks} to={href.apps} active={route.page === "apps"}>Apps</Row>
          <Row icon={Monitor} to={soon("team", "runtimes")} active={route.page === "runtimes" || route.page === "machines"} trailing={count(`${online} online`)}>Machines</Row>
          <Row icon={BarChart3} to={href.analytics()} active={route.page === "analytics"}>Analytics</Row>
        </>
      )}
    </>
  );
}
