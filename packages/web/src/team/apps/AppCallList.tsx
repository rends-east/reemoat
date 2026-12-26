import type { ReactNode } from "react";
import { useApp } from "../context";
import { wakeWords } from "../inbox";
import type { AppCall } from "./types";
import { CLASS_NAME, OUTCOME_WORDS } from "./words";

export function AppCallList({ calls }: { calls: readonly AppCall[] }): ReactNode {
  const { state } = useApp();
  return (
    <ul className="divide-y divide-edge rounded-lg border border-edge text-xs">
      {calls.map((call, at) => (
        <li key={at} className="flex flex-wrap items-baseline gap-x-2 px-3 py-1.5">
          <code className="min-w-0 flex-1 basis-40 wrap-anywhere">
            {call.server} · {call.tool}
          </code>
          <span className={call.outcome === "ok" ? "text-muted" : "text-danger"}>{OUTCOME_WORDS[call.outcome]}</span>
          <span className="w-full text-faint">
            {wakeWords(call.at)} · {state.agents.find((one) => one.id === call.agentId)?.name ?? "An agent"} · {CLASS_NAME[call.class]}
          </span>
        </li>
      ))}
    </ul>
  );
}
