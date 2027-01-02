import { peopleOf } from "@reemoat/protocol";
import { useOrderedProjects } from "../projects/FolderTree";
import { TwinNotice } from "../board/TwinNotice";
import { today as todayIn } from "../prefs";
import type { Twin } from "../texts";
import { Bell, Plus } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { AddLine, Button, CarriedLine, ChooseBox, FootOver, PressSign, Grip, Grow, IconButton, Inline, Input, LineCaption, Lines, NextLine, NobodyMark, ProgressRing, QuietMark, QuietPick, Stack, SubtaskLine, Text, useReorder, type Pressable } from "@reemoat/ui";
import { Icon } from "../../ui/bits";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { WorkingMark } from "../../ui/Mark";
import { toast } from "../../ui/Toast";
import { assigneeItems, assigneeOf, PeopleFaces, personName, SquadMark, useAssign } from "../board/Assign";
import { menuClick, menuLists, menuMarks, useTaskMenu, type Picked } from "../board/TaskMenu";
import { useChanges } from "../board/changes";
import { SelectBar } from "../board/SelectBar";
import { useSelection, type Selection } from "../views/selection";
import { keysOf, matches, pressOf } from "../shortcuts";
import { useApp } from "../context";
import { datePatch } from "./dates";
import { DeleteTask, mayDeleteTask } from "../DeleteTask";
import { AgentAvatar, copy, Modal, PRIORITY_NAME, PriorityMark, StatusMark, taskKey, useStatusItems } from "../parts";
import { useAllowed } from "../processes/hooks";
import { href, shareable } from "../route";
import { closed, dayWords, overdue, placedAt, stages, type SubPlace } from "../ties";
import { isActive, type Task } from "../types";
import { useChildDone } from "../automation/ChildDone";
import { childWake } from "./model";
import { taskItems } from "./taskMenu";

type Where = { anchor: RefObject<Element | null> } | { at: { x: number; y: number } };

interface Choosing {
  selection: Selection;
  pick: (task: Task, what: Picked, at: HTMLElement) => void;
  change: (task: Task, patch: { status: Task["status"] }) => void;
  assign: (task: Task, value: string) => void;
}

function Row({ task, writes, opened, onMenu, carry, choosing }: { task: Task; writes: boolean; opened: boolean; onMenu: (where: Where) => void; carry: Carry | null; choosing: Choosing }): ReactNode {
  const { state } = useApp();
  const { selection, assign } = choosing;
  const selected = selection.chosen?.has(task.id);
  const pressed = (what: Picked, words: string, sign: ReactNode): ReactNode =>
    !writes || selected !== undefined ? sign : <PressSign label={`${words} of ${taskKey(task)}`} onPress={(at) => choosing.pick(task, what, at)}>{sign}</PressSign>;
  const statusItems = useStatusItems(useAllowed(task.projectId), task.projectId);
  const agent = state.agents.find((one) => one.id === task.agentId);
  const squad = state.squads.find((one) => one.id === task.squadId);
  const people = peopleOf(task);
  const person = people.length === 0 ? null : (personName(state.members, people[0]!) ?? "Somebody");
  const face = squad !== undefined ? <SquadMark /> : people.length > 0 ? <PeopleFaces ids={people} size={20} /> : agent !== undefined ? <AgentAvatar agent={agent} size={20} /> : null;
  const who = squad?.name ?? person ?? agent?.name ?? "Unassigned";
  const held = carry?.press["data-dragging"];
  const line = (
    <SubtaskLine
      href={href.task(task.id)}
      meta={taskKey(task)}
      title={task.title}
      muted={closed(task)}
      status={
        writes ? (
          <QuietPick label={`Status of ${taskKey(task)}`} look="mark" value={task.status as string} items={statusItems} onChange={(status) => choosing.change(task, { status })} trigger={<StatusMark status={task.status} />} />
        ) : (
          <StatusMark status={task.status} />
        )
      }
      holds={writes && selected === undefined}
      chosen={selected === true}
      {...(task.priority !== "none" && { priority: pressed("priority", "Priority", <span title={`${PRIORITY_NAME[task.priority]} priority`}><PriorityMark priority={task.priority} /></span>) })}
      {...(task.dueOn !== null && { due: pressed("due", "Due date", dayWords(task.dueOn)), dueWords: dayWords(task.dueOn), late: overdue(task, Date.now()) })}
      {...(task.children.total > 0 && { count: `${task.children.closed}/${task.children.total}` })}
      {...(isActive(task.run) && { run: <span title={task.run?.status === "running" ? "Working" : "Queued"}><WorkingMark still={task.run?.status !== "running"} /></span> })}
      face={
        writes ? (
          <QuietPick label={`Assignee of ${taskKey(task)}`} title={who} look="face" align="right" search value={assigneeOf(task)} items={assigneeItems(state.agents, state.members, true, true, state.squads, state)} onChange={(value) => assign(task, value)} trigger={face ?? <NobodyMark />} />
        ) : (
          face
        )
      }
      more={{ label: `More for ${taskKey(task)}`, expanded: opened, onPress: (button) => onMenu({ anchor: { current: button } }) }}
      {...(!coarsely() && { onContextMenu: (event: MouseEvent) => menuClick(event, (at) => onMenu({ at })) })}
    />
  );
  if (carry === null) return line;
  const { "data-dragging": _held, ...press } = carry.press;
  const choose = (extend: boolean): void => (extend && selection.chosen !== null ? selection.extend(task.id) : selection.toggle(task.id));
  return (
    <CarriedLine
      {...carry.item}
      {...(coarsely() && selected === undefined && press)}
      {...(held === "" && { "data-dragging": "" })}
      {...(!coarsely() && selected === undefined && {
        grip: <Grip label={`Move ${taskKey(task)}; Alt and the arrows move it`} hint="Drag to move, press for the menu" press={carry.press} onStep={carry.step} onPress={(button) => onMenu({ anchor: { current: button } })} />,
      })}
      data-task={task.id}
      onClickCapture={(event: MouseEvent) => {
        if (selected === undefined && !event.metaKey && !event.ctrlKey) return;
        if ((event.target as Element).closest("[data-choose], [aria-haspopup]") !== null) return;
        event.preventDefault();
        event.stopPropagation();
        choose(event.shiftKey);
      }}
      onKeyDown={(event: KeyboardEvent) => {
        if (pressOf(event.nativeEvent) === keysOf("selectAll")) {
          event.preventDefault();
          return selection.add(selection.order.current());
        }
        if (event.metaKey || event.ctrlKey || event.altKey || !matches("select", event.nativeEvent)) return;
        event.preventDefault();
        choose(event.shiftKey);
      }}
    >
      {selected !== undefined && <ChooseBox label={`Choose ${taskKey(task)}`} checked={selected} choosing outside onPress={(event) => choose(event.shiftKey)} />}
      {line}
    </CarriedLine>
  );
}

