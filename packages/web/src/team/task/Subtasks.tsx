import { useOrderedProjects } from "../projects/FolderTree";
import { TwinNotice } from "../board/TwinNotice";
import { today as todayIn } from "../prefs";
import type { Twin } from "../texts";
import { Bell, MoreHorizontal, Plus } from "lucide-react";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { AddLine, Button, Grow, IconButton, Inline, Input, LineCaption, Lines, NobodyMark, ProgressRing, QuietMark, QuietPick, Stack, SubtaskLine, Text } from "@reemoat/ui";
import { FIELD, Icon } from "../../ui/bits";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { WorkingMark } from "../../ui/Mark";
import { toast } from "../../ui/Toast";
import { assigneeItems, assigneeOf, personName, SquadMark, useAssign } from "../board/Assign";
import { menuClick, menuLists, menuMarks } from "../board/TaskMenu";
import { useApp } from "../context";
import { DeleteTask, mayDeleteTask } from "../DeleteTask";
import { AgentAvatar, copy, Modal, PersonAvatar, PRIORITY_NAME, PriorityMark, StatusMark, taskKey, useStatusItems } from "../parts";
import { useAllowed } from "../processes/hooks";
import { href, shareable } from "../route";
import { closed, dayWords, overdue, stages } from "../ties";
import { isActive, type Task } from "../types";
import { useChildDone } from "../automation/ChildDone";
import { childWake } from "./model";
import { taskItems } from "./taskMenu";

type Where = { anchor: RefObject<Element | null> } | { at: { x: number; y: number } };

/** One subtask: its status and face are picked where they stand. */
function Row({ task, writes, onMenu }: { task: Task; writes: boolean; onMenu: (where: Where) => void }): ReactNode {
  const { ui, state } = useApp();
  const assign = useAssign();
  const statusItems = useStatusItems(useAllowed(task.projectId), task.projectId);
  const dots = useRef<HTMLSpanElement | null>(null);
  const agent = state.agents.find((one) => one.id === task.agentId);
  const squad = state.squads.find((one) => one.id === task.squadId);
  const person = personName(state.members, task.personId);
  const face = squad !== undefined ? <SquadMark /> : person !== null ? <PersonAvatar name={person} size={20} /> : agent !== undefined ? <AgentAvatar agent={agent} size={20} /> : null;
  const who = squad?.name ?? person ?? agent?.name ?? "Unassigned";
  return (
    <SubtaskLine
      href={href.task(task.id)}
      meta={taskKey(task)}
      title={task.title}
      muted={closed(task)}
      status={
        writes ? (
          <QuietPick label={`Status of ${taskKey(task)}`} look="mark" value={task.status as string} items={statusItems} onChange={(status) => ui.change(task, { status })} trigger={<StatusMark status={task.status} />} />
        ) : (
          <StatusMark status={task.status} />
        )
      }
      {...(task.priority !== "none" && { priority: <span title={`${PRIORITY_NAME[task.priority]} priority`}><PriorityMark priority={task.priority} /></span> })}
      {...(task.dueOn !== null && { due: dayWords(task.dueOn), late: overdue(task, Date.now()) })}
      {...(task.children.total > 0 && { count: `${task.children.closed}/${task.children.total}` })}
      {...(isActive(task.run) && { run: <span title={task.run?.status === "running" ? "Working" : "Queued"}><WorkingMark still={task.run?.status !== "running"} /></span> })}
      face={
        writes ? (
          <QuietPick label={`Assignee of ${taskKey(task)}`} title={who} look="mark" align="right" search value={assigneeOf(task)} items={assigneeItems(state.agents, state.members, true, true, state.squads)} onChange={(value) => assign(task, value)} trigger={face ?? <NobodyMark />} />
        ) : (
          face
        )
      }
      more={
        <span ref={dots} className="flex">
          <IconButton icon={MoreHorizontal} label={`More for ${taskKey(task)}`} haspopup="menu" onClick={() => onMenu({ anchor: dots })} />
        </span>
      }
      onContextMenu={(event) => menuClick(event, (at) => onMenu({ at }))}
    />
  );
}

/** The new title of a subtask, against the revision it was opened at. */
function Rename({ task, onClose }: { task: Task; onClose: () => void }): ReactNode {
  const { store } = useApp();
  const [title, setTitle] = useState(task.title);
  const [theirs, setTheirs] = useState<string | null>(null);
  const base = useRef(task.textRevision);
  const save = async (): Promise<void> => {
    const next = title.trim();
    if (next === "") return;
    if (next === task.title) return onClose();
    const saved = await store.saveText(task.id, { title: next }, base.current);
    if (saved === null) return;
    if ("revision" in saved) return onClose();
    base.current = saved.conflict.textRevision;
    setTheirs(saved.conflict.title);
  };
  return (
    <Modal
      title={`Rename ${taskKey(task)}`}
      onClose={onClose}
      onSubmit={() => void save()}
      footer={
        <>
          <Button kind="quiet" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" kind="finish" type="submit" disabled={title.trim() === ""}>Save</Button>
        </>
      }
    >
      <Stack gap="2xs">
        <Input autoFocus label="Title" value={title} maxLength={500} onChange={setTitle} />
        {theirs !== null && <Text role="small" tone="danger">{`Somebody renamed it to “${theirs}” meanwhile. Save again to keep yours.`}</Text>}
      </Stack>
    </Modal>
  );
}

