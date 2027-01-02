import { Button, Dialog, DialogBody, DialogFoot, DialogHead, Join, Stack, Text } from "@reemoat/ui";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "../../ui/Toast";
import type { BatchChange, TaskPatch } from "../api";
import { useApp } from "../context";
import { taskKey } from "../parts";
import { placeAt } from "../ties";
import type { Task } from "../types";
import { allWords, familyAsk, familyTitle, goingAlong, onlyWords, staged, startsWords } from "./along";
import { takeOff } from "./flight";
import { count, reasonWords, tally } from "./select";
import type { TieRow } from "./tie";

interface Pending {
  task: Task;
  kids: Task[];
  from: string;
  to: string;
  index: number | null;
  patches: Map<string, TaskPatch>;
  ready: boolean;
  late: boolean;
  starts: string | null;
}

const HOLD_MS = 120;

type Move = (id: string, to: string, index: number | null, from?: string) => void;

export interface FamilyWays {
  rows: (key: string) => readonly TieRow[];
  column: (key: string) => readonly Task[];
  patch: (task: Task, from: string, to: string) => TaskPatch;
  move: Move;
  placed: boolean;
}

export function useFamily() {
  const { store } = useApp();
  const [pending, setPending] = useState<Pending | null>(null);
  const ways = useRef<FamilyWays | null>(null);

  const guard = (given: FamilyWays) => {
    ways.current = given;
    return (id: string, to: string, index: number | null, from?: string): boolean => {
      const task = store.get().tasks.find((one) => one.id === id);
      const kids = task === undefined || from === undefined || from === to ? [] : goingAlong(given.rows(from), id);
      if (task === undefined || from === undefined || kids.length === 0) {
        given.move(id, to, index, from);
        return false;
      }
      const patches = new Map([task, ...kids].map((one) => [one.id, given.patch(one, from, to)]));
      setPending({ task, kids, from, to, index, patches, ready: false, late: false, starts: null });
      const show = (starts: string | null): void => setPending((now) => (now?.patches === patches ? { ...now, starts, ready: true, late: now.ready } : now));
      const held = window.setTimeout(() => show(null), HOLD_MS);
      void foreseen([task, ...kids], patches).then((starts) => {
        window.clearTimeout(held);
        show(starts);
      });
      return true;
    };
  };

  const foreseen = async (moved: readonly Task[], patches: Map<string, TaskPatch>): Promise<string | null> => {
    const w = store.get().workspace?.id;
    const asked = moved.flatMap((one) => {
      const { status, agentId, squadId } = patches.get(one.id)!;
      return status === undefined && agentId === undefined && squadId === undefined
        ? []
        : [{ taskId: one.id, ...(status !== undefined && { status }), ...(agentId !== undefined && { agentId }), ...(squadId !== undefined && squadId !== null && { squadId }) }];
    });
    if (w === undefined || asked.length === 0) return null;
    try {
      const found = await store.client.previewStarts(w, asked);
      return startsWords(found.length, store.get().agents.find((one) => one.id === found[0]?.agentId)?.name);
    } catch {
      return null;
    }
  };

  const stage = (columns: ReadonlyMap<string, Task[]>, place: (there: Task[], task: Task) => number): ReadonlyMap<string, Task[]> => {
    if (pending === null) return columns;
    const { task, from, to, index, patches } = pending;
    const status = patches.get(task.id)?.status;
    const moved = status === undefined ? task : { ...task, status };
    return staged(columns, moved, from, to, index ?? place(columns.get(to) ?? [], moved));
  };

  const answer = (what: "all" | "only" | "none"): void => {
    const held = pending;
    const given = ways.current;
    if (held === null || given === null) return;
    const land = takeOff(what === "all" ? held.kids.map((one) => one.id) : what === "none" ? [held.task.id] : []);
    setPending(null);
    if (what === "only") given.move(held.task.id, held.to, held.index, held.from);
    if (what === "all") void moveAll(held, given);
    land();
  };

  const moveAll = async ({ task, kids, to, index, patches }: Pending, given: FamilyWays): Promise<void> => {
    const alone = given.placed && patches.get(task.id)?.status !== undefined;
    if (alone) void store.moveTask(task.id, { ...placeAt(given.column(to), task.id, index ?? 0), status: patches.get(task.id)!.status! });
    const groups = new Map<string, { change: BatchChange; ids: string[] }>();
    for (const one of alone ? kids : [task, ...kids]) {
      const { parentId: _parent, ...change } = patches.get(one.id)!;
      const key = JSON.stringify(change);
      const group = groups.get(key);
      if (group === undefined) groups.set(key, { change: change as BatchChange, ids: [one.id] });
      else group.ids.push(one.id);
    }
    const answers = await Promise.all([...groups.values()].map(({ change, ids }) => store.batchTasks({ ids, change })));
    const done = tally(answers.flatMap((one) => one?.results ?? []));
    if (done.skipped > 0) toast("error", `${count(done.skipped)} did not move: ${reasonWords(done.why[0]?.reason ?? "")}`, undefined, "batch");
    const projectId = patches.get(task.id)?.projectId;
    if (projectId === undefined || done.changed === 0) return;
    const name = store.get().projects.find((one) => one.id === projectId)?.name;
    const back = (): void => void [task, ...kids].forEach((one) => void store.patchTask(one.id, { projectId: one.projectId }, true));
    toast("ok", projectId === null ? `Removed ${count(done.changed)} from their project` : `Moved ${count(done.changed)} to ${name ?? "another project"}`, { label: "Undo", onPress: back }, `moved:${task.id}`);
  };

  const node: ReactNode = pending === null || !pending.ready ? null : <FamilyAsk {...pending} onAll={() => answer("all")} onOnly={() => answer("only")} onClose={() => answer("none")} />;
  return { guard, stage, node };
}

function FamilyAsk({ task, kids, starts, late, onAll, onOnly, onClose }: Pending & { onAll: () => void; onOnly: () => void; onClose: () => void }): ReactNode {
  return (
    <Dialog title={familyTitle(kids.length)} width="sm" onClose={onClose}>
      <DialogHead />
      <DialogBody>
        <Stack gap="none">
          <Text as="p">{familyAsk(taskKey(task), kids.length)}</Text>
          {starts !== null && (
            <Join soft={late}>
              <Text tone="muted" as="p">{starts}</Text>
            </Join>
          )}
        </Stack>
      </DialogBody>
      <DialogFoot>
        <Button kind="choice" size="md" autoFocus onClick={onAll}>{allWords(kids.length)}</Button>
        <Button kind="secondary" solid filled wide onClick={onOnly}>{onlyWords(taskKey(task))}</Button>
      </DialogFoot>
    </Dialog>
  );
}