const coarsely = (): boolean => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches === true;

interface Carry {
  item: Record<string, unknown>;
  press: Pressable;
  step: (by: -1 | 1) => void;
}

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
  const { store, state } = useApp();
  const ordered = useOrderedProjects();
  const changes = useChanges();
  const assign = useAssign(changes.change);
  const picker = useTaskMenu({ writes, changes, keys: false });
  const [title, setTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const [unfocused, setUnfocused] = useState(false);
  const words = useRef("");
  const here = useRef(true);
  const pressed = useRef(false);
  const field = useRef<HTMLInputElement | null>(null);
  const [twin, setTwin] = useState<(Twin & { wanted: string }) | null>(null);
  const [menu, setMenu] = useState<{ id: string; at: { x: number; y: number } | DOMRect } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const children = state.tasks.filter((one) => one.parentId === task.id);
  const [said, setSaid] = useState("");
  const selection = useSelection(new Set(children.map((one) => one.id)), writes);
  const grouped = stages(children);
  const captioned = children.some((one) => one.stage !== null);
  selection.order.current = () => grouped.flatMap(({ tasks }) => tasks.map((one) => one.id));
  const choosing: Choosing = { selection, pick: picker.pick, change: changes.change, assign };
  const ids = grouped.flatMap(({ stage, tasks }) => [...(captioned ? [`stage:${stage ?? "none"}`] : []), ...tasks.map((one) => one.id)]);
  const place = (next: readonly string[], id: string): void => {
    const to: SubPlace = placedAt(children, next, id);
    const moved = children.find((one) => one.id === id);
    if (moved === undefined) return;
    void changes.store.reorderSubtask(id, { above: to.above, below: to.below, ...(to.stage !== moved.stage && { stage: to.stage }) }).then((done) => {
      if (!done) return;
      const after = stages(store.get().tasks.filter((one) => one.parentId === task.id)).find((group) => group.tasks.some((one) => one.id === id));
      if (after !== undefined) setSaid(`${taskKey(moved)} moved to place ${after.tasks.findIndex((one) => one.id === id) + 1} of ${after.tasks.length}${after.stage === null ? "" : ` in stage ${after.stage}`}`);
    });
  };
  const rest = (list: readonly string[], id: string): string => list.filter((one) => one !== id).join();
  const reorder = useReorder({
    ids,
    enabled: writes,
    grip: !coarsely(),
    onMove: (next) => {
      const moved = children.find((one) => ids.indexOf(one.id) !== next.indexOf(one.id) && rest(ids, one.id) === rest(next, one.id));
      if (moved !== undefined) place(next, moved.id);
    },
  });
  const carry = (id: string): Carry | null =>
    !writes
      ? null
      : {
          item: reorder.item(id),
          press: reorder.press(id),
          step: (by) => {
            const to = ids.indexOf(id) + by;
            if (to < 0 || to >= ids.length) return;
            const next = ids.filter((one) => one !== id);
            next.splice(to, 0, id);
            place(next, id);
          },
        };
  const type = (next: string): void => {
    words.current = next;
    setTitle(next);
  };
  const add = async (wanted = words.current.trim(), allowDuplicate = false): Promise<void> => {
    if (wanted === "") return;
    if (words.current.trim() === wanted) type("");
    setTwin(null);
    const input = { title: wanted, parentId: task.id };
    const made = await store.createOrTwin({ ...input, ...(allowDuplicate && { allowDuplicate }) }, true);
    if (made !== null && !("twin" in made)) {
      if (allowDuplicate && here.current && words.current === "" && document.activeElement !== field.current) setAdding(false);
      return;
    }
    if (!here.current) return void (made !== null && store.createTask({ ...input, allowDuplicate: true }, true));
    if (words.current.trim() === "") type(wanted);
    setUnfocused(document.activeElement !== field.current);
    setAdding(true);
    if (made !== null) setTwin({ ...made, wanted });
  };
  const open = (): void => {
    setUnfocused(false);
    setAdding(true);
    field.current?.focus();
  };
  const close = (): void => {
    setAdding(false);
    type("");
    setTwin(null);
  };
  const afterPress = (run: () => void): void => {
    if (!pressed.current) return run();
    const done = (): void => {
      window.removeEventListener("pointerup", done, true);
      window.removeEventListener("pointercancel", done, true);
      window.setTimeout(run, 0);
    };
    window.addEventListener("pointerup", done, true);
    window.addEventListener("pointercancel", done, true);
  };
  const leave = (): void => {
    const wanted = words.current.trim();
    if (wanted !== "" && wanted === twin?.wanted) return;
    if (wanted !== "") void add(wanted);
    afterPress(() => {
      if (words.current === "" && document.activeElement !== field.current) setAdding(false);
    });
  };

  useEffect(() => {
    here.current = true;
    const flush = (): void => {
      const wanted = words.current.trim();
      if (wanted === "") return;
      close();
      void store.createTask({ title: wanted, parentId: task.id, allowDuplicate: true }, true);
    };
    const down = (): void => void (pressed.current = true);
    const up = (): void => void (pressed.current = false);
    window.addEventListener("pagehide", flush);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      here.current = false;
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      flush();
    };
  }, [store, task.id]);

  const rule = useChildDone(task.id, children.length > 0 && state.workspace?.childDone !== undefined);
  if (children.length === 0 && !writes) return null;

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
            status: (status) => status !== chosen.status && changes.change(chosen, { status }),
            priority: (priority) => void changes.store.patchTask(chosen.id, { priority }),
            assign: (value) => assign(chosen, value),
            date: (side, day) => void changes.store.patchTask(chosen.id, datePatch(chosen, side, day)),
            stage: (stage) => void changes.store.patchTask(chosen.id, { stage }),
            ...(writes && { choose: () => selection.toggle(chosen.id) }),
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
            {writes && (
              <span className="flex" onMouseDown={(event) => event.preventDefault()}>
                <IconButton
                  icon={Plus}
                  label="Add a subtask"
                  onClick={() => {
                    if (adding) void add();
                    open();
                  }}
                />
              </span>
            )}
          </Inline>
        )}
        {(children.length > 0 || (writes && adding)) && (
          <Lines label="Subtasks">
            {[...grouped.flatMap(({ stage, tasks }) => [
              ...(captioned ? [<LineCaption key={`stage:${stage ?? "none"}`} {...(writes && reorder.item(`stage:${stage ?? "none"}`))}>{stage === null ? "No stage" : `Stage ${stage}`}</LineCaption>] : []),
              ...tasks.map((one) => <Row key={one.id} task={one} choosing={choosing} writes={writes} carry={carry(one.id)} opened={menu?.id === one.id} onMenu={(where) => setMenu({ id: one.id, at: "at" in where ? where.at : (where.anchor.current?.getBoundingClientRect() ?? { x: 0, y: 0 }) })} />),
            ]), ...(writes && adding ? [
              <NextLine
                key="next"
                ref={field}
                status={<StatusMark status="todo" />}
                value={title}
                onChange={type}
                onAdd={() => void add()}
                onClose={close}
                onLeave={leave}
                unfocused={unfocused}
                label="New subtask"
                placeholder="Add a subtask…"
              />,
            ] : [])]}
          </Lines>
        )}
        {writes && !adding && children.length === 0 && <AddLine label="Add subtasks" onPress={open} />}
        <span role="status" className="sr-only">{said}</span>
        {twin !== null && <TwinNotice twin={twin.twin} onAnyway={() => void add(twin.wanted, true)} />}
      </Stack>
      {menu !== null && chosen !== undefined && <ActionMenu at={menu.at} label={taskKey(chosen)} items={items} onClose={() => setMenu(null)} />}
      {renamed !== undefined && <Rename task={renamed} onClose={() => setRenaming(null)} />}
      {removed !== undefined && <DeleteTask task={removed} onClose={() => setRemoving(null)} />}
      {picker.node}
      {changes.node}
      {selection.chosen !== null && (
        <FootOver>
          <SelectBar chosen={children.filter((one) => selection.chosen!.has(one.id))} shown={children.length} onAll={() => selection.add(selection.order.current())} onDone={selection.done} />
        </FootOver>
      )}
    </section>
  );
}
