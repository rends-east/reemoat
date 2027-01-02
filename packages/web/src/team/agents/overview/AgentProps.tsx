import { type ReactNode } from "react";
import { Link, Properties, Stack, Text } from "@reemoat/ui";
import { QuietPick } from "../../../ui/kit/QuietPick";
import { useApp } from "../../context";
import { go, href } from "../../route";
import { PropRow } from "../../task/PropRow";
import type { Agent, AgentDetail } from "../../types";
import { EFFORTS, FOLDER_MODES, useModels } from "../AgentFields";
import { accessChoice, accessOf, mayOf, presence, type AccessChoice } from "../model";
import { useNow } from "../../hooks";
import { choicesFor } from "../AccessPick";
import { shortFolder, tokenWords, weekWords, type weekOf } from "./model";

const ACCESS_NAME: Record<AccessChoice, string> = { me: "Only me", everyone: "Everyone here", people: "People I pick" };

const cap = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

function Pick({ agent, field }: { agent: AgentDetail; field: "model" | "effort" }): ReactNode {
  const { store } = useApp();
  const models = useModels(agent.machineId, agent.harness);
  const may = mayOf(agent).edit && agent.archived !== true;
  const current = agent[field] ?? "";
  const listed = field === "model" ? (models ?? []).map((one) => ({ value: one.id, label: one.name })) : EFFORTS.map((one) => ({ value: one, label: cap(one) }));
  const known = current === "" || listed.some((one) => one.value === current);
  const shown = current === "" ? "Default" : (listed.find((one) => one.value === current)?.label ?? (field === "effort" ? cap(current) : current));
  const write = (next: string): void => void store.act(async (w) => store.agentSaid(await store.client.agent.patch(w, agent.id, { [field]: next === "" ? null : next })));
  if (!may || (field === "model" && models === null)) return <span className="truncate" title={shown}>{shown}</span>;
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
  const { store, state } = useApp();
  const { choice, people } = accessChoice(agent.access);
  const choices = choicesFor(state.machines.find((one) => one.id === agent.machineId));
  const named = (one: AccessChoice): string => (one === "everyone" && mayOf(agent).access ? (choices.find((each) => each.value === one)?.name ?? ACCESS_NAME[one]) : ACCESS_NAME[one]);
  const shown = choice === "people" ? `${people.length} ${people.length === 1 ? "person" : "people"}` : named(choice);
  if (!mayOf(agent).access || agent.archived === true) return <>{choice === "me" ? "Only its owner" : shown}</>;
  return (
    <QuietPick<AccessChoice>
      label="Who may start it"
      value={choice}
      items={(["me", "everyone", "people"] as const).map((one) => ({ value: one, label: named(one) }))}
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
    <section aria-label="Properties">
      <Stack gap="2xs">
      <Text role="caption" tone="faint" weight={600} as="h2">Properties</Text>
      <Properties>
      <PropRow name="Status">{[here.word, here.load].filter(Boolean).join(" · ")}</PropRow>
      {detail !== null && (
        <>
          <PropRow name="Machine">{machine === undefined ? <Text tone="muted">Unknown</Text> : <Link href={href.machine(machine.id)}>{machine.name}</Link>}</PropRow>
          <PropRow name="Runtime">{runtime === "" ? "None" : runtime}</PropRow>
          {detail.model !== undefined && <PropRow name="Model"><Pick agent={detail} field="model" /></PropRow>}
          {detail.effort !== undefined && <PropRow name="Effort"><Pick agent={detail} field="effort" /></PropRow>}
          {!detail.cwd ? (
            detail.ownFolder !== true && mayOf(detail).secrets && <PropRow name="Folder">One for each task</PropRow>
          ) : (
            <>
              <PropRow name="Folder" title={detail.cwd}><span className="truncate">{shortFolder(detail.cwd)}</span></PropRow>
              <PropRow name="Works in">{mode}</PropRow>
            </>
          )}
          <PropRow name="Access"><Who agent={detail} /></PropRow>
        </>
      )}
      {agent.owner !== undefined && <PropRow name="Owner">{agent.owner.name || "Somebody"}</PropRow>}
      {week !== null && (
        <>
          <PropRow name="Runs (7d)">{weekWords(week)}</PropRow>
          <PropRow name="Tokens (7d)">{tokenWords(week.tokens, week.exact)}</PropRow>
        </>
      )}
      </Properties>
      </Stack>
    </section>
  );
}
