import { shownTasks } from "@reemoat/protocol";
import { PanelRow } from "@reemoat/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { RowActions } from "../../ui/kit/RowActions";
import type { Where } from "../board/TaskMenu";
import { useApp } from "../context";
import { StatusMark, taskKey } from "../parts";
import { currentZone } from "../prefs";
import { href, type Route } from "../route";
import { localDay } from "../ties";
import type { Task } from "../types";
import { useViews } from "../views/box";
import { useApplied } from "../views/context";
import { builtinPlace, type Builtin } from "../views/places";

export const UNDER_SHOWN = 20;

export type OpenTaskMenu = (task: Task, where: Where) => void;

export function PanelTasks({ tasks, total = tasks.length, more, indent, route, menu }: { tasks: readonly Task[]; total?: number; more: string; indent: 1 | 2 | 3 | 4; route: Route; menu: OpenTaskMenu }): ReactNode {
  const shown = tasks.slice(0, UNDER_SHOWN);
  return (
    <>
      {shown.map((task) => (
        <PanelRow
          key={task.id}
          to={href.task(task.id)}
          active={route.page === "task" && route.id === task.id}
          sign={<StatusMark status={task.status} size={12} />}
          label={task.title}
          indent={indent}
          actions={<RowActions label={`Actions for ${taskKey(task)}`} onPress={(button, at) => menu(task, at === null ? { anchor: { current: button } } : { at })} />}
        />
      ))}
      {total > shown.length && <PanelRow faint to={more} sign={null} label={`${total - shown.length} more`} indent={indent} />}
    </>
  );
}

interface Under {
  route: Route;
  more: string;
  menu: OpenTaskMenu;
}

export function BuiltinTasks({ id, ...under }: Under & { id: Builtin }): ReactNode {
  const { store } = useApp();
  useViews(store.views);
  const definition = store.views.shownAt(id);
  const { applied } = useApplied(definition, builtinPlace(id));
  return <PanelTasks tasks={shownTasks(applied.tasks, definition)} indent={1} {...under} />;
}

export function SavedTasks({ id, ...under }: Under & { id: string }): ReactNode {
  const { store, state } = useApp();
  const views = useViews(store.views);
  const revision = views.views?.find((one) => one.id === id)?.revision;
  const [held, setHeld] = useState<{ tasks: Task[]; total: number } | null>(null);
  const asked = useRef(false);
  useEffect(() => {
    let live = true;
    const ask = window.setTimeout(
      () => {
        asked.current = true;
        void store.views.tasksOf(id, { today: localDay(Date.now()), tz: currentZone(), limit: UNDER_SHOWN }).then((read) => live && read !== null && setHeld(read));
      },
      asked.current ? 300 : 0,
    );
    return () => {
      live = false;
      window.clearTimeout(ask);
    };
  }, [store, id, revision, state.tasks, state.marks, views.subscribed]);
  if (held === null) return null;
  const own = new Map(state.tasks.map((task) => [task.id, task]));
  return <PanelTasks tasks={held.tasks.map((task) => own.get(task.id) ?? task)} total={held.total} indent={1} {...under} />;
}
