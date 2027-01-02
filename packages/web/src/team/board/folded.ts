import { useMemo, useState } from "react";
import { useApp } from "../context";

const keyOf = (workspace: string): string => `reemoat.team.folded.${workspace}`;

function read(workspace: string): ReadonlySet<string> {
  try {
    return new Set(JSON.parse(window.localStorage.getItem(keyOf(workspace)) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

export function useFolded(): { folded: ReadonlySet<string>; fold: (id: string) => void } {
  const { state } = useApp();
  const workspace = state.workspace?.id ?? "";
  const [turns, setTurns] = useState(0);
  const folded = useMemo(() => read(workspace), [workspace, turns]);
  const [fold] = useState(() => (at: string, id: string): void => {
    const next = new Set(read(at));
    if (!next.delete(id)) next.add(id);
    window.localStorage.setItem(keyOf(at), JSON.stringify([...next]));
    setTurns((now) => now + 1);
  });
  return { folded, fold: (id) => fold(workspace, id) };
}
