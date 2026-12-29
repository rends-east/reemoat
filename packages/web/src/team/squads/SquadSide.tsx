import { FaceStack, Inline, QuietPick, SideSections, Text } from "@reemoat/ui";
import type { ReactNode } from "react";
import { AgentAvatar } from "../agents/Avatar";
import { useApp } from "../context";
import { ago, day, PersonAvatar } from "../parts";
import { Fold } from "../task/Fold";
import { PropRow } from "../task/PropRow";
import { agentChoices, personName } from "./parts";
import type { Squad } from "./types";
import { membersWords } from "./words";

/** What stands beside a squad; the leader is changed here. */
export function SquadSide({ squad, writes, onLeader }: { squad: Squad; writes: boolean; onLeader: (agentId: string) => void }): ReactNode {
  const { state } = useApp();
  const leader = state.agents.find((one) => one.id === squad.leaderId);
  const person = (id: string): string => personName(state.members.find((one) => one.userId === id));
  const shown = (
    <Inline gap="xs" wrap={false}>
      <AgentAvatar agent={leader} size={20} />
      <span className="min-w-0 truncate">{leader?.name ?? "An archived agent"}</span>
    </Inline>
  );
  return (
    <SideSections>
      <Fold id="squad" title="Properties">
        <PropRow name="Leader">
          {writes ? <QuietPick label="Leader" search items={agentChoices(state.agents)} value={leader === undefined ? null : squad.leaderId} onChange={onLeader} trigger={shown} /> : shown}
        </PropRow>
        <PropRow name="Members">
          <Inline gap="xs" wrap={false}>
            <FaceStack>
              {squad.members.slice(0, 3).map((one) =>
                one.type === "agent" ? <AgentAvatar key={one.id} agent={state.agents.find((each) => each.id === one.id)} size={20} /> : <PersonAvatar key={one.id} id={one.id} name={person(one.id)} size={20} />,
              )}
            </FaceStack>
            <Text>{membersWords(squad.members.length)}</Text>
          </Inline>
        </PropRow>
        <PropRow name="Visibility"><Text>Workspace</Text></PropRow>
        <PropRow name="Created by"><Text>{person(squad.createdBy)}</Text></PropRow>
        <PropRow name="Created"><Text>{day(squad.createdAt)}</Text></PropRow>
        <PropRow name="Updated"><Text>{ago(squad.updatedAt)}</Text></PropRow>
      </Fold>
    </SideSections>
  );
}
