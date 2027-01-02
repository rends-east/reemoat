import { useOrderedProjects } from "../projects/FolderTree";
import { ChevronDown, Plus } from "lucide-react";
import { go, href } from "../route";
import { today as todayIn } from "../prefs";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Popover, Bin, useFootLift } from "@reemoat/ui";
import { useMenuHeld } from "../views/selection";
import { Button, DangerButton, Icon } from "../../ui/bits";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { useApp } from "../context";
import { mayDeleteTask } from "../DeleteTask";
import type { Task } from "../types";
import { assigneePatch } from "./Assign";
import { closing, assigneeSub, datesSub, labelsSub, prioritySub, projectSub, statusSub, type MenuActs } from "./menuOfTask";
import { BATCH_MAX } from "./select";
import { menuLists, menuMarks } from "./TaskMenu";
import { useBatch } from "./useBatch";
import { useChanges } from "./changes";
import { propertyItems } from "../properties/batch";
import { living } from "../properties/model";

const KINDS = ["Status", "Priority", "Assignee", "Project", "Labels", "Dates", "Set property"] as const;
type Kind = (typeof KINDS)[number];

export function SelectBar({ chosen, shown, onAll, onDone }: { chosen: Task[]; shown: number; onAll: () => void; onDone: () => void }): ReactNode {
  const { state } = useApp();
  const ordered = useOrderedProjects();
  const batch = useBatch(chosen);
  const changes = useChanges();
  const foot = useFootLift<HTMLElement>();
  const [which, setWhich] = useState<{ kind: Kind; anchor: RefObject<Element | null> } | null>(null);
  const buttons = useRef(new Map<Kind, { current: HTMLSpanElement | null }>());
  const told = useMenuHeld();
  const up = which !== null;
  useEffect(() => (up ? told() : undefined), [up]);
  const n = chosen.length;
  const properties = living(state.properties);
  const off = batch.busy || n === 0 || n > BATCH_MAX;
  const deletable = chosen.filter((task) => mayDeleteTask(task, state.workspace?.role, state.me?.id)).length;

  const none = (): void => {};
  const send = batch.send;
  const acts: MenuActs = {
    open: none, openNew: none, step: none, copyLink: none, copyKey: none, remove: none,
    status: (status) => void send({ status }),
    priority: (priority) => void send({ priority }),
    assign: (value) => changes.asked(chosen, assigneePatch(value), (stop) => void send(assigneePatch(value)).then(stop)),
    project: (id) => void send({ projectId: id }),
    labels: (add, drop) => void send({}, add, drop),
    date: (side, day) => void batch.dates(side, day),
  };
  const today = todayIn();
  const lists = menuLists(state, chosen, ordered);
  const marks = menuMarks(today);
  const sub = (kind: Kind) =>
    kind === "Status" ? statusSub(chosen, lists, marks, acts)
    : kind === "Priority" ? prioritySub(chosen, lists, marks, acts)
    : kind === "Assignee" ? assigneeSub(chosen, lists, marks, acts)
    : kind === "Project" ? projectSub(chosen, lists, acts)
    : kind === "Labels" ? labelsSub(chosen, lists, marks, acts)
    : kind === "Set property" ? { items: propertyItems(properties, chosen, state.members, (id, value) => void send({ properties: { [id]: value } })), search: false }
    : datesSub(chosen, today, marks, acts);
  const opened = which === null ? null : sub(which.kind);
  const dated = which?.kind === "Dates" ? opened?.items[0] : undefined;

  return (
    <section ref={foot} aria-label="Selected tasks" aria-busy={batch.busy} className="pb-safe shrink-0 border-t border-edge bg-page">
      <div className="flex flex-col gap-1.5 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="mr-auto text-sm font-semibold tabular-nums">{n} selected</p>
          {shown > n && <Button size="sm" tone="ghost" shortcut="selectAll" onClick={onAll}>Select all shown</Button>}
          <Button size="sm" onClick={onDone}>Done</Button>
        </div>
        {n > BATCH_MAX && <p role="alert" className="text-xs text-danger">Up to {BATCH_MAX} tasks can be changed at once. Take {n - BATCH_MAX} off the selection.</p>}
        <div className="no-scrollbar -mx-3 flex flex-nowrap items-center gap-1.5 overflow-x-auto overscroll-x-contain px-3">
          {KINDS.filter((kind) => kind !== "Set property" || properties.length > 0).map((kind) => {
            let held = buttons.current.get(kind);
            if (held === undefined) buttons.current.set(kind, (held = { current: null }));
            const ref = held;
            return (
              <span key={kind} ref={(node) => { ref.current = node; }} className="inline-flex shrink-0">
                <Button size="sm" tone="ghost" disabled={off} onClick={() => setWhich(which?.kind === kind ? null : { kind, anchor: ref })}>
                  {kind}
                  <Icon as={ChevronDown} size={13} className="text-faint" />
                </Button>
              </span>
            );
          })}
          <span className="flex-1" />
          {(n === 0 || deletable > 0) && (
            <DangerButton size="sm" icon={Bin} disabled={off || deletable < n} onClick={() => void batch.askDelete()}>
              Delete…
            </DangerButton>
          )}
        </div>
        {deletable > 0 && deletable < n && <p className="text-xs text-muted">You may delete only tasks you made: {n - deletable} of these are not yours.</p>}
      </div>
      {which !== null && opened !== null && dated === undefined && <ActionMenu anchor={which.anchor} label={which.kind} items={closing(opened.items)} search={opened.search === true} {...(which.kind === "Labels" && { nothing: { note: "No labels yet…", act: { icon: Plus, label: "New label", onPress: () => go(href.setting("labels")) } } })} onClose={() => setWhich(null)} />}
      {which !== null && dated?.kind === "custom" && (
        <Popover anchor={which.anchor} label={which.kind} width="21.25rem" initialFocus={(panel) => panel.querySelector<HTMLElement>("[data-cursor='true']")} onClose={() => setWhich(null)}>
          {dated.render(() => setWhich(null), () => {})}
        </Popover>
      )}
      {batch.node}
      {changes.node}
    </section>
  );
}
