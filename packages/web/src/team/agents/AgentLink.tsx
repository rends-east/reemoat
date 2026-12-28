import { REACH } from "@reemoat/ui";
import type { ReactNode } from "react";
import { href } from "../route";
import type { Agent } from "../types";

/** An agent's name, which leads to its page. */
export function AgentName({ agent, fallback = "Agent", className = "", reach = false }: { agent: Agent | undefined; fallback?: string; className?: string; reach?: boolean }): ReactNode {
  if (agent === undefined) return <span className={className}>{fallback}</span>;
  return (
    <a href={href.agent(agent.id)} title={agent.name} className={`underline-offset-2 hover:underline ${reach ? REACH : ""} ${className}`}>
      {reach ? <span className="block truncate">{agent.name}</span> : agent.name}
    </a>
  );
}
