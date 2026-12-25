import { ChevronLeft, Link2, MoreHorizontal, PanelRight, Plus, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Empty, Icon, IconButton, Menu, menuRow, Skeleton } from "../../ui/bits";
import { copyText } from "../../ui/clipboard";
import { WorkingMark } from "../../ui/Mark";
import { currentLayers, LAYER, shortcutsEnabled, useDismissible } from "../../ui/overlay";
import { toast } from "../../ui/Toast";
import { useAssign, AssigneeField } from "../board/Assign";
import { useApp } from "../context";
import { useMedia, useStored } from "../hooks";
import { ProgressRing, StatusMark, taskKey } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader, useShell } from "../shell/PageHeader";
import { isActive, type Task } from "../types";
import { Composer } from "../comments/Composer";
import { AttachButton, FileList, UploadChips, useFileTarget, useUploads } from "../fileUi";
import { Activity } from "./Activity";
import { Editable } from "./Editable";
import { Props, StatusField } from "./Props";

export function TaskPage({ id }: { id: string }): ReactNode {
  const { store, ui, state, extras } = useApp();
  const phone = useShell().phone;
  const wide = useMedia("(min-width: 1024px)");
  const [hidden, setHidden] = useStored("reemoat.team.propsHidden", "0");
  const [drawer, setDrawer] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const assign = useAssign();
  const task = state.tasks.find((one) => one.id === id);
  const runs = state.runs.get(id);
  const writes = rightsOf(state.workspace?.role).write;
  const project = state.projects.find((one) => one.id === task?.projectId);
  const docked = wide && hidden !== "1";
  const togglePanel = (): void => {
    if (wide) setHidden(hidden === "1" ? "0" : "1");
    else setDrawer(!drawer);
  };

  useEffect(() => {
    void store.loadTask(id);
    void store.loadFiles(id);
  }, [store, id]);
  useDismissible("menu", () => setDrawer(false), drawer);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key === "/" && shortcutsEnabled(currentLayers())) {
        event.preventDefault();
        togglePanel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const back = <IconButton icon={ChevronLeft} label="Back to the board" size={phone ? "bar" : "nav"} onClick={() => go(href.board)} />;

  if (task === undefined) {
    return (
      <>
        <PageHeader title="Task" back={back} />
        {runs === undefined && state.phase === "loading" ? <Skeleton rows={4} /> : <Empty>Task not found.</Empty>}
      </>
    );
  }

  const own = runs ?? (task.run === null ? [] : [task.run]);
  const parent = state.tasks.find((one) => one.id === task.parentId);
  const siblings = state.tasks.filter((one) => one.parentId === task.parentId && task.parentId !== undefined);
  const children = state.tasks.filter((one) => one.parentId === task.id);

  return (
    <>
      <PageHeader
        back={back}
        title={
          <>
            {!phone && project !== undefined && <span className="shrink-0 font-normal text-muted">{project.name} /</span>}
            <span className="shrink-0 font-normal text-muted tabular-nums">{taskKey(task)}</span>
            {scrolled && <span className="truncate">{task.title}</span>}
          </>
        }
      >
        {isActive(task.run) && (
          <button
            type="button"
            onClick={() => document.getElementById(task.run!.id)?.scrollIntoView({ behavior: "smooth", block: "center" })}
            className="tap inline-flex min-h-8 items-center gap-1.5 rounded-full border border-edge px-2.5 text-xs font-medium whitespace-nowrap text-brand"
          >
            <WorkingMark still={task.run?.status !== "running"} />
            {task.run?.status === "running" ? "Working" : task.run?.status === "waiting_folder" ? "Waiting for folder" : "Queued"}
          </button>
        )}
        <Menu align="right" panelClassName="w-52" trigger={(open, toggle) => <IconButton icon={MoreHorizontal} label="Task actions" size="nav" expanded={open} onClick={toggle} />}>
          {(close) => (
            <>
              <button
                type="button"
                className={`${menuRow("center")} hover:bg-raised`}
                onClick={() => {
                  close();
                  void copyText(window.location.href).then((done) => toast(done ? "ok" : "error", done ? "Link copied" : "Copying failed"));
                }}
              >
                <Icon as={Link2} size={14} />
                Copy link
              </button>
              {writes && (
                <button
                  type="button"
                  className={`${menuRow("center")} hover:bg-raised`}
                  onClick={() => {
                    close();
                    ui.change(task, { status: "cancelled" });
                  }}
                >
                  <Icon as={X} size={14} />
                  Cancel task
                </button>
              )}
            </>
          )}
        </Menu>
        <IconButton icon={PanelRight} label="Properties" size="nav" active={docked || drawer} onClick={togglePanel} />
      </PageHeader>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 56)} className="relative min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-8">
              {task.status === "blocked" && (
                <p role="status" className="mb-3 rounded-md border border-edge-strong px-3 py-2 text-sm">This task is waiting: it is marked blocked.</p>
              )}
              <Editable key={`title:${task.id}`} title readOnly={!writes} value={task.title} label="Title" placeholder="Task title" onSave={(title) => store.patchTask(task.id, { title })} />
              {parent !== undefined && (
                <a href={href.task(parent.id)} className="mt-1 flex min-h-8 min-w-0 items-center gap-2 text-xs text-muted hover:text-fg">
                  <span className="shrink-0">Subtask of</span>
                  <StatusMark status={parent.status} size={13} />
                  <span className="truncate underline decoration-edge-strong underline-offset-2">{parent.title}</span>
                  <ProgressRing done={siblings.filter((one) => one.status === "done").length} total={siblings.length} />
                </a>
              )}
              {!docked && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <StatusField task={task} />
                  {writes && <AssigneeField task={task} onPick={(agentId) => assign(task, agentId)} />}
                </div>
              )}
              <Description key={task.id} task={task} writes={writes} />
              {extras !== null && <Subtasks tasks={children} onAdd={() => ui.newTask({ parentId: task.id })} />}
              <Activity task={task} runs={own} />
            </div>
          </div>
          <div className="pb-safe shrink-0 border-t border-edge bg-surface pt-2">
            <div className="mx-auto w-full max-w-3xl px-4 pb-2 sm:px-8">
              <Composer key={task.id} task={task} />
            </div>
          </div>
        </div>
        {docked && (
          <aside aria-label="Properties" className="relative w-72 shrink-0 overflow-y-auto border-l border-edge p-4">
            <Props task={task} runs={own} onAssign={(agentId) => assign(task, agentId)} />
          </aside>
        )}
      </div>
      {!wide && drawer && (
        <div className={`fixed inset-0 ${LAYER.overlay} flex justify-end`}>
          <button type="button" aria-label="Close properties" onClick={() => setDrawer(false)} className="animate-scrim flex-1 bg-scrim" />
          <aside aria-label="Properties" className="animate-rise pt-safe w-[min(20rem,88vw)] overflow-y-auto border-l border-edge bg-surface p-4 shadow-2xl">
            <div className="mb-2 flex items-center">
              <h2 className="flex-1 text-base font-semibold">Properties</h2>
              <IconButton icon={X} label="Close" size="nav" onClick={() => setDrawer(false)} />
            </div>
            <Props task={task} runs={own} onAssign={(agentId) => assign(task, agentId)} />
          </aside>
        </div>
      )}
    </>
  );
}

