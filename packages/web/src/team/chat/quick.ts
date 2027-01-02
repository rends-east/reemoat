import { useSettled } from "@reemoat/ui";
import { useKept } from "../kept";
import { useCallback, useEffect, useState } from "react";
import { useApp } from "../context";
import type { QuickAction } from "./model";
import { chatErrorText } from "./words";

export const inOrder = (actions: readonly QuickAction[]): QuickAction[] =>
  [...actions].sort((a, b) => Number(a.status === "archived") - Number(b.status === "archived") || a.position - b.position);

export function placeAt(shown: readonly QuickAction[], from: number, to: number): number {
  const rest = shown.filter((_one, at) => at !== from);
  const before = rest[to - 1]?.position;
  const after = rest[to]?.position;
  if (before === undefined) return (after ?? 1) - 1;
  return after === undefined ? before + 1 : (before + after) / 2;
}

export function useQuickActions(): { actions: QuickAction[] | null; error: string | null; load(): Promise<void> } {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [actions, setActions] = useKept<QuickAction[]>(`quick ${w}`);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async (): Promise<void> => {
    try {
      setActions(inOrder(await store.client.chat.quickActions(w)));
      setError(null);
    } catch (cause) {
      setError(chatErrorText(cause));
    }
  }, [store, w]);
  useEffect(() => void load(), [load]);
  const settled = useSettled(actions !== null || error !== null);
  return { actions: settled ? actions : null, error, load };
}

export function useRunnerName(): (action: QuickAction) => string | null {
  const { state } = useApp();
  return ({ target }) =>
    target === null ? null : target.type === "agent" ? (state.agents.find((one) => one.id === target.id)?.name ?? "An agent") : `Squad ${state.squads.find((one) => one.id === target.id)?.name ?? ""}`;
}
