import { Forward } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { useApp } from "../context";
import { useStepWords } from "./hooks";
import { processFor } from "./model";

/** On a project's board: who a task entering that column goes to. */
export function HandlerMark({ projectId, status }: { projectId: string; status: string }): ReactNode {
  const { state } = useApp();
  const words = useStepWords(projectId, processFor(state.processes, state.projects, projectId)?.steps.find((one) => one.status === status));
  if (words === null) return null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1 text-2xs text-muted" title={`A task moved here goes to ${words}`}>
      <Icon as={Forward} size={11} className="shrink-0" />
      <span className="sr-only">Handed to </span>
      <span className="truncate">{words}</span>
    </span>
  );
}
