import { X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Dropdown, Empty, Skeleton, TwoStep } from "../../ui/bits";
import { useApp } from "../context";
import { href } from "../route";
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
  const [armed, setArmed] = useState<string | null>(null);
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
      <p className="mb-3 text-xs text-muted">
        A skill is used by this agent only once the owner of its machine has accepted what it says. {mine ? "That is you." : "What you give or change waits for them."}
      </p>
      {error !== null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
      {links === null ? (
        error === null ? <Skeleton rows={3} /> : <Empty failed action={<Button size="sm" onClick={() => (setError(null), void load())}>Retry</Button>}>The skills did not load.</Empty>
      ) : links.length === 0 ? (
        <Empty>This agent is given no skills.</Empty>
      ) : (
        <ul className="divide-y divide-edge rounded-lg border border-edge">
          {links.map((link) => (
            <LinkRow
              key={link.skillId}
              name={link.name}
              to={link.restricted === true ? undefined : href.skill(link.skillId)}
              state={link.state}
              mine={mine}
              note={link.restricted === true ? "Restricted: you may not see it" : undefined}
              review={mine && waitsAcceptance(link) && link.restricted !== true ? () => setAccepting(link) : undefined}
              toggle={manages ? { on: link.enabled, disabled: busy || (!link.enabled && link.restricted === true), change: () => void change(() => store.client.skills.enable(w, agent.id, link.skillId, !link.enabled)) } : undefined}
            >
              {manages && (
                <TwoStep
                  armed={armed === link.skillId}
                  onArm={(next) => setArmed(next ? link.skillId : null)}
                  question="Take it off this agent?"
                  act={{ label: "Take off", danger: true, icon: X }}
                  onAct={() => void change(() => store.client.skills.take(w, agent.id, link.skillId))}
                  rest={<Button size="sm" tone="ghost" ariaLabel={`Take off ${link.name}`} onClick={() => setArmed(link.skillId)}>Take off</Button>}
                />
              )}
            </LinkRow>
          ))}
        </ul>
      )}
      {manages && links !== null && (
        <div className="mt-3">
          {spare.length === 0 ? (
            <p className="text-xs text-muted">
              There is no other skill to give. <a href={href.page("team", "skills")} className="underline underline-offset-2">Skills</a>
            </p>
          ) : (
            <Dropdown
              variant="chip"
              label="Give a skill"
              items={spare.map((one) => ({ value: one.id, label: one.name }))}
              value={null}
              onChange={(value) => void change(() => store.client.skills.give(w, agent.id, [value]))}
              trigger={<span className="text-xs font-medium">Give a skill</span>}
            />
          )}
        </div>
      )}
      {accepting !== null && <AcceptSkill agent={agent} link={accepting} onClose={() => (setAccepting(null), void load())} />}
    </div>
  );
}

interface Shown {
  skill: SkillFull;
  /** The accepted reading, or null where there is none and all of it is new. */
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
