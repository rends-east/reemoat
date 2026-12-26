import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Button, IconButton } from "../../ui/bits";
import { Table, type Column } from "../../ui/kit/Table";
import { SquadMark } from "../board/Assign";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import type { Squad } from "./types";

export const newSquad = (): void => go(href.page("team", "squads/new"));

export const membersWords = (count: number): string => (count === 1 ? "1 member" : `${count} members`);

export function SquadsPage(): ReactNode {
  const { state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const live = state.squads.filter((one) => one.archivedAt === null);
  const columns: Column<Squad>[] = [
    {
      id: "squad",
      name: "Squad",
      cell: (squad) => <span className="truncate text-sm font-medium">{squad.name}</span>,
    },
    { id: "leader", name: "Leader", width: "10rem", cell: (squad) => state.agents.find((one) => one.id === squad.leaderId)?.name ?? null },
    { id: "members", name: "Members", width: "7rem", cell: (squad) => membersWords(squad.members.length) },
    { id: "for", name: "For", width: "16rem", hideBelow: "md", cell: (squad) => squad.description || null },
  ];
  return (
    <>
      <PageHeader title="Squads">{writes && <IconButton icon={Plus} label="New squad" size="bar" onClick={newSquad} />}</PageHeader>
      <PageBody wide>
        <Table
          label="Squads"
          columns={columns}
          rows={live}
          rowKey={(squad) => squad.id}
          lead={() => <SquadMark size={20} />}
          href={(squad) => href.squad(squad.id)}
          rowName={(squad) => squad.name}
          empty={
            <div className="px-4 py-10 text-center">
              <p className="text-sm text-muted">A squad is a leader and the agents it hands work to.</p>
              {writes && <Button size="sm" className="mt-3" onClick={newSquad}>New squad</Button>}
            </div>
          }
        />
      </PageBody>
    </>
  );
}
