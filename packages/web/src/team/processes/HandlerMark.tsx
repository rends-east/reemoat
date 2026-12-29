import { Icon, Inline, Text } from "@reemoat/ui";
import type { TeamHandlerType } from "@reemoat/protocol";
import { Forward, Pause } from "lucide-react";
import type { ReactNode } from "react";
import { AgentAvatar } from "../agents/Avatar";
import { SquadMark } from "../board/Assign";
import { useApp } from "../context";
import { PersonAvatar, useStatuses } from "../parts";
import { finished, statusOf } from "../statuses";
import { useWho } from "./hooks";
import { handlerWords, processFor } from "./model";

/** The face of whoever a handler names; nothing where it names nobody. */
export function Runner({ handler }: { handler: { type: TeamHandlerType; id?: string } }): ReactNode {
  const { state } = useApp();
  const who = useWho();
  const { type, id } = handler;
  if (type === "agent") return <AgentAvatar agent={state.agents.find((one) => one.id === id)} size={16} />;
  if (type === "squad") return <SquadMark size={16} />;
  if (type === "member" && id !== undefined) return <PersonAvatar id={id} name={who.member(id)} size={16} />;
  return null;
}

/** Beside a status: that no agent starts there, or who a task entering it goes to. */
export function HandlerMark({ projectId, status }: { projectId: string | null | undefined; status: string }): ReactNode {
  const { state } = useApp();
  const statuses = useStatuses();
  const who = useWho();
  const held = statusOf(statuses, status);
  const project = state.projects.find((one) => one.id === projectId);
  const step = processFor(state.processes, state.projects, projectId)?.steps.find((one) => one.status === status);
  if (held.parking && !finished(held.category)) {
    return (
      <span className="shrink-0" title="No agent starts here">
        <Text tone="faint"><Icon as={Pause} size={14} /></Text>
        <span className="sr-only">No agent starts here</span>
      </span>
    );
  }
  if (step === undefined || step.handler.type === "none") return null;
  const handler =
    step.handler.type !== "project_lead" ? step.handler : project?.leadId == null ? step.handler : { type: project.leadType === "agent" ? ("agent" as const) : ("member" as const), id: project.leadId };
  const words = `A task moved here goes to ${handlerWords(handler, who)}`;
  return (
    <span className="shrink-0" title={words}>
      <Inline gap="2xs">{handler.type === "project_lead" ? <Text tone="faint"><Icon as={Forward} size={14} /></Text> : <Runner handler={handler} />}</Inline>
      <span className="sr-only">{words}</span>
    </span>
  );
}
