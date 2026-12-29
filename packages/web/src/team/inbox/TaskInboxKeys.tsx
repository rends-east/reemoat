import { Archive, CircleCheck, Clock } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { MenuItem } from "@reemoat/ui";
import { IconButton } from "../../ui/bits";
import { isTypingInto } from "../../keys";
import { currentLayers, keysFree } from "../../ui/overlay";
import { useApp } from "../context";
import { go, href } from "../route";
import { inboxKeyOf } from "../shortcuts";
import type { InboxRow } from "../types";
import { boxHref, onTask, OwnTime, useRowKeys, useRowWork } from "./InboxList";
import { SnoozeMenu } from "./SnoozeMenu";
import { fromInbox, openedFromInbox } from "./trail";
import { useInboxFilter } from "./useInboxFilter";

export interface TaskInbox {
  /** Snooze, Done, Archive for the head; none where the task was not opened from a row that is still there. */
  icons: ReactNode;
  /** The same for the "…" on a phone, but for Snooze, which the menu has of its own. */
  items: MenuItem[];
  snooze: () => void;
  layer: ReactNode;
}

/** The inbox's acts and keys on a task opened from it: they act on its row, and the next one opens in its place. */
export function useTaskInbox(id: string, more: RefObject<HTMLButtonElement | null>, preview: boolean, putOff: (until: number) => void): TaskInbox {
  const { store, state } = useApp();
  const keyed = useRowKeys();
  const work = useRowWork();
  const filtering = useInboxFilter();
  const clock = useRef<HTMLButtonElement | null>(null);
  const [snoozing, setSnoozing] = useState<Element | null>(null);
  const [timing, setTiming] = useState(false);
  const rows = filtering.rows(state.inbox ?? [], "inbox").filter(onTask);
  const at = rows.findIndex((one) => one.taskId === id);
  const row = !preview && openedFromInbox() === id ? rows[at] : undefined;
  const open = (next: InboxRow | undefined): void => {
    fromInbox(next?.taskId ?? null);
    if (next === undefined) return go(boxHref("inbox"));
    go(href.task(next.taskId));
    void store.box.open(next);
  };
  const leave = async (run: () => Promise<unknown>): Promise<void> => {
    const next = rows[at + 1] ?? rows[at - 1];
    await run();
    open(next);
  };
  const snooze = (): void => {
    const from = clock.current ?? more.current;
    if (from !== null) setSnoozing(from);
  };
  const until = (moment: number): void => {
    if (row === undefined) putOff(moment);
    else void leave(() => store.box.snooze(row, moment));
  };
  useEffect(() => {
    if (row === undefined) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || isTypingInto(event.target) || !keysFree(currentLayers())) return;
      const what = inboxKeyOf(event);
      if (what === null) return;
      if (what === "undo") state.undo?.back();
      else if (what === "down" || what === "up") {
        const next = rows[at + (what === "down" ? 1 : -1)];
        if (next !== undefined) open(next);
      } else if (what === "snooze") snooze();
      else keyed(what, row, leave);
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const archive = (): void => void leave(() => store.box.row(id, "archive"));
  const finish = row !== undefined && work.canFinish(row) ? (): void => void leave(() => work.finish(row)) : null;
  return {
    icons: row === undefined ? null : (
      <>
        <IconButton ref={clock} icon={Clock} label="Snooze" size="nav" onClick={snooze} />
        {finish !== null && <IconButton icon={CircleCheck} label="Done and archive" size="nav" onClick={finish} />}
        <IconButton icon={Archive} label="Archive" size="nav" onClick={archive} />
      </>
    ),
    items:
      row === undefined
        ? []
        : [
            ...(finish === null ? [] : [{ kind: "act", label: "Done and archive", icon: CircleCheck, onPick: finish } satisfies MenuItem]),
            { kind: "act", label: "Archive", icon: Archive, onPick: archive },
            { kind: "line" },
          ],
    snooze,
    layer: (
      <>
        {snoozing !== null && <SnoozeMenu from={snoozing} onPick={until} onOwnTime={() => setTiming(true)} onClose={() => setSnoozing(null)} />}
        {timing && <OwnTime onClose={() => setTiming(false)} onSnooze={until} />}
      </>
    ),
  };
}
