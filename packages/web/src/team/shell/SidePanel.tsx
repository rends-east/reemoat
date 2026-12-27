import { AlarmClock, AlertCircle, BarChart3, Blocks, FolderCog, Inbox, LayoutGrid, Lock, Plus, Repeat, SlidersHorizontal, Sparkles, UserRound, Users, Monitor, Webhook, Hand } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Icon, IconButton, PanelNote, PanelRow, PanelSection } from "@reemoat/ui";
import { useAuto } from "../automation/hooks";
import { groupAutopilots } from "../automation/words";
import type { MenuItem } from "../../ui/kit/menuModel";
import { useApp } from "../context";
import { DocTree } from "../docs/DocTree";
import { SettingsMenu } from "../settings/SettingsMenu";
import { draggedProject, FolderTree } from "../projects/FolderTree";
import { RowActions } from "../../ui/kit/RowActions";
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
  return (
    <>
      <PanelSection>
        <PanelRow icon={Repeat} to={href.section("automations")} active={route.page === ""} label="All autopilots" />
      </PanelSection>
      {groupAutopilots(auto.list ?? []).map((group) => (
        <PanelSection key={group.title} title={group.title}>
          {group.items.map((one) => (
            <PanelRow key={one.id} icon={one.triggerKinds.includes("schedule") ? AlarmClock : one.triggerKinds.includes("webhook") ? Webhook : Hand} to={href.autopilot(one.id)} active={route.id === one.id} label={one.title} />
          ))}
        </PanelSection>
      ))}
    </>
  );
}

/** A project lists its first few open tasks here; the board holds the rest. */
const SHOWN = 20;
const SHOWN_ROWS = 5;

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
        <PanelSection label="Inbox">
          <PanelRow icon={Inbox} to={href.page("work", "inbox")} active label="Inbox" />
        </PanelSection>
      ) : (
        <InboxList limit={SHOWN_ROWS} />
      )}
      <PanelSection title="Views" action={<IconButton icon={SlidersHorizontal} label="Manage views" onClick={() => go(href.page("work", "saved"))} />}>
        {listed.map((id) => {
          const builtin = isBuiltin(id);
          const to = id === "all" ? href.board : id === "mine" ? href.mine() : href.view(id);
          const active = id === "all" ? route.page === "" : id === "mine" ? route.page === "mine" : route.page === "views" && route.id === id;
          return <PanelRow key={id} icon={id === "mine" ? UserRound : LayoutGrid} to={to} active={active} label={builtin ? BUILTIN_NAME[id] : views.views?.find((one) => one.id === id)?.name} />;
        })}
      </PanelSection>
      <PanelSection title="Projects">
        <FolderTree
          projects={projects}
          row={(project, folderItems, depth) => {
            const open = !closed.includes(project.id);
            const own = state.tasks.filter((task) => task.projectId === project.id && !finishedTask(task));
            const items = (): MenuItem[] => [
              { kind: "act", label: "Tasks", icon: LayoutGrid, onPick: () => go(href.projectTasks(project.id)) },
              ...folderItems,
            ];
            return (
              <>
                <PanelRow
                  expanded={open}
                  open={open}
                  onPress={() => setClosed(open ? [...closed, project.id] : closed.filter((one) => one !== project.id))}
                  label={project.name}
                  note={project.access === "private" ? <Icon as={Lock} size={14} /> : undefined}
                  count={own.length}
                  indent={depth}
                  drag={draggedProject(project, writes)}
                  {...(writes && { add: { label: `New task in ${project.name}`, onPress: () => ui.newTask({ projectId: project.id }) } })}
                  actions={<RowActions label={`Actions for ${project.name}`} items={items} />}
                />
                {open &&
                  own.slice(0, SHOWN).map((task) => (
                    <PanelRow key={task.id} to={href.task(task.id)} active={current(task)} slim face={<StatusMark status={task.status} size={12} />} label={task.title} indent={Math.min(4, depth + 1) as 0 | 1 | 2 | 3 | 4} />
                  ))}
                {open && own.length > SHOWN && <PanelNote role="none">{own.length - SHOWN} more on the board</PanelNote>}
              </>
            );
          }}
        />
        {projects.length === 0 && <PanelNote>No projects yet.</PanelNote>}
        <PanelRow icon={FolderCog} to={soon("work", "projects")} active={route.page === "projects"} label={writes ? "Manage projects" : "All projects"} />
      </PanelSection>
    </>
  );
}

function TeamPanel({ route }: { route: Route }): ReactNode {
  const { state, ui } = useApp();
  const waiting = state.tasks.filter((task) => task.status === "in_review" || task.status === "blocked");
  const working = state.tasks.filter((task) => isActive(task.run) && task.run?.status === "running");
  const writes = rightsOf(state.workspace?.role).write;
  const online = state.machines.filter((one) => one.online).length;
  const agentsHere = route.page === "" || (route.page === "agents" && route.id === null);
  return (
    <>
      {waiting.length > 0 && (
        <PanelSection title="Needs attention">
          {waiting.map((task) => (
            <PanelRow key={task.id} icon={AlertCircle} to={href.task(task.id)} label={task.title} />
          ))}
        </PanelSection>
      )}
      {working.length > 0 && (
        <PanelSection title="Working now">
          {working.map((task) => (
            <PanelRow key={task.id} to={href.task(task.id)} slim face={<AgentAvatar agent={state.agents.find((one) => one.id === task.run?.agentId)} size={16} />} label={task.title} />
          ))}
        </PanelSection>
      )}
      <PanelSection title="Agents" to={href.page("team", "agents")} active={agentsHere} action={writes && <IconButton icon={Plus} label="New agent" onClick={ui.newAgent} />}>
        {state.agents.filter((one) => one.archived !== true).map((agent) => (
          <PanelRow
            key={agent.id}
            to={writes ? href.agent(agent.id) : href.section("team")}
            active={route.page === "agents" && route.id === agent.id}
            slim face={<AgentAvatar agent={agent} size={16} dim={!agent.online} />}
            note={agent.online ? undefined : "offline"}
            label={agent.name}
          />
        ))}
        {state.agents.length === 0 && <PanelNote>No agents yet.</PanelNote>}
      </PanelSection>
      {writes && (
        <PanelSection title="Squads" to={href.page("team", "squads")} active={route.page === "squads" && route.id === null} action={<IconButton icon={Plus} label="New squad" onClick={newSquad} />}>
          {state.squads.map((squad) => (
            <PanelRow key={squad.id} to={href.squad(squad.id)} active={route.page === "squads" && route.id === squad.id} slim face={<SquadMark size={16} />} label={squad.name} />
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
