import { IconButton, Inline, QuietMark, Stack, Text } from "@reemoat/ui";
import { Hourglass, Plus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Icon } from "../../ui/bits";
import { ActionMenu, type MenuItem } from "../../ui/kit/ActionMenu";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import { blocking, circles, closed, hiddenWords, mayWait, stageWaits, under } from "../ties";
import type { Task } from "../types";
import { Fold, useFold } from "./Fold";
import type { Link } from "./taskMenu";
import { TaskLine, TaskPopover } from "./Ties";

export type Relation = "waits" | "blocks" | "duplicate";

const LINK_WORD: Record<Exclude<Link, "subtask">, string> = { parent: "Parent", waits: "Waits for", blocks: "Blocks", duplicate: "Duplicate of" };

/** The search one relation is chosen in; only what the server would take is offered. */
export function LinkPopover({ task, kind, anchor, onClose }: { task: Task; kind: Exclude<Link, "subtask">; anchor: RefObject<Element | null>; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const all = state.tasks;
  const allowed = (other: Task): boolean => {
    if (other.id === task.id) return false;
    if (kind === "parent") return other.id !== task.parentId && !under(all, task.id).has(other.id) && !circles(all.map((one) => (one.id === task.id ? { ...one, parentId: other.id } : one)), task.id);
    if (kind === "waits") return !task.blockedBy.includes(other.id) && mayWait(all, task.id, other.id);
    if (kind === "blocks") return !other.blockedBy.includes(task.id) && mayWait(all, other.id, task.id);
    return other.duplicateOf === null;
  };
  return (
    <TaskPopover
      anchor={anchor}
      label={LINK_WORD[kind]}
      {...(kind === "duplicate" && { note: "Choosing another status removes the mark." })}
      without={new Set(all.filter((other) => !allowed(other)).map((other) => other.id))}
      onPick={(one) => {
        if (kind === "parent") void store.patchTask(task.id, { parentId: one.id });
        else if (kind === "waits") void store.patchTask(task.id, { blockedBy: [...task.blockedBy, one.id] });
        else if (kind === "blocks") void store.patchTask(one.id, { blockedBy: [...one.blockedBy, task.id] });
        else void store.patchTask(task.id, { duplicateOf: one.id });
      }}
      onClose={onClose}
    />
  );
}

/** What a task has to do with others: what it waits for, what waits for it, and its duplicates. */
export function Relations({ task, asked, wanted, onOpened }: { task: Task; asked: boolean; wanted: Relation | null; onOpened: () => void }): ReactNode {
  const { store, state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const waits = task.blockedBy.flatMap((id) => state.tasks.find((one) => one.id === id) ?? []);
  const staged = stageWaits(state.tasks, task).filter((one) => !task.blockedBy.includes(one.id));
  const blocks = blocking(state.tasks, task.id);
  const copies = state.tasks.filter((one) => one.duplicateOf === task.id);
  const adder = useRef<HTMLButtonElement | null>(null);
  const [menu, setMenu] = useState(false);
  const [picking, setPicking] = useState<Relation | null>(null);
  const [, unfold] = useFold("relations");

  useEffect(() => {
    if (wanted === null) return;
    unfold(true);
    setPicking(wanted);
    onOpened();
  }, [wanted]);

  if (!asked && wanted === null && picking === null && waits.length + staged.length + blocks.length + copies.length + task.hiddenBlockers === 0) return null;

  const block = (on: Task, ids: string[]): void => void store.patchTask(on.id, { blockedBy: ids });
  const items: MenuItem[] = [
    { kind: "act", label: "Waits for…", onPick: () => setPicking("waits") },
    { kind: "act", label: "Blocks…", onPick: () => setPicking("blocks") },
    ...(copies.length === 0 && task.duplicateOf === null ? [{ kind: "act", label: "Duplicate of…", onPick: () => setPicking("duplicate") } satisfies MenuItem] : []),
  ];
  const caption = (words: string, list: readonly Task[]): ReactNode => (
    <Inline justify="between">
      <Text role="small" tone="muted">{words}</Text>
      {list.some(closed) && <Text role="small" tone="muted">{`${list.filter(closed).length}/${list.length} closed`}</Text>}
    </Inline>
  );

  return (
    <Fold id="relations" title="Relations" act={writes ? <IconButton ref={adder} icon={Plus} label="Add a relation" expanded={menu} haspopup="menu" onClick={() => setMenu(!menu)} /> : undefined}>
      <Stack gap="xs">
        {waits.length + staged.length + task.hiddenBlockers > 0 && (
          <div>
            {caption("Waits for", [...waits, ...staged])}
            {waits.map((one) => (
              <TaskLine key={one.id} task={one} removeLabel={`Stop waiting for ${one.key}`} onRemove={writes ? () => block(task, task.blockedBy.filter((id) => id !== one.id)) : undefined} />
            ))}
            {staged.map((one) => (
              <TaskLine
                key={one.id}
                task={one}
                removeLabel=""
                end={
                  <QuietMark label={`Waits by stage: stage ${one.stage} goes first`}>
                    <Icon as={Hourglass} size={14} />
                  </QuietMark>
                }
              />
            ))}
            {task.hiddenBlockers > 0 && <Text role="small" tone="muted">{hiddenWords(task.hiddenBlockers, waits.length)}</Text>}
          </div>
        )}
        {blocks.length > 0 && (
          <div>
            {caption("Blocks", blocks)}
            {blocks.map((one) => (
              <TaskLine key={one.id} task={one} removeLabel={`Stop ${one.key} waiting for this`} onRemove={writes ? () => block(one, one.blockedBy.filter((id) => id !== task.id)) : undefined} />
            ))}
          </div>
        )}
        {copies.length > 0 && (
          <div>
            {caption("Duplicates", [])}
            {copies.map((one) => (
              <TaskLine key={one.id} task={one} removeLabel="" />
            ))}
          </div>
        )}
      </Stack>
      {menu && <ActionMenu anchor={adder} label="Add a relation" items={items} onClose={() => setMenu(false)} />}
      {picking !== null && <LinkPopover task={task} kind={picking} anchor={adder} onClose={() => setPicking(null)} />}
    </Fold>
  );
}
