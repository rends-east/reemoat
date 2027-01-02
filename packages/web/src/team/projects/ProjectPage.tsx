import { TasksPage } from "../views/TasksPage";
import { Blocks, FormGroup, FormRow, MarkButton, TitleMark } from "@reemoat/ui";
import { useRef, useState, type ReactNode } from "react";
import { Popover } from "../../ui/kit/Popover";
import { CheckinSection } from "../checkins/CheckinSection";
import { LeadButton } from "../chat/LeadButton";
import { useApp } from "../context";
import { EmojiPicker } from "../emoji/EmojiPicker";
import { ProjectRepos } from "../git/ProjectRepos";
import { projectRights, rightsOf } from "../roles";
import { useRoute } from "../route";
import { NO_FILES } from "../editor/noFiles";
import { Editable } from "../task/Editable";
import type { Project } from "../types";
import { AddTasks } from "./AddTasks";
import { ProjectActivity } from "./ProjectActivity";
import { ProjectFolders } from "./ProjectFolders";
import { ProjectFrame, ProjectGone } from "./ProjectFrame";
import { ProjectIcon } from "./ProjectIcon";
import { projectCan } from "./words";

export { ACCESS_NAME, accessItems } from "./words";

export function ProjectPage({ id }: { id: string }): ReactNode {
  const { state } = useApp();
  const route = useRoute();
  const tab = route.page === "of" ? "tasks" : route.sub === "activity" ? "activity" : "overview";
  const project = state.projects.find((one) => one.id === id);
  if (project === undefined) return <ProjectGone />;
  return (
    <ProjectFrame project={project} tab={tab}>
      {tab === "tasks" ? (
        <TasksPage place={{ kind: "project", id: project.id }} />
      ) : (
        <div data-room="" data-pulls="" className="relative min-h-0 min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-bar-4 py-5 sm:px-bar-8">
            {tab === "activity" ? <ProjectActivity key={project.id} projectId={project.id} /> : <Overview key={project.id} project={project} />}
          </div>
        </div>
      )}
    </ProjectFrame>
  );
}

function Overview({ project }: { project: Project }): ReactNode {
  const { store, state, ui } = useApp();
  const [adding, setAdding] = useState(false);
  const role = state.workspace?.role ?? "guest";
  const can = projectCan(role, state.me?.id ?? "", project);
  const writes = rightsOf(role).write;
  const makes = writes && !project.archived;
  const agentLead = project.leadType === "agent" && project.leadId !== null;
  const empty = !state.tasks.some((task) => task.projectId === project.id) && project.progress.total === 0;
  const save = async (patch: { name?: string; description?: string }): Promise<void> => void (await store.patchProject(project.id, patch));
  return (
    <>
      <div className="flex min-w-0 items-start gap-2">
        <TitleMark bordered={can.edit}>
          <Icon project={project} editable={can.edit && projectRights(role, state.me?.id ?? "", project).rename} />
        </TitleMark>
        <div className="min-w-0 flex-1">
          <Editable value={project.name} label="Project name" placeholder="Project name" title readOnly={!can.edit} onSave={(name) => save({ name })} />
        </div>
      </div>
      <div className="mt-1">
        <Editable value={project.description ?? ""} label="Description" placeholder={can.edit ? "Add a description…" : "No description"} readOnly={!can.edit} pictures={NO_FILES} onSave={(description) => save({ description })} />
      </div>
      {makes && agentLead && <LeadButton projectId={project.id} leadId={project.leadId!} />}
      <div className="mt-7">
        <Blocks>
          {makes && empty && (
            <FormGroup title="Tasks">
              <FormRow kind="act" label="New task" onPress={() => ui.newTask({ projectId: project.id })} />
              <FormRow kind="act" label="Add existing tasks…" onPress={() => setAdding(true)} />
            </FormGroup>
          )}
          {writes && <ProjectRepos projectId={project.id} />}
          {writes && <ProjectFolders project={project} />}
          {writes && agentLead && <CheckinSection project={project} />}
        </Blocks>
      </div>
      {adding && <AddTasks project={project} onClose={() => setAdding(false)} />}
    </>
  );
}

function Icon({ project, editable }: { project: Project; editable: boolean }): ReactNode {
  const { store } = useApp();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  if (!editable) return <ProjectIcon project={project} size={24} />;
  const set = (icon: string | null): void => {
    setOpen(false);
    void store.patchProject(project.id, { icon });
  };
  return (
    <>
      <MarkButton buttonRef={button} label={project.icon === null ? "Add an icon" : `Change the icon, ${project.icon}`} open={open} size={24} onClick={() => setOpen(!open)}>
        <ProjectIcon project={project} size={24} />
      </MarkButton>
      {open && (
        <Popover anchor={button} label="Icon" width="20rem" onClose={() => setOpen(false)} initialFocus={() => null}>
          <EmojiPicker onPick={set} {...(project.icon !== null && { onRemove: () => set(null) })} />
        </Popover>
      )}
    </>
  );
}
