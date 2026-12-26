import { type ReactNode } from "react";
import { QuietPick } from "../../../ui/kit/QuietPick";
import { useApp } from "../../context";
import { SMALL_HEADING } from "../../parts";
import { go, href } from "../../route";
import { PropRow } from "../../task/PropRow";
import type { Agent, AgentDetail } from "../../types";
import { EFFORTS, FOLDER_MODES, useModels } from "../AgentFields";
import { accessChoice, accessOf, mayOf, presence, type AccessChoice } from "../model";
import { useNow } from "../../hooks";
import { shortFolder, tokenWords, weekWords, type weekOf } from "./model";

const ACCESS_NAME: Record<AccessChoice, string> = { me: "Only me", everyone: "Everyone here", people: "People I pick" };

const cap = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

/** Plain values stand as tall as the quiet ones, so the rows keep one rhythm. */
function V({ children }: { children: ReactNode }): ReactNode {
  return <span className="flex min-h-9 items-center [@media(pointer:coarse)]:min-h-11">{children}</span>;
}

function Link({ to, children }: { to: string; children: ReactNode }): ReactNode {
  return <a href={to} className="block truncate underline decoration-edge-strong underline-offset-2 hover:text-fg">{children}</a>;
}

/** Model and effort are written at once, as the quiet value is chosen; the settings' own form is for what is typed. */
function Pick({ agent, field }: { agent: AgentDetail; field: "model" | "effort" }): ReactNode {
  const { store } = useApp();
  const models = useModels(agent.machineId, agent.harness);
  const may = mayOf(agent).edit && agent.archived !== true;
  const current = agent[field] ?? "";
  const listed = field === "model" ? (models ?? []).map((one) => ({ value: one.id, label: one.name })) : EFFORTS.map((one) => ({ value: one, label: cap(one) }));
  const known = current === "" || listed.some((one) => one.value === current);
  const shown = current === "" ? "Default" : (listed.find((one) => one.value === current)?.label ?? (field === "effort" ? cap(current) : current));
  const write = (next: string): void => void store.act(async (w) => store.agentSaid(await store.client.agent.patch(w, agent.id, { [field]: next === "" ? null : next })));
  if (!may || (field === "model" && models === null)) return <V><span className="truncate" title={shown}>{shown}</span></V>;
  return (
    <QuietPick
      label={field === "model" ? "Model" : "Effort"}
      value={current}
      items={[{ value: "", label: "Default" }, ...listed, ...(known ? [] : [{ value: current, label: shown }])]}
      onChange={write}
      trigger={<span className="truncate">{shown}</span>}
      search={field === "model"}
    />
  );
}

function Who({ agent }: { agent: AgentDetail }): ReactNode {
  const { store } = useApp();
  const { choice, people } = accessChoice(agent.access);
  const shown = choice === "people" ? `${people.length} ${people.length === 1 ? "person" : "people"}` : ACCESS_NAME[choice];
  if (!mayOf(agent).access || agent.archived === true) return <V>{choice === "me" ? "Only its owner" : shown}</V>;
  return (
    <QuietPick<AccessChoice>
      label="Who may start it"
      value={choice}
      items={(["me", "everyone", "people"] as const).map((one) => ({ value: one, label: ACCESS_NAME[one] }))}
      onChange={(next) => {
        if (next === "people") go(href.agentSection(agent.id, "access"));
        else void store.act(async (w) => store.agentSaid(await store.client.agent.patch(w, agent.id, { access: accessOf(next, []) })));
      }}
      trigger={<span className="truncate">{shown}</span>}
    />
  );
}

export function AgentProps({ agent, detail, week }: { agent: Agent; detail: AgentDetail | null; week: ReturnType<typeof weekOf> | null }): ReactNode {
  const { state } = useApp();
  const now = useNow(false);
  const here = presence(agent, now);
  const machine = state.machines.find((one) => one.id === agent.machineId);
  const runtime = machine?.harnesses.find((one) => one.id === agent.harness)?.name ?? agent.harness;
  const mode = FOLDER_MODES.find((one) => one.value === (agent.mode ?? "in_place"))?.name ?? "";
  return (
    <section aria-label="Properties" className="flex flex-col">
      <h2 className={`${SMALL_HEADING} mb-1`}>Properties</h2>
      <PropRow name="Status"><V>{[here.word, here.load].filter(Boolean).join(" · ")}</V></PropRow>
      {detail !== null && (
        <>
          <PropRow name="Machine"><V>{machine === undefined ? <span className="text-muted">Unknown</span> : <Link to={href.machine(machine.id)}>{machine.name}</Link>}</V></PropRow>
          <PropRow name="Runtime"><V>{runtime === "" ? "None" : runtime}</V></PropRow>
          {detail.model !== undefined && <PropRow name="Model"><Pick agent={detail} field="model" /></PropRow>}
          {detail.effort !== undefined && <PropRow name="Effort"><Pick agent={detail} field="effort" /></PropRow>}
          <PropRow name="Folder" title={detail.cwd}><V><span className="truncate">{shortFolder(detail.cwd)}</span></V></PropRow>
          <PropRow name="Works in"><V>{mode}</V></PropRow>
          <PropRow name="Access"><Who agent={detail} /></PropRow>
        </>
      )}
      {agent.owner !== undefined && <PropRow name="Owner"><V>{agent.owner.name || "Somebody"}</V></PropRow>}
      {week !== null && (
        <>
          <PropRow name="Runs (7d)"><V>{weekWords(week)}</V></PropRow>
          <PropRow name="Tokens (7d)"><V>{tokenWords(week.tokens, week.exact)}</V></PropRow>
        </>
      )}
    </section>
  );
}
