import type { ReactNode } from "react";
import { Button } from "../../ui/bits";
import { SquadMark } from "../board/Assign";
import { useApp } from "../context";
import { Section } from "../people/TeamPage";
import { go, href } from "../route";

export const newSquad = (): void => go(href.page("team", "squads/new"));

export function Squads(): ReactNode {
  const { state } = useApp();
  const name = (id: string): string => state.agents.find((one) => one.id === id)?.name ?? "an agent";
  return (
    <Section title={`Squads · ${state.squads.length}`}>
      {state.squads.length === 0 ? (
        <p className="text-sm text-muted">No squads yet. A squad is a leader and the agents it hands work to.</p>
      ) : (
        <ul className="divide-y divide-edge rounded-lg border border-edge">
          {state.squads.map((squad) => (
            <li key={squad.id}>
              <a href={href.squad(squad.id)} className="tap flex items-center gap-3 px-3 py-2 hover:bg-raised">
                <SquadMark size={20} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{squad.name}</span>
                  <span className="block truncate text-xs text-muted">{squad.description || `Led by ${name(squad.leaderId)}`}</span>
                </span>
                <span className="shrink-0 text-2xs text-faint">{squad.members.length === 1 ? "1 member" : `${squad.members.length} members`}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      <Button size="sm" className="mt-2" onClick={newSquad}>New squad</Button>
    </Section>
  );
}
