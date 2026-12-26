import { ChevronLeft, Clock, GitPullRequest, Link2, Maximize2, MoreHorizontal, PanelRight, Search, Trash2, X, Pin, PinOff } from "lucide-react";
import { Suspense, lazy, type ReactNode, useEffect, useRef, useState } from "react";
import { Empty, Icon, IconButton, Menu, menuRow, MENU_HEADING, Skeleton } from "../../ui/bits";
import { copyText } from "../../ui/clipboard";
import { WorkingMark } from "../../ui/Mark";
import { currentLayers, LAYER, shortcutsEnabled, useDismissible } from "../../ui/overlay";
import { toast } from "../../ui/Toast";
import { useAssign, AssigneeField } from "../board/Assign";
import { LinkPull } from "../git/LinkPull";
import { PullsBlock } from "../git/PullsBlock";
import { useApp } from "../context";
import { useMedia, useStored } from "../hooks";
import { usePrefs } from "../prefs";
import { ProgressRing, StatusMark, taskKey } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader, useShell } from "../shell/PageHeader";
import { DeleteTask, mayDeleteTask } from "../DeleteTask";
import { closed, hiddenWords } from "../ties";
import { isActive, type Task } from "../types";
import { Composer } from "../comments/Composer";
import { Reactions } from "../reactions/Reactions";
import { AttachButton, FileList, UploadChips, useFileTarget, useUploads } from "../fileUi";
import { Wakeups } from "../automation/Wakeups";
import { QuickMenu } from "../chat/QuickMenu";
import { Activity } from "./Activity";
import { Editable } from "./Editable";
import { TaskStep } from "../processes/TaskStep";
import { LaunchesSection } from "../launches/LaunchesSection";
import { Props, StatusField } from "./Props";
import { Subtasks } from "./Subtasks";
import { TaskUsageBlock } from "../usage/TaskUsage";
import { SLEEP_NAME, sleepUntil, type Sleep } from "../inbox";
import { FindDialog } from "./FindDialog";
import { taskKeyPressed } from "./keys";

