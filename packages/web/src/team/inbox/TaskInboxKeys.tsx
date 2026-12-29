import { Clock } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { isTypingInto } from "../../keys";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import type { MenuItem } from "../../ui/kit/menuModel";
import { currentLayers, keysFree } from "../../ui/overlay";
import { useApp } from "../context";
import { useStored } from "../hooks";
import { filterRows, readFilter, sleepUntil, SLEEP_NAME, type Sleep } from "../inbox";
import { go, href } from "../route";
import { inboxKeyOf } from "../shortcuts";
import type { InboxRow } from "../types";
import { boxHref, onTask, OwnTime, useRowKeys } from "./InboxList";
import { fromInbox } from "./trail";

/** The inbox's keys on a task opened from it: they act on its row, and the next one opens in its place. */
export function TaskInboxKeys({ id }: { id: string }): ReactNode {
  const { store, state } = useApp();
  const work = useRowKeys();
  const [stored] = useStored(`reemoat.team.inboxFilter.${state.workspace?.id ?? ""}`, "");
  const [snoozing, setSnoozing] = useState<InboxRow | null>(null);
  const [timing, setTiming] = useState<InboxRow | null>(null);
  const projectOf = (taskId: string): string | null => state.tasks.find((one) => one.id === taskId)?.projectId ?? null;
  const rows = filterRows(state.inbox ?? [], readFilter(stored), projectOf, id).filter(onTask);
  const at = rows.findIndex((one) => one.taskId === id);
  const open = (row: InboxRow | undefined): void => {
    fromInbox(row?.taskId ?? null);
    if (row === undefined) return go(boxHref("inbox"));
    go(href.task(row.taskId));
    void store.box.open(row);
  };
  const leave = async (run: () => Promise<unknown>): Promise<void> => {
    const next = rows[at + 1] ?? rows[at - 1];
    await run();
    open(next);
  };
  const snooze = (row: InboxRow, until: number): void => void leave(() => store.box.snooze(row, until));
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || isTypingInto(event.target) || !keysFree(currentLayers())) return;
      const what = inboxKeyOf(event);
      const row = rows[at];
      if (what === null) return;
      if (what === "undo") state.undo?.back();
      else if (row === undefined) return;
      else if (what === "down" || what === "up") {
        const next = rows[at + (what === "down" ? 1 : -1)];
        if (next !== undefined) open(next);
      } else if (what === "snooze") setSnoozing(row);
      else work(what, row, leave);
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const items: MenuItem[] = [
    { kind: "heading", label: "Snooze" },
    ...(Object.keys(SLEEP_NAME) as Sleep[]).map((one): MenuItem => ({ kind: "act", label: SLEEP_NAME[one], icon: Clock, onPick: () => snooze(snoozing!, sleepUntil(one, Date.now())) })),
    { kind: "act", label: "Pick a time…", icon: Clock, onPick: () => setTiming(snoozing) },
  ];
  return (
    <>
      {snoozing !== null && <ActionMenu at={{ x: window.innerWidth - 280, y: 56 }} label="Snooze" items={items} onClose={() => setSnoozing(null)} />}
      {timing !== null && <OwnTime row={timing} onClose={() => setTiming(null)} onSnooze={(until) => snooze(timing, until)} />}
    </>
  );
}
