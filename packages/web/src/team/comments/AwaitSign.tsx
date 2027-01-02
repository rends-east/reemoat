import { WaitSign } from "@reemoat/ui";
import type { ReactNode } from "react";
import { useApp } from "../context";
import type { Task } from "../types";
import { memberName } from "./peopleRows";

type Held = Pick<Task, "awaits" | "awaitsBy" | "waiting">;

function Named({ task, compact, only }: { task: Held; compact: boolean; only: "mine" | "other" | "both" }): ReactNode {
  const { state } = useApp();
  const me = state.me?.id ?? "";
  const writer = task.awaitsBy?.[me];
  const awaited = task.awaits ?? [];
  const mine = writer === undefined ? null : `${memberName(state.members, writer)} waits for you`;
  const answers = writer === undefined && awaited.length > 0 ? `Waits for an answer: ${awaited.map((id) => memberName(state.members, id)).join(", ")}` : null;
  const hints = [...(task.waiting ? ["Waiting for other tasks"] : []), ...(answers === null ? [] : [answers])];
  return (
    <>
      {mine !== null && only !== "other" && <WaitSign words={mine} hint={mine} compact={compact} strong />}
      {hints.length > 0 && only !== "mine" && <WaitSign words="Waiting" hint={hints.join(" · ")} compact={compact} />}
    </>
  );
}

export function AwaitSign({ task, compact = false, only = "both" }: { task: Held; compact?: boolean; only?: "mine" | "other" | "both" }): ReactNode {
  return task.waiting || (task.awaits?.length ?? 0) > 0 ? <Named task={task} compact={compact} only={only} /> : null;
}