const TaskAppRequests = lazy(() => import("../apps/TaskAppRequests").then((module) => ({ default: module.TaskAppRequests })));
/** `preview` is given where the page stands in a panel over the board. */
export function TaskPage({ id, preview }: { id: string; preview?: { onClose: () => void; onFull: () => void } }): ReactNode {
  const { store, ui, state } = useApp();
  const phone = useShell().phone;
  const prefs = usePrefs();
  // A panel over the board has no room for the properties beside the task.
  const wide = useMedia("(min-width: 1024px)") && preview === undefined;
  const [hidden, setHidden] = useStored("reemoat.team.propsHidden", "0");
  const [drawer, setDrawer] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [linking, setLinking] = useState(false);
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
  // Read on arriving, and again if something new comes while the page is up.
  const marked = state.marks.has(id);
  useEffect(() => {
    void store.box.readTask(id);
  }, [store, id]);
  useEffect(() => {
    if (marked) void store.box.readTask(id);
  }, [store, id, marked]);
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

  const [finding, setFinding] = useState(false);
  const top = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key === "f" && shortcutsEnabled(currentLayers())) {
        event.preventDefault();
        setFinding(true);
      } else taskKeyPressed(event, writes, () => (wide ? setHidden("0") : setDrawer(true)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const leave = preview?.onClose ?? ((): void => go(href.board));
  const back =
    preview === undefined ? (
      <IconButton icon={ChevronLeft} label="Back to the board" size={phone ? "bar" : "nav"} onClick={leave} />
    ) : (
      <>
        <IconButton icon={X} label="Close the preview" size={phone ? "bar" : "nav"} onClick={leave} />
        <IconButton icon={Maximize2} label="Open in full" size={phone ? "bar" : "nav"} onClick={preview.onFull} />
      </>
    );

  if (task === undefined) {
    return (
      <>
        <PageHeader title="Task" back={back} />
        {state.deleted.has(id) ? <Empty>This task was deleted.</Empty> : runs === undefined && state.phase === "loading" ? <Skeleton rows={4} /> : <Empty>Task not found.</Empty>}
      </>
    );
  }

  const own = runs ?? (task.run === null ? [] : [task.run]);
  const parent = state.tasks.find((one) => one.id === task.parentId);
  const original = state.tasks.find((one) => one.id === task.duplicateOf);
  const waits = task.blockedBy.flatMap((one) => state.tasks.find((other) => other.id === one) ?? []).filter((one) => !closed(one));
  const agentName = state.agents.find((one) => one.id === task.agentId)?.name;

  const comment = (
    <div className="mx-auto w-full max-w-3xl px-4 pb-2 sm:px-8">
      <div className="flex items-end gap-1">
        {writes && <QuickMenu onRun={(action) => void store.act((w) => store.client.chat.quickOnTask(w, task.id, action.id))} />}
        <div className="min-w-0 flex-1">
          <Composer key={task.id} task={task} />
        </div>
      </div>
    </div>
  );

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
              <button
                type="button"
                className={`${menuRow("center")} hover:bg-raised`}
                onClick={() => {
                  close();
                  setFinding(true);
                }}
              >
                <Icon as={Search} size={14} />
                Find in this task
              </button>
              <button
                type="button"
                className={`${menuRow("center")} hover:bg-raised`}
                onClick={() => {
                  close();
                  void store.views.togglePin({ type: "task", id: task.id });
                }}
              >
                <Icon as={store.views.isPinned({ type: "task", id: task.id }) ? PinOff : Pin} size={14} />
                {store.views.isPinned({ type: "task", id: task.id }) ? "Unpin" : "Pin to the side panel"}
              </button>
              <p className={MENU_HEADING}>Snooze</p>
              {(Object.keys(SLEEP_NAME) as Sleep[]).map((one) => (
                <button
                  key={one}
                  type="button"
                  className={`${menuRow("center")} hover:bg-raised`}
                  onClick={() => {
                    close();
                    void store.box.putOff(task.id, sleepUntil(one, Date.now()));
                  }}
                >
                  <Icon as={Clock} size={14} />
                  {SLEEP_NAME[one]}
                </button>
              ))}
              {writes && (
                <button
                  type="button"
                  className={`${menuRow("center")} hover:bg-raised`}
                  onClick={() => {
                    close();
                    setLinking(true);
                  }}
                >
                  <Icon as={GitPullRequest} size={14} />
                  Link pull request…
                </button>
              )}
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
              {mayDeleteTask(task, state.workspace?.role, state.me?.id) && (
                <button
                  type="button"
                  className={`${menuRow("center")} text-danger hover:bg-raised`}
                  onClick={() => {
                    close();
                    setRemoving(true);
                  }}
                >
                  <Icon as={Trash2} size={14} />
                  Delete task…
                </button>
              )}
            </>
          )}
        </Menu>
        <IconButton icon={PanelRight} label="Properties" size="nav" active={docked || drawer} onClick={togglePanel} />
      </PageHeader>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div ref={top} onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 56)} className="relative min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-8">
              {task.status === "blocked" && (
                <p role="status" className="mb-3 rounded-md border border-edge-strong px-3 py-2 text-sm">This task is waiting: it is marked blocked.</p>
              )}
              <Editable key={`title:${task.id}`} title readOnly={!writes} value={task.title} label="Title" placeholder="Task title" revision={task.textRevision} onSave={(title, base) => store.saveText(task.id, { title }, base)} />
              {parent !== undefined && (
                <a href={href.task(parent.id)} className="mt-1 flex min-h-8 min-w-0 items-center gap-2 text-xs text-muted hover:text-fg">
                  <span className="shrink-0">Subtask of</span>
                  <StatusMark status={parent.status} size={13} />
                  <span className="truncate underline decoration-edge-strong underline-offset-2">{parent.title}</span>
                  {parent.children.total > 0 && <ProgressRing done={parent.children.closed} total={parent.children.total} />}
                </a>
              )}
              {original !== undefined && (
                <a href={href.task(original.id)} className="mt-1 flex min-h-8 min-w-0 items-center gap-2 text-xs text-muted hover:text-fg">
                  <span className="shrink-0">Duplicate of</span>
                  <StatusMark status={original.status} size={13} />
                  <span className="shrink-0">{taskKey(original)}</span>
                  <span className="truncate underline decoration-edge-strong underline-offset-2">{original.title}</span>
                </a>
              )}
              {task.waiting && !closed(task) && (
                <p role="status" className="mt-2 rounded-md border border-edge-strong px-3 py-2 text-sm">
                  Waiting{waits.length > 0 ? ` for ${waits.map((one) => one.key).join(", ")}` : " for other tasks"}
                  {task.hiddenBlockers > 0 && `, ${hiddenWords(task.hiddenBlockers, waits.length)}`}.
                  {agentName !== undefined && ` ${agentName} starts when the task is free.`}
                </p>
              )}
              {!docked && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <div data-key="status">
                    <StatusField task={task} />
                  </div>
                  {writes && (
                    <div data-key="assignee">
                      <AssigneeField task={task} onPick={(agentId) => assign(task, agentId)} />
                    </div>
                  )}
                </div>
              )}
              {task.fromCommentId != null && task.parentId !== null && (
                <a href={`${href.task(task.parentId)}/${task.fromCommentId}`} className="mt-1 flex min-h-8 items-center gap-1 text-xs text-muted underline decoration-edge-strong underline-offset-2 hover:text-fg">
                  Made from a comment{parent === undefined ? "" : ` on ${parent.key}`}
                </a>
              )}
              <Description key={task.id} task={task} writes={writes} />
              <div className="mt-2">
                <Reactions reactions={task.reactions ?? []} onReact={(emoji, given) => void store.react(task.id, null, emoji, given)} />
              </div>
              <TaskStep task={task} runs={own} />
              <Suspense fallback={null}>
                <TaskAppRequests key={`asks:${task.id}`} taskId={task.id} seen={own.map((run) => `${run.id}:${run.status}`).join()} />
              </Suspense>
              <Subtasks task={task} writes={writes} />
              <PullsBlock key={`pulls:${task.id}`} task={task} />
              {writes && <Wakeups task={task} />}
              <LaunchesSection key={`launches:${task.id}`} taskId={task.id} />
              <TaskUsageBlock key={`usage:${task.id}`} taskId={task.id} runs={own} />
              <Activity task={task} runs={own} />
            </div>
            {!prefs.pinComposer && <div className="pb-safe">{comment}</div>}
          </div>
          {prefs.pinComposer && <div className="pb-safe shrink-0 border-t border-edge bg-surface pt-2">{comment}</div>}
        </div>
        {docked && (
          <aside aria-label="Properties" className="relative w-72 shrink-0 overflow-y-auto border-l border-edge p-4">
            <Props task={task} runs={own} onAssign={(agentId) => assign(task, agentId)} />
          </aside>
        )}
      </div>
      {finding && <FindDialog task={task} onClose={() => setFinding(false)} onTop={() => top.current?.scrollTo({ top: 0, behavior: "smooth" })} />}
      {linking && <LinkPull taskId={task.id} onClose={() => setLinking(false)} />}
      {removing && <DeleteTask task={task} onClose={() => setRemoving(false)} onDone={leave} />}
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
      <Editable key={`description:${task.id}`} readOnly={!writes} value={task.description} label="Description" placeholder="Add a description…" revision={task.textRevision} onSave={(description, base) => store.saveText(task.id, { description }, base)} />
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
