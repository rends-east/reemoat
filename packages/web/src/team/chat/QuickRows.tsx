import { SideRow } from "@reemoat/ui";
import type { ReactNode } from "react";
import { useApp } from "../context";
import { Runner } from "../processes/HandlerMark";
import { Fold } from "../task/Fold";
import { useQuickActions, useRunnerName } from "./quick";

/** A task's quick actions beside its properties, one press each; none made, no group. */
export function QuickRows({ taskId }: { taskId: string }): ReactNode {
  const { store } = useApp();
  const { actions } = useQuickActions();
  const runner = useRunnerName();
  const active = actions?.filter((one) => one.status === "active") ?? [];
  if (active.length === 0) return null;
  return (
    <Fold id="quick" title="Quick actions">
      {active.map((one) => (
        <SideRow
          key={one.id}
          title={one.title}
          hint={runner(one) === null ? one.text : `Runs as ${runner(one)!}`}
          {...(one.target !== null && { end: <Runner handler={one.target} /> })}
          onPress={() => void store.act((w) => store.client.chat.quickOnTask(w, taskId, one.id))}
        />
      ))}
    </Fold>
  );
}
