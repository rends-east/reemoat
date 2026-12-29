import { HeadState, HeadTabs, HeadTitle, SidePane, Stack, Text } from "@reemoat/ui";
import { MoreHorizontal, PanelRight, SquarePen } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { keysFree, currentLayers, useDismissible } from "../../ui/overlay";
import { Button, IconButton } from "../../ui/bits";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import type { MenuItem } from "../../ui/kit/menuModel";
import { useApp } from "../context";
import { useMedia, usePhone, useStored } from "../hooks";
import { PageBody } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { matches } from "../shortcuts";
import { closed } from "../ties";
import type { Project } from "../types";
import { keepTab, tabHref, type ProjectTab } from "./lastTab";
import { setArchived, useProjectMenu } from "./menu";
import { ProjectIcon } from "./ProjectIcon";
import { ProjectProps } from "./ProjectProps";
import { ProcessPaneContext, type ProcessPaneControl } from "../processes/pane";
import { ProcessPane, type LeaveGuard } from "../processes/ProcessPane";
import { useChooses, useProjectProcess } from "../processes/ProjectProcess";
import { projectCan } from "./words";

const list = (): void => go(href.page("work", "projects"));

/** The one head of a project over its three tabs, and its properties beside or over what the tab draws. */
export function ProjectFrame({ project, tab, tools, children }: { project: Project; tab: ProjectTab; /** The tab's own buttons, first at the right. */ tools?: ReactNode; children: ReactNode }): ReactNode {
  const { store, state, ui } = useApp();
  const wide = useMedia("(min-width: 1024px)");
  const phone = usePhone();
  // On Tasks the board wants the room, so the properties there are shut until asked for, and remembered apart.
  const [hidden, setHidden] = useStored("reemoat.team.propsHidden", "0");
  const [onBoard, setOnBoard] = useStored("reemoat.team.boardProps", "0");
  const [drawer, setDrawer] = useState(false);
  // The process's steps stand in the properties' place; `step` is one of them opened.
  const [pane, setPane] = useState<{ project: string; step: string | null } | null>(null);
  const leave: LeaveGuard = useRef(null);
  const shown = pane !== null && pane.project === project.id ? pane : null;
  const process = useProjectProcess(project);
  const chooses = useChooses(project);
  const [menu, setMenu] = useState(false);
  const more = useRef<HTMLButtonElement | null>(null);
  const actions = useProjectMenu("page", list);
  const role = state.workspace?.role ?? "guest";
  const writes = rightsOf(role).write;
  const can = projectCan(role, state.me?.id ?? "", project);
  const docked = wide && (shown !== null || (tab === "tasks" ? onBoard === "1" : hidden !== "1"));
  const unlessKept = (then: () => void): void => {
    if (leave.current?.(then) !== true) then();
  };
  const shut = (): void =>
    unlessKept(() => {
      setPane(null);
      setDrawer(false);
    });
  const toggle = (): void => {
    if (!wide) {
      if (drawer || shown !== null) shut();
      else setDrawer(true);
      return;
    }
    unlessKept(() => {
      setPane(null);
      if (tab === "tasks") setOnBoard(docked ? "0" : "1");
      else setHidden(docked ? "1" : "0");
    });
  };
  const control: ProcessPaneControl = {
    open: (step) => unlessKept(() => setPane({ project: project.id, step })),
    may: chooses || process?.may.change === true,
  };
  useEffect(() => keepTab(tab), [tab]);
  useDismissible("menu", shut, !wide && (drawer || shown !== null));
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (matches("properties", event) && keysFree(currentLayers())) {
        event.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const open = state.tasks.filter((task) => task.projectId === project.id && !closed(task)).length;
  const tabs = (
    <HeadTabs
      label={`${project.name}, sections`}
      items={[{ value: "overview", label: "Overview" }, { value: "tasks", label: "Tasks", count: open }, { value: "activity", label: "Activity" }]}
      value={tab}
      onChange={(next: ProjectTab) => go(tabHref(project.id, next))}
      under={!wide}
    />
  );
  // A phone's head has no room for a fourth button beside the name, so its properties are the menu's first row.
  const items = (): MenuItem[] => [...(phone ? [{ kind: "act" as const, label: "Properties", icon: PanelRight, onPick: toggle }] : []), ...actions.items(project)];

  return (
    <ProcessPaneContext.Provider value={control}>
      <PageHeader plain={!wide} title={<HeadTitle mark={<ProjectIcon project={project} />} name={project.name} locked={project.access === "private"} {...(wide && { tabs })} />}>
        {tools}
        {writes && !project.archived && <IconButton icon={SquarePen} label="New task" size={phone ? "bar" : "nav"} onClick={() => ui.newTask({ projectId: project.id })} />}
        <IconButton ref={more} icon={MoreHorizontal} label="Project actions" size={phone ? "bar" : "nav"} expanded={menu} haspopup="menu" onClick={() => setMenu(!menu)} />
        {!phone && <IconButton icon={PanelRight} label="Properties" size="nav" active={docked || drawer || shown !== null} onClick={toggle} />}
      </PageHeader>
      {!wide && tabs}
      {menu && <ActionMenu anchor={more} label="Project actions" items={items()} onClose={() => setMenu(false)} />}
      {actions.dialogs}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {project.archived && <HeadState {...(can.edit && { act: <Button size="sm" onClick={() => void setArchived({ store }, project, false)}>Restore</Button> })}>Archived</HeadState>}
          {children}
        </div>
        <SidePane label="Properties" docked={docked} over={!wide && (drawer || shown !== null)} onClose={shut}>
          {shown === null ? (
            <ProjectProps project={project} />
          ) : (
            <ProcessPane key={project.id} project={project} at={shown.step} onAt={(step) => setPane({ project: project.id, step })} onBack={() => setPane(null)} guard={leave} />
          )}
        </SidePane>
      </div>
    </ProcessPaneContext.Provider>
  );
}

export function ProjectGone(): ReactNode {
  return (
    <>
      <PageHeader title="Project" />
      <PageBody>
        <Stack gap="s" align="start">
          <div role="status">
            <Text tone="muted" as="p">This project is not here. It was deleted, or it is not shared with you.</Text>
          </div>
          <Button size="sm" onClick={list}>All projects</Button>
        </Stack>
      </PageBody>
    </>
  );
}
