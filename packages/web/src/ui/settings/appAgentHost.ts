import { keepPick } from "../../agentPick";
import { newSessionFor } from "../../nav";
import { navigate, useOrigin } from "../../router";
import { store } from "../../store";
import { rosterChanged } from "../board/assignees";
import type { AgentHost } from "./AgentsPanel";

/** What the agent card asks of the app around it. */
export const appAgentHost: AgentHost = {
  daemonFor: (machineId) => store.daemonFor(machineId),
  changed: rosterChanged,
  useNewSession: (machineId) => {
    const origin = useOrigin();
    return (agent) => {
      keepPick(machineId, { kind: "harness", id: agent.id });
      navigate(newSessionFor(machineId, origin), true);
    };
  },
};
