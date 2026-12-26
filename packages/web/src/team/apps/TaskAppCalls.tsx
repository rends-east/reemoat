import { useEffect, useState, type ReactNode } from "react";
import { useApp } from "../context";
import { AppCallList } from "./AppCallList";
import type { AppCall } from "./types";

/** A run's calls of apps, folded; nothing at all where there were none. */
export function TaskAppCalls({ taskId, runId, seen }: { taskId: string; runId: string; seen: number | undefined }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [calls, setCalls] = useState<AppCall[]>([]);
  useEffect(() => {
    let gone = false;
    store.client.apps
      .taskCalls(w, taskId)
      .then((all) => !gone && setCalls(all.filter((one) => one.runId === runId)))
      .catch(() => {
        // A server without apps has nothing to show here.
      });
    return () => {
      gone = true;
    };
  }, [store, w, taskId, runId, seen]);
  if (calls.length === 0) return null;
  return (
    <details className="mt-2">
      <summary className="tap text-xs text-muted">
        App calls ({calls.length})
      </summary>
      <div className="mt-1">
        <AppCallList calls={calls} />
      </div>
    </details>
  );
}
