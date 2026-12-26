import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button, tabPill } from "../../ui/bits";
import { isMine, presence } from "../agents/model";
import { Restore } from "../agents/Restore";
import { useApp } from "../context";
import { useNow } from "../hooks";
import { AgentAvatar } from "../parts";
import { rightsOf } from "../roles";
import { href } from "../route";
import type { Agent } from "../types";
import { MachineDialog } from "./Machines";
import { Section } from "./TeamPage";

export function Agents(): ReactNode {
  const { store, ui, state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  const w = state.workspace?.id ?? "";
  const [archived, setArchived] = useState<Agent[]>([]);
  const [adding, setAdding] = useState(false);
  const [tab, setTab] = useState<"all" | "mine">("all");
  const load = useCallback(async (): Promise<void> => {
    if (rights.write) await store.act(async (id) => setArchived(await store.client.archivedAgents(id)));
  }, [store, rights.write]);
  const ticks = state.agentTicks;
  useEffect(() => void load(), [load, w, state.peopleTick, ticks]);

  const me = state.me?.id ?? "";
  const active = state.agents.filter((one) => one.archived !== true);
  const listed = tab === "all" ? active : active.filter((one) => isMine(one, me, state.machines));
  const gone = tab === "all" ? archived : archived.filter((one) => isMine(one, me, state.machines));

  return (
    <>
      <Section title={`Agents · ${active.length}`}>
        {rights.write && (
          <div role="tablist" aria-label="Which agents" className="mb-2 flex gap-1">
            <button type="button" role="tab" aria-selected={tab === "all"} onClick={() => setTab("all")} className={tabPill(tab === "all")}>All</button>
            <button type="button" role="tab" aria-selected={tab === "mine"} onClick={() => setTab("mine")} className={tabPill(tab === "mine")}>Mine</button>
          </div>
        )}
        {listed.length === 0 ? (
          <p className="text-sm text-muted">
            {tab === "mine" ? "You have no agent here." : "No agents yet."}
            {rights.write && !state.machines.some((one) => one.mine) && " An agent lives on a machine of yours."}
          </p>
        ) : (
          <ul className="divide-y divide-edge rounded-lg border border-edge">
            {listed.map((agent) => (
              <li key={agent.id}>
                <Line agent={agent} link={rights.write} />
              </li>
            ))}
          </ul>
        )}
        {rights.write &&
          (active.length === 0 && !state.machines.some((one) => one.mine) ? (
            <Button size="sm" className="mt-2" onClick={() => setAdding(true)}>Add a machine</Button>
          ) : (
            <Button size="sm" className="mt-2" onClick={ui.newAgent}>New agent</Button>
          ))}
        {adding && <MachineDialog onClose={() => setAdding(false)} />}
      </Section>
      {rights.write && gone.length > 0 && (
        <Section title="Archived agents">
          <ul className="divide-y divide-edge rounded-lg border border-edge">
            {gone.map((agent) => (
              <li key={agent.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 pr-3">
                <span className="min-w-0 flex-1 basis-40">
                  <Line agent={{ ...agent, archived: true }} link />
                </span>
                {(agent.may?.edit ?? rights.restore) && <Restore agent={agent} onDone={() => void Promise.all([load(), store.refreshAgents()])} />}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

function Line({ agent, link }: { agent: Agent; link: boolean }): ReactNode {
  const { state } = useApp();
  const here = presence(agent, useNow(false));
  const machine = state.machines.find((one) => one.id === agent.machineId)?.name;
  const body = (
    <>
      <AgentAvatar agent={agent} size={28} dim={agent.archived === true || !agent.online} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{agent.name}</span>
        <span className="block truncate text-xs text-muted">{agent.description || [machine, agent.cwd, agent.mode === "worktree" && "works in a copy"].filter(Boolean).join(" · ")}</span>
      </span>
      {agent.archived !== true && <span className="max-w-2/5 shrink-0 text-right text-2xs text-faint">{[here.word, here.load].filter(Boolean).join(" · ")}</span>}
    </>
  );
  if (!link) return <span className="flex items-center gap-3 px-3 py-2">{body}</span>;
  return (
    <a href={href.agent(agent.id)} className="tap flex items-center gap-3 px-3 py-2 hover:bg-raised">
      {body}
    </a>
  );
}
