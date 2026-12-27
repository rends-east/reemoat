import { List, ListRow } from "@reemoat/ui";
import type { ReactNode } from "react";
import { useApp } from "../context";
import { wakeWords } from "../inbox";
import type { AppCall } from "./types";
import { CLASS_NAME, OUTCOME_WORDS } from "./words";

export function AppCallList({ calls }: { calls: readonly AppCall[] }): ReactNode {
  const { state } = useApp();
  return (
    <List>
      {calls.map((call, at) => (
        <ListRow
          key={at}
          title={<span className="font-mono wrap-anywhere">{call.server} · {call.tool}</span>}
          aside={<span className={call.outcome === "ok" ? "" : "text-danger"}>{OUTCOME_WORDS[call.outcome]}</span>}
          note={`${wakeWords(call.at)} · ${state.agents.find((one) => one.id === call.agentId)?.name ?? "An agent"} · ${CLASS_NAME[call.class]}`}
        />
      ))}
    </List>
  );
}
