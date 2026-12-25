import { UserRound } from "lucide-react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import { Badge, Dropdown, Icon, Spinner } from "../../ui/bits";
import { WorkingMark } from "../../ui/Mark";
import { useApp } from "../context";
import { AgentAvatar, DueDate, PriorityMark, ProgressRing, taskKey } from "../parts";
import { isActive, type Task } from "../types";
import { agentItems } from "./Assign";

export function Card({
  task,
  description,
  lifted = false,
  chosen = false,
  onOpen,
  onPointerDown,
  onKeyDown,
  onAssign,
}: {
  task: Task;
  description: boolean;
  lifted?: boolean;
  /** Picked up by the keyboard. */
  chosen?: boolean;
  onOpen?: () => void;
  onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onAssign?: (agentId: string) => void;
}): ReactNode {
  const { state } = useApp();
  const agent = state.agents.find((one) => one.id === (isActive(task.run) ? task.run?.agentId : task.agentId));
  const children = state.tasks.filter((one) => one.parentId === task.id);
  const queued = task.run?.status === "queued" || task.run?.status === "claimed" || task.run?.status === "waiting_folder";
  const running = task.run?.status === "running";
  const labels = task.labels ?? [];
  const project = state.projects.find((one) => one.id === task.projectId);

  return (
    <article
      data-card={task.id}
      onPointerDown={onPointerDown}
      className={`group relative shrink-0 rounded-lg border bg-surface p-3 shadow-sm select-none [-webkit-touch-callout:none] ${
        chosen ? "border-brand ring-2 ring-brand/35" : "border-edge hover:border-edge-strong"
      } ${lifted ? "opacity-40" : ""}`}
    >
      {onOpen !== undefined && (
        <button type="button" data-open onClick={onOpen} onKeyDown={onKeyDown} aria-label={`${taskKey(task)} ${task.title}`} className="absolute inset-0 rounded-lg" />
      )}
      <div className="flex min-h-4 items-center gap-1.5">
        <span className="text-2xs text-faint tabular-nums">{taskKey(task)}</span>
        {task.priority !== undefined && <PriorityMark priority={task.priority} />}
        <span className="flex-1" />
        {running && (
          <span className="inline-flex items-center gap-1.5 text-2xs font-medium text-brand">
            <WorkingMark />
            {task.run?.cancelling ? "Stopping" : "Working"}
          </span>
        )}
        {queued && (
          <span className="inline-flex items-center gap-1.5 text-2xs text-muted">
            <Spinner />
            {task.run?.status === "waiting_folder" ? "Waiting for folder" : "Queued"}
          </span>
        )}
        {task.run?.status === "failed" && <span className="text-2xs font-medium text-danger">Run failed</span>}
      </div>
      <p className="mt-1 line-clamp-3 text-sm font-medium wrap-anywhere">{task.title}</p>
      {description && task.description !== "" && <p className="mt-1 line-clamp-2 text-xs text-muted">{task.description}</p>}
      {(project !== undefined || labels.length > 0) && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {project !== undefined && <Badge tone="strong">{project.name}</Badge>}
          {labels.slice(0, 2).map((label) => (
            <Badge key={label}>{label}</Badge>
          ))}
          {labels.length > 2 && <Badge>+{labels.length - 2}</Badge>}
        </div>
      )}
      <div className="mt-2 flex min-h-6 items-center gap-2">
        {onAssign === undefined ? (
          agent !== undefined && <AgentAvatar agent={agent} dim={queued} />
        ) : (
          <span className="relative flex min-w-0 items-center" onPointerDown={(event) => event.stopPropagation()}>
            <Dropdown
              variant="chip"
              label="Assignee"
              items={agentItems(state.agents)}
              value={task.agentId ?? ""}
              onChange={onAssign}
              className="-ml-2"
              trigger={
                agent === undefined ? (
                  <>
                    <Icon as={UserRound} size={14} />
                    Assign
                  </>
                ) : (
                  <>
                    <AgentAvatar agent={agent} size={20} dim={queued} />
                    <span className="truncate text-fg">{agent.name}</span>
                  </>
                )
              }
            />
          </span>
        )}
        <span className="flex-1" />
        {task.due !== undefined && <DueDate at={task.due} />}
        {children.length > 0 && <ProgressRing done={children.filter((one) => one.status === "done").length} total={children.length} />}
      </div>
    </article>
  );
}
