import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { FormGroup, FormRow, QuietPick } from "@reemoat/ui";
import { Button, Empty, Skeleton } from "../../ui/bits";
import { useApp } from "../context";
import { go, href } from "../route";
import { Changes } from "../skills/Changes";
import { acceptedVersion, changes, refusalWords, waitsAcceptance } from "../skills/model";
import type { SkillFull, SkillLink, SkillSnapshot } from "../skills/types";
import type { AgentDetail } from "../types";
import { Accept, LinkRow } from "./Links";
import { mayOf } from "./model";

export function SkillsTab({ agent }: { agent: AgentDetail }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const manages = mayOf(agent).edit && agent.archived !== true;
  const mine = agent.owner?.id === state.me?.id;
  const [links, setLinks] = useState<SkillLink[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<SkillLink | null>(null);
  const [busy, setBusy] = useState(false);

  const failed = (cause: unknown): void => {
    if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
    else setError(refusalWords(cause));
  };
  const load = (): Promise<void> => store.client.skills.links(w, agent.id).then(setLinks, failed);
  useEffect(() => void load(), [store, w, agent.id, state.extensionTick, state.skillTick]);

  const change = async (work: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (cause) {
      failed(cause);
    }
    await load();
    setBusy(false);
  };

  const spare = (state.skills ?? []).filter((skill) => links?.every((link) => link.skillId !== skill.id));

  return (
    <div>
      <FormGroup note={`A skill is used by this agent only once the owner of its machine has accepted what it says. ${mine ? "That is you." : "What you give or change waits for them."}`}>
        {error !== null && <FormRow label={<span className="text-danger">{error}</span>} />}
        {links === null ? (
          error === null ? <Skeleton rows={3} /> : <Empty failed action={<Button size="sm" onClick={() => (setError(null), void load())}>Retry</Button>}>The skills did not load.</Empty>
        ) : (
          <>
            {links.length === 0 && <FormRow label={<span className="text-muted">This agent is given no skills.</span>} />}
            {links.map((link) => (
              <LinkRow
                key={link.skillId}
                name={link.name}
                to={link.restricted === true ? undefined : href.skill(link.skillId)}
                state={link.state}
                mine={mine}
                note={link.restricted === true ? "Restricted: you may not see it" : undefined}
                review={mine && waitsAcceptance(link) && link.restricted !== true ? () => setAccepting(link) : undefined}
                toggle={manages ? { on: link.enabled, disabled: busy || (!link.enabled && link.restricted === true), locked: !link.enabled && link.restricted === true ? "Restricted: you may not see it" : undefined, change: () => void change(() => store.client.skills.enable(w, agent.id, link.skillId, !link.enabled)) } : undefined}
                acts={manages ? [{ label: "Take off", danger: true, ask: { title: "Take it off this agent?", confirm: "Take off" }, onPick: () => void change(() => store.client.skills.take(w, agent.id, link.skillId)) }] : []}
              />
            ))}
            {manages && spare.length > 0 && (
              <FormRow label="Give a skill">
                <QuietPick look="words" align="right" label="Give a skill" several items={spare.map((one) => ({ value: one.id, label: one.name }))} value={null} onChange={(value) => void change(() => store.client.skills.give(w, agent.id, [value]))} trigger={<span>Choose</span>} />
              </FormRow>
            )}
            {manages && spare.length === 0 && <FormRow kind="act" label="There is no other skill to give: Skills" onPress={() => go(href.page("team", "skills"))} />}
          </>
        )}
      </FormGroup>
      {accepting !== null && <AcceptSkill agent={agent} link={accepting} onClose={() => (setAccepting(null), void load())} />}
    </div>
  );
}

interface Shown {
  skill: SkillFull;
  before: SkillSnapshot | null;
}

function AcceptSkill({ agent, link, onClose }: { agent: AgentDetail; link: SkillLink; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const api = store.client.skills;
  return (
    <Accept<Shown>
      name={link.name}
      read={async () => {
        const now = (await api.links(w, agent.id)).find((one) => one.skillId === link.skillId);
        const skill = await api.get(w, link.skillId);
        const n = now?.accepted == null ? null : acceptedVersion(await api.versions(w, link.skillId), now.accepted);
        return { skill, before: n === null ? null : await api.version(w, link.skillId, n) };
      }}
      show={({ skill, before }) => ({
        ok: true,
        body: (
          <>
            <p className="mb-3 text-sm">
              {before === null ? `${agent.name}, on your machine, will read all of this.` : `This is what changed since you accepted it. ${agent.name} will read the new version.`}
            </p>
            <Changes changes={changes(before, skill)} first={before === null} />
          </>
        ),
      })}
      accept={({ skill }) => api.accept(w, agent.id, link.skillId, skill.content)}
      refusal={refusalWords}
      onClose={onClose}
    />
  );
}
