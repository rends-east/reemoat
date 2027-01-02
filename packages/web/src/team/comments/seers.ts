import { useEffect, useState } from "react";
import { useApp } from "../context";
import type { Member, Task } from "../types";

export function useSeers(task: Pick<Task, "projectId">, needed: boolean): Member[] {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const project = task.projectId === null ? undefined : state.projects.find((one) => one.id === task.projectId);
  const closed = project?.access === "private" ? project.id : null;
  const [listed, setListed] = useState<{ id: string; people: Member[] } | null>(null);
  useEffect(() => {
    if (!needed || closed === null) return;
    let gone = false;
    void store.client.projectPeople(w, closed).then(
      (people) => !gone && setListed({ id: closed, people }),
      () => !gone && setListed({ id: closed, people: state.members }),
    );
    return () => {
      gone = true;
    };
  }, [store, w, closed, needed, state.peopleTick]);
  if (closed !== null) return listed?.id === closed ? listed.people : [];
  return state.members.filter((one) => one.role !== "guest" || (task.projectId !== null && one.projects?.includes(task.projectId) === true));
}
