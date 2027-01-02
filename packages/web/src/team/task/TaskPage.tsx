import { useOrderedProjects } from "../projects/FolderTree";
import { Empty, AboveTitle, Button, Float, Inline, JumpButton, PillLine, SeekPill, useWindow, Within } from "@reemoat/ui";
import { openQuestion } from "../questions/asking";
import { useSeek } from "../questions/seek";
import { ChevronLeft, Maximize2, MoreHorizontal, PanelRight, X, ArrowLeft } from "lucide-react";
import { Suspense, lazy, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { IconButton, Skeleton } from "../../ui/bits";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { currentLayers, keysFree, LAYER, useDismissible } from "../../ui/overlay";
import { useAssign } from "../board/Assign";
import { menuLists, menuMarks } from "../board/TaskMenu";
import { useCollapsed } from "../comments/collapsed";
import { useAllowed } from "../processes/hooks";
import { useApp } from "../context";
import { datePatch } from "./dates";
import { useMedia, useStored } from "../hooks";
import { usePrefs, today as todayIn } from "../prefs";
import { copy, StatusMark, taskKey } from "../parts";
import { rightsOf } from "../roles";
import { go, href, shareable } from "../route";
import { PageHeader, useShell } from "../shell/PageHeader";
import { backWords, came, wayBack } from "../shell/back";
import { useViews } from "../views/box";
import { BUILTIN_NAME, isBuiltin } from "../views/places";
import { DeleteTask, mayDeleteTask } from "../DeleteTask";
import { closed, hiddenWords } from "../ties";
import { type Task, type TeamFile } from "../types";
import { pastedName } from "../../attach";
import { Composer } from "../comments/Composer";
import { Reactions } from "../reactions/Reactions";
import { AttachButton, FileList, UploadChips, useFileTarget, useUploads } from "../fileUi";
import { QuickMenu } from "../chat/QuickMenu";
import { Activity } from "./Activity";
import { Editable } from "./Editable";
import { TaskStep, useStep } from "../processes/TaskStep";
import { TaskPanel } from "./Panel";
import { LiveCard } from "./LiveCard";
import { AssigneeQuiet, StatusField } from "./Props";
import { LinkPopover } from "./Relations";
import { taskItems, type Link } from "./taskMenu";
import { Subtasks } from "./Subtasks";
import { FindDialog } from "./FindDialog";
import { taskKeyPressed } from "./keys";
import { isTypingInto } from "../../keys";
import { chorded, matches } from "../shortcuts";
import { useTaskInbox } from "../inbox/TaskInboxKeys";
import { feedItems, linkTasks, shownText } from "../talk";

const TaskAppRequests = lazy(() => import("../apps/TaskAppRequests").then((module) => ({ default: module.TaskAppRequests })));
export function TaskPage({ id, preview }: { id: string; preview?: { onClose: () => void; onFull: () => void; steps?: ReactNode } }): ReactNode {
  const { store, state } = useApp();
  const phone = useShell().phone;
  const prefs = usePrefs();
  const wide = useMedia("(min-width: 1024px)") && preview === undefined;
  const [hidden, setHidden] = useStored("reemoat.team.propsHidden", "0");
  const [drawer, setDrawer] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [menu, setMenu] = useState(false);
  const [linking, setLinking] = useState<Exclude<Link, "subtask"> | null>(null);
  const collapsed = useCollapsed(id);
  const seen = useMemo(() => new Set<string>(), [id]);
  const [far, setFar] = useState(false);
  const more = useRef<HTMLButtonElement | null>(null);
  const inbox = useTaskInbox(id, more, preview !== undefined, (until) => void store.box.putOff(id, until));
  const assign = useAssign();
  const task = state.tasks.find((one) => one.id === id);
  const runs = state.runs.get(id);
  const writes = rightsOf(state.workspace?.role).write;
  const project = state.projects.find((one) => one.id === task?.projectId);
  const allowed = useAllowed(task?.projectId);
  const { ui } = useApp();
  const ordered = useOrderedProjects();
  const step = useStep(task, runs ?? []);
  const views = useViews(store.views);
  const docked = wide && hidden !== "1";
  const togglePanel = (): void => {
    if (wide) setHidden(hidden === "1" ? "0" : "1");
    else setDrawer(!drawer);
  };

  useEffect(() => {
    void store.loadTask(id);
    void store.loadFiles(id);
  }, [store, id]);
  const marked = state.marks.has(id);
  useEffect(() => {
    void store.box.readTask(id);
  }, [store, id]);
  useEffect(() => {
    if (marked) void store.box.readTask(id);
  }, [store, id, marked]);
  useDismissible("menu", () => setDrawer(false), drawer);
  const chain = useWindow(!wide && drawer);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (matches("properties", event) && keysFree(currentLayers())) {
        event.preventDefault();
        togglePanel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const [finding, setFinding] = useState(false);
  const top = useRef<HTMLDivElement | null>(null);
  const body = useRef<HTMLDivElement | null>(null);
  const measure = (): void => {
    const box = top.current;
    if (box === null) return;
    setScrolled(box.scrollTop > 56);
    setFar(box.scrollHeight - box.scrollTop - box.clientHeight > box.clientHeight);
  };
  useEffect(() => {
    if (body.current === null) return;
    const watch = new ResizeObserver(measure);
    watch.observe(body.current);
    return () => watch.disconnect();
  }, [id, task === undefined]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (matches("find", event) && (chorded("find") || !isTypingInto(event.target)) && keysFree(currentLayers())) {
        event.preventDefault();
        setFinding(true);
      } else if (task !== undefined && keysFree(currentLayers())) taskKeyPressed(event, task, writes, () => (wide ? setHidden("0") : setDrawer(true)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const sought = useSeek(top, openQuestion(state, state.talk.get(id)));
  const pill = sought === null ? undefined : <SeekPill label="Question" up={sought.up} onPress={() => store.box.point(id, { commentId: sought.id })} />;
  const over = task?.parentId ?? null;
  const leave = preview?.onClose ?? ((): void => wayBack(over === null ? href.board : href.task(over)));
  const named = {
    task: (one: string): string | undefined => state.tasks.find((held) => held.id === one)?.key,
    project: (one: string): string | undefined => state.projects.find((held) => held.id === one)?.name,
    view: (one: string): string | undefined => (isBuiltin(one) ? BUILTIN_NAME[one] : views.views?.find((held) => held.id === one)?.name),
  };
  const whither = backWords(came() ?? (over === null ? href.board : href.task(over)), named);
  const back =
    preview === undefined ? (
      <IconButton icon={ChevronLeft} label={whither} size={phone ? "bar" : "nav"} onClick={leave} />
    ) : (
      <>
        <IconButton icon={X} label="Close the preview" size={phone ? "bar" : "nav"} onClick={leave} />
        <IconButton icon={Maximize2} label="Open in full" size={phone ? "bar" : "nav"} onClick={preview.onFull} />
        {preview.steps}
      </>
    );

  if (task === undefined) {
    return (
      <>
        <PageHeader title="Task" back={back} />
        {state.deleted.has(id) ? <Empty page inset act={{ icon: ArrowLeft, label: "Go to the board", onPress: () => go(href.board), fill: true }}>This task was deleted</Empty> : runs === undefined && state.phase === "loading" ? <Skeleton rows={4} /> : <Empty page inset act={{ icon: ArrowLeft, label: "Go to the board", onPress: () => go(href.board), fill: true }}>Task not found</Empty>}
      </>
    );
  }

  const own = runs ?? (task.run === null ? [] : [task.run]);
  const waits = task.blockedBy.flatMap((one) => state.tasks.find((other) => other.id === one) ?? []).filter((one) => !closed(one));
  const agentName = state.agents.find((one) => one.id === task.agentId)?.name;
  const parent = state.tasks.find((one) => one.id === task.parentId);
  const original = state.tasks.find((one) => one.id === task.duplicateOf);
  const reopened = (allowed.find((one) => one.key === "todo") ?? allowed.find((one) => one.category === "unstarted"))?.key ?? "todo";
  const entries = state.talk.get(task.id);
  const threads = entries === undefined ? [] : feedItems(entries, own).flatMap((item) => (item.kind === "thread" ? [item.thread.root.id] : []));
  const shut = threads.length > 0 && threads.every((one) => collapsed.has(one));
  const pinned = store.views.isPinned({ type: "task", id: task.id });
  const today = todayIn();
  const items = !menu
    ? []
    : taskItems({
        where: "page",
        task,
        write: writes,
        remove: mayDeleteTask(task, state.workspace?.role, state.me?.id),
        today,
        lists: menuLists(state, [task], ordered),
        marks: menuMarks(today),
        parentKey: parent === undefined ? null : taskKey(parent),
        pinned,
        threads: threads.length === 0 ? null : shut ? "expand" : "collapse",
        again: step?.again ?? null,
        acts: {
          status: (status) => status !== task.status && ui.change(task, { status }),
          priority: (priority) => void store.patchTask(task.id, { priority }),
          assign: (value) => assign(task, value),
          date: (side, day) => void store.patchTask(task.id, datePatch(task, side, day)),
          copyLink: () => copy(shareable(href.task(task.id)), "Link"),
          unparent: () => void store.patchTask(task.id, { parentId: null, stage: null }),
          remove: () => setRemoving(true),
          link: (kind) => (kind === "subtask" ? ui.newTask({ parentId: task.id, ...(task.projectId !== null && { projectId: task.projectId }) }) : setLinking(kind)),
          find: () => setFinding(true),
          pin: () => void store.views.togglePin({ type: "task", id: task.id }),
          snooze: () => inbox.snooze(),
          collapse: () => collapsed.all(threads, !shut),
        },
      });

  const jump = (): void => top.current?.scrollTo({ top: top.current.scrollHeight, behavior: "smooth" });
  const comment = (
    <div data-foot="" className="mx-auto w-full max-w-3xl px-bar-4 sm:px-bar-8">
      <Composer key={task.id} task={task} lead={writes ? <QuickMenu onRun={(action) => void store.act((w) => store.client.chat.quickOnTask(w, task.id, action.id))} /> : undefined} />
    </div>
  );

  return (
    <>
      {inbox.layer}
      <PageHeader
        back={back}
        title={
          <>
            {!phone && project !== undefined && (
              <a href={href.project(project.id)} className="shrink-0 font-normal text-muted hover:underline">
                {project.name} /
              </a>
            )}
            <span className="shrink-0 font-normal text-muted tabular-nums">{taskKey(task)}</span>
            {scrolled && <span className="truncate">{task.title}</span>}
          </>
        }
      >
        <LiveCard key={task.id} taskId={task.id} runs={own} compact={phone} />
        {!phone && inbox.icons}
        <IconButton ref={more} icon={MoreHorizontal} label="Task actions" size="nav" expanded={menu} haspopup="menu" onClick={() => setMenu(!menu)} />
        <IconButton icon={PanelRight} label="Properties" shortcut="properties" size="nav" active={docked || drawer} onClick={togglePanel} />
      </PageHeader>
      {menu && <ActionMenu anchor={more} label="Task actions" items={phone ? [...inbox.items, ...items] : items} onClose={() => setMenu(false)} />}
      {linking !== null && <LinkPopover task={task} kind={linking} anchor={more} onClose={() => setLinking(null)} />}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div ref={top} onScroll={measure} data-pulls="" className="relative min-h-0 flex-1 overflow-y-auto">
            <div ref={body} className="mx-auto w-full max-w-3xl px-bar-4 py-5 sm:px-bar-8">
              {task.status === "blocked" && (
                <p role="status" className="mb-3 rounded-md px-3 py-2 bg-plate text-sm">This task is waiting: it is marked blocked.</p>
              )}
              {parent !== undefined && (
                <AboveTitle words="Subtask of" href={href.task(parent.id)} mark={<StatusMark status={parent.status} size={13} />} meta={taskKey(parent)} title={parent.title} {...(parent.children.total > 0 && { note: `${parent.children.closed}/${parent.children.total}` })} />
              )}
              {original !== undefined && (
                <AboveTitle
                  words="Duplicate of"
                  href={href.task(original.id)}
                  mark={<StatusMark status={original.status} size={13} />}
                  meta={taskKey(original)}
                  title={original.title}
                  {...(writes && { act: <Button kind="quiet" size="sm" onClick={() => ui.change(task, { status: reopened })}>Not a duplicate</Button> })}
                />
              )}
              <Editable key={`title:${task.id}`} title readOnly={!writes} value={task.title} label="Title" placeholder="Task title" revision={task.textRevision} onSave={(title, base) => store.saveText(task.id, { title }, base)} />
              {!docked && (
                <Inline gap="xs" wrap controls="sm">
                  <StatusField task={task} chip />
                  <AssigneeQuiet task={task} chip onPick={(value) => assign(task, value)} />
                </Inline>
              )}
              {task.waiting && !closed(task) && (
                <p role="status" className="mt-2 rounded-md px-3 py-2 bg-plate text-sm">
                  Waiting{waits.length > 0 ? ` for ${waits.map((one) => one.key).join(", ")}` : " for other tasks"}
                  {task.hiddenBlockers > 0 && `, ${hiddenWords(task.hiddenBlockers, waits.length)}`}.
                  {agentName !== undefined && ` ${agentName} starts when the task is free.`}
                </p>
              )}
              <Description key={task.id} task={task} writes={writes} />
              <Suspense fallback={null}>
                <TaskAppRequests key={`asks:${task.id}`} taskId={task.id} seen={own.map((run) => `${run.id}:${run.status}`).join()} />
              </Suspense>
              <TaskStep task={task} runs={own} />
              <Subtasks task={task} writes={writes} />
              <Activity task={task} runs={own} />
            </div>
            {prefs.pinComposer ? (
              <Float>
                {far ? <JumpButton lead={pill} label="Jump to latest" onPress={jump} /> : pill !== undefined && <PillLine>{pill}</PillLine>}
                {comment}
              </Float>
            ) : (
              <div className="pb-[max(1rem,env(safe-area-inset-bottom))]">{comment}</div>
            )}
          </div>
          {!prefs.pinComposer && (far || pill !== undefined) && (
            <div className="relative">
              {far ? <JumpButton over lead={pill} label="Jump to latest" onPress={jump} /> : <PillLine over>{pill}</PillLine>}
            </div>
          )}
        </div>
        {docked && (
          <aside aria-label="Properties" className="relative w-64 shrink-0 overflow-y-auto border-l border-edge p-bar-4">
            <TaskPanel task={task} runs={own} seen={seen} onAssign={(agentId) => assign(task, agentId)} onRun={() => setDrawer(false)} />
          </aside>
        )}
      </div>
      {finding && <FindDialog task={task} onClose={() => setFinding(false)} onTop={() => top.current?.scrollTo({ top: 0, behavior: "smooth" })} />}
      {removing && <DeleteTask task={task} onClose={() => setRemoving(false)} onDone={leave} />}
      {!wide && drawer && (
        <Within value={chain}>
        <div className={`fixed inset-0 ${LAYER.overlay} flex justify-end`}>
          <button type="button" aria-label="Close properties" onClick={() => setDrawer(false)} className="animate-scrim flex-1 bg-scrim" />
          <aside aria-label="Properties" className="animate-rise pt-safe w-[min(16rem,88vw)] overflow-y-auto border-l border-edge bg-page p-bar-4 shadow-2xl">
            <div className="mb-2 flex items-center">
              <p className="flex-1 text-sm text-muted tabular-nums">{taskKey(task)}</p>
              <IconButton icon={X} label="Close" size="nav" onClick={() => setDrawer(false)} />
            </div>
            <TaskPanel task={task} runs={own} seen={seen} onAssign={(agentId) => assign(task, agentId)} onRun={() => setDrawer(false)} />
          </aside>
        </div>
        </Within>
      )}
    </>
  );
}

function Description({ task, writes }: { task: Task; writes: boolean }): ReactNode {
  const { store, state } = useApp();
  const slot = `reemoat.team.task.${task.id}`;
  const uploads = useUploads(slot);
  const [placed, setPlaced] = useState<ReadonlySet<string>>(new Set());
  const own = (state.files.get(task.id) ?? []).filter((one) => one.commentId === null && !placed.has(one.id) && !task.description.includes(`attachment://${one.id}`));
  const keys = new Map(state.tasks.map((one) => [one.key, `mention://task/${one.id}`]));
  const attach = (chosen: File[]): void =>
    store.uploads.add(slot, state.workspace?.id ?? "", chosen, {
      place: async (w, file) => {
        await store.client.attachFiles(w, task.id, [file.id]);
        await store.loadFiles(task.id);
      },
    });
  const pictures = {
    keep: async (file: File): Promise<TeamFile> => {
      const w = state.workspace?.id ?? "";
      const kept = await store.client.uploadFile(w, file, pastedName(file.name, file.type, Date.now()), () => {}, new AbortController().signal);
      setPlaced((now) => new Set([...now, kept.id]));
      await store.client.attachFiles(w, task.id, [kept.id]);
      void store.loadFiles(task.id);
      return kept;
    },
    rest: attach,
  };
  const target = useFileTarget(writes ? attach : null);
  return (
    <div {...target.handlers} className={`mt-2 rounded-md ${target.over ? "bg-chosen" : ""}`}>
      <Editable key={`description:${task.id}`} draw={(text) => linkTasks(shownText(text), (key) => keys.get(key) ?? null)} readOnly={!writes} value={task.description} label="Description" placeholder="Add a description…" revision={task.textRevision} pictures={pictures} onSave={(description, base) => store.saveText(task.id, { description }, base)} />
      <FileList files={own} />
      <UploadChips slot={slot} items={uploads} />
      <div className="mt-1 flex flex-wrap items-center gap-1">
        {writes && <AttachButton onPick={attach} />}
        <Reactions reactions={task.reactions ?? []} onReact={(emoji, given) => void store.react(task.id, null, emoji, given)} />
      </div>
    </div>
  );
}