export function Subtasks({ task, writes }: { task: Task; writes: boolean }): ReactNode {
  const { store, ui, state } = useApp();
  const ordered = useOrderedProjects();
  const assign = useAssign();
  const [title, setTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const [twin, setTwin] = useState<(Twin & { wanted: string }) | null>(null);
  const [menu, setMenu] = useState<{ id: string; where: Where } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const children = state.tasks.filter((one) => one.parentId === task.id);
  const rule = useChildDone(task.id, children.length > 0 && state.workspace?.childDone !== undefined);
  if (children.length === 0 && !writes) return null;

  const add = async (wanted = title.trim(), allowDuplicate = false): Promise<void> => {
    if (wanted === "") return;
    setTitle("");
    setTwin(null);
    const made = await store.createOrTwin({ title: wanted, parentId: task.id, ...(allowDuplicate && { allowDuplicate }) });
    if (made !== null && !("twin" in made)) return;
    setTitle(wanted);
    if (made !== null) setTwin({ ...made, wanted });
  };
  const staged = children.some((one) => one.stage !== null);
  const top = Math.max(0, ...children.map((one) => one.stage ?? 0));
  const choices = [null, ...Array.from({ length: Math.min(top + 1, 1000) }, (_, at) => at + 1)];
  const waker = childWake(rule?.on ?? state.workspace?.childDone, task, children);
  const wakes = waker === null ? null : (state.agents.find((one) => one.id === waker)?.name ?? "The agent");

  const unparent = (one: Task): void => {
    const stage = one.stage;
    void store.patchTask(one.id, { parentId: null, stage: null }).then(() => {
      if (store.get().tasks.find((held) => held.id === one.id)?.parentId !== null) return;
      toast("ok", `${taskKey(one)} removed from this task`, { label: "Undo", onPress: () => void store.patchTask(one.id, { parentId: task.id, stage }) });
    });
  };
  const chosen = children.find((one) => one.id === menu?.id);
  const today = todayIn();
  const items =
    chosen === undefined
      ? []
      : taskItems({
          where: "row",
          task: chosen,
          write: writes,
          remove: mayDeleteTask(chosen, state.workspace?.role, state.me?.id),
          today,
          lists: menuLists(state, [chosen], ordered),
          marks: menuMarks(today),
          stages: choices,
          acts: {
            status: (status) => status !== chosen.status && ui.change(chosen, { status }),
            priority: (priority) => void store.patchTask(chosen.id, { priority }),
            assign: (value) => assign(chosen, value),
            due: (dueOn) => void store.patchTask(chosen.id, { dueOn }),
            stage: (stage) => void store.patchTask(chosen.id, { stage }),
            rename: () => setRenaming(chosen.id),
            copyLink: () => copy(shareable(href.task(chosen.id)), "Link"),
            unparent: () => unparent(chosen),
            remove: () => setRemoving(chosen.id),
          },
        });
  const renamed = children.find((one) => one.id === renaming);
  const removed = state.tasks.find((one) => one.id === removing);

  return (
    <section aria-label="Subtasks" className="mt-6">
      <Stack gap="xs">
        {(children.length > 0 || adding) && (
          <Inline gap="xs" controls="sm">
            <Text role="heading" as="h2">Subtasks</Text>
            {task.children.total > 0 && (
              <>
                <span title={`${task.children.closed} of ${task.children.total} closed`} className="flex">
                  <ProgressRing label={`${task.children.closed} of ${task.children.total} closed`} value={task.children.closed / task.children.total} />
                </span>
                <Text role="small" tone="muted">{`${task.children.closed}/${task.children.total}`}</Text>
              </>
            )}
            <Grow />
            {wakes !== null && (
              <QuietMark label={`${wakes} starts when all subtasks are closed`}>
                <Icon as={Bell} size={14} />
              </QuietMark>
            )}
            {writes && <IconButton icon={Plus} label="Add a subtask" onClick={() => setAdding(true)} />}
          </Inline>
        )}
        {children.length > 0 && (
          <Lines label="Subtasks">
            {stages(children).flatMap(({ stage, tasks }) => [
              ...(staged ? [<LineCaption key={`stage:${stage ?? "none"}`}>{stage === null ? "No stage" : `Stage ${stage}`}</LineCaption>] : []),
              ...tasks.map((one) => <Row key={one.id} task={one} writes={writes} onMenu={(where) => setMenu({ id: one.id, where })} />),
            ])}
          </Lines>
        )}
        {writes && !adding && children.length === 0 && <AddLine label="Add subtasks" onPress={() => setAdding(true)} />}
        {writes && adding && (
          <input
            autoFocus
            value={title}
            maxLength={500}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => title.trim() === "" && setAdding(false)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void add();
              if (event.key === "Escape") {
                event.stopPropagation();
                setAdding(false);
              }
            }}
            aria-label="New subtask"
            placeholder="Add a subtask, then Enter"
            className={`${FIELD} w-full`}
          />
        )}
        {twin !== null && <TwinNotice twin={twin.twin} onAnyway={() => void add(twin.wanted, true)} />}
      </Stack>
      {menu !== null && chosen !== undefined && <ActionMenu {...("anchor" in menu.where ? { anchor: menu.where.anchor } : { at: menu.where.at })} label={taskKey(chosen)} items={items} onClose={() => setMenu(null)} />}
      {renamed !== undefined && <Rename task={renamed} onClose={() => setRenaming(null)} />}
      {removed !== undefined && <DeleteTask task={removed} onClose={() => setRemoving(null)} />}
    </section>
  );
}
