import { useEffect, useState, type ReactNode } from "react";
import { Button } from "../../ui/bits";
import { useApp } from "../context";
import { RequestDialog } from "./RequestDialog";
import type { TaskRequest } from "./types";

const ENDED: Record<string, string> = { approved: "answered", rejected: "turned down", expired: "ran out unanswered", cancelled: "cancelled" };

/** What the task's runs asked to have connected; nothing where they asked for nothing. */
export function TaskAppRequests({ taskId, seen }: { taskId: string; seen: string }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [held, setHeld] = useState<TaskRequest[]>([]);
  const [open, setOpen] = useState<TaskRequest | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let gone = false;
    store.client.apps
      .taskRequests(w, taskId)
      .then((all) => !gone && setHeld(all))
      .catch(() => {
        // A server without apps has nothing to show here.
      });
    return () => {
      gone = true;
    };
  }, [store, w, taskId, seen, tick]);
  if (held.length === 0) return null;
  const staff = state.workspace?.role === "owner" || state.workspace?.role === "admin";

  return (
    <section aria-label="App requests" className="mt-6">
      {held.map((one) => {
        const agent = state.agents.find((held) => held.id === one.agentId)?.name ?? "An agent";
        const answers = one.state === "pending" && (one.initiator === state.me?.id || (one.scope === "team" && staff));
        return (
          <div key={one.id} className="flex flex-wrap items-center gap-2 py-1 text-sm">
            <span className="min-w-0 flex-1 wrap-anywhere">
              {agent} asked for {one.server}
              <span className="text-muted">{one.state === "pending" ? (answers ? "" : ", not answered yet") : `, ${ENDED[one.state] ?? one.state}`}</span>
              {one.reason ? <span className="text-muted">: {one.reason}</span> : null}
            </span>
            {answers && <Button size="sm" onClick={() => setOpen(one)}>Answer</Button>}
          </div>
        );
      })}
      {open !== null && (
        <RequestDialog
          asked={{ agent: state.agents.find((one) => one.id === open.agentId)?.name ?? "An agent", requestId: open.id, serverId: open.serverId, server: open.server, scope: open.scope, note: open.note }}
          agentId={open.agentId}
          onClose={() => {
            setOpen(null);
            setTick((was) => was + 1);
          }}
        />
      )}
    </section>
  );
}
