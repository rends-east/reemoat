import type { ReactNode } from "react";
import { href } from "../route";
import type { Agent } from "../types";

/** An agent's name, which leads to its page. */
export function AgentName({ agent, fallback = "Agent", className = "" }: { agent: Agent | undefined; fallback?: string; className?: string }): ReactNode {
  if (agent === undefined) return <span className={className}>{fallback}</span>;
  return (
    <a href={href.agent(agent.id)} className={`underline-offset-2 hover:underline ${className}`}>
      {agent.name}
    </a>
  );
}