function Description({ task, writes }: { task: Task; writes: boolean }): ReactNode {
  const { store, state } = useApp();
  const slot = `reemoat.team.task.${task.id}`;
  const uploads = useUploads(slot);
  const own = (state.files.get(task.id) ?? []).filter((one) => one.commentId === null);
  const attach = (chosen: File[]): void =>
    store.uploads.add(slot, state.workspace?.id ?? "", chosen, {
      place: async (w, file) => {
        await store.client.attachFiles(w, task.id, [file.id]);
        await store.loadFiles(task.id);
      },
    });
  const target = useFileTarget(writes ? attach : null);
  return (
    <div {...target.handlers} className={`mt-3 rounded-md ${target.over ? "bg-raised" : ""}`}>
      <Editable key={`description:${task.id}`} readOnly={!writes} value={task.description} label="Description" placeholder="Add a description…" onSave={(description) => store.patchTask(task.id, { description })} />
      <div className="mt-1 flex flex-col gap-1.5">
        <FileList files={own} />
        <UploadChips slot={slot} items={uploads} />
        {writes && (
          <div className="-ml-1.5">
            <AttachButton onPick={attach} />
          </div>
        )}
      </div>
    </div>
  );
}

function Subtasks({ tasks, onAdd }: { tasks: Task[]; onAdd: () => void }): ReactNode {
  const { state } = useApp();
  if (tasks.length === 0) {
    return (
      <button type="button" onClick={onAdd} className="tap mt-3 flex min-h-8 items-center gap-1.5 text-xs text-muted hover:text-fg">
        <Icon as={Plus} size={14} />
        Add subtasks
      </button>
    );
  }
  return (
    <section aria-label="Subtasks" className="mt-4">
      <div className="mb-1 flex items-center gap-2">
        <h2 className="text-base font-semibold">Subtasks</h2>
        <ProgressRing done={tasks.filter((one) => one.status === "done").length} total={tasks.length} />
        <span className="flex-1" />
        <IconButton icon={Plus} label="Add subtask" size="nav" onClick={onAdd} />
      </div>
      <ul className="divide-y divide-edge rounded-lg border border-edge">
        {tasks.map((task) => (
          <li key={task.id}>
            <a href={href.task(task.id)} className="tap flex min-h-10 items-center gap-2 px-3 hover:bg-raised">
              <StatusMark status={task.status} />
              <span className="shrink-0 text-2xs text-faint tabular-nums">{taskKey(task)}</span>
              <span className={`min-w-0 flex-1 truncate text-sm ${task.status === "done" ? "text-muted" : ""}`}>{task.title}</span>
              {isActive(task.run) && <WorkingMark still={task.run?.status !== "running"} />}
              <span className="shrink-0 text-2xs text-faint">{state.agents.find((one) => one.id === task.agentId)?.name}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
