import type { ReactNode } from "react";
import { Section as KitSection } from "@reemoat/ui";
import { useApp } from "../context";
import { PageBody, SECTION } from "../parts";
import { PlusMenu } from "../PlusMenu";
import { rightsOf } from "../roles";
import { href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { newTeamItems } from "../squads/actions";
import { SquadsPage, useSquadList, useSquadsTable } from "../squads/Squads";
import { AgentsEmpty, AgentsPage, useAgentsTable, useArchived } from "./Agents";
import { MembersPage } from "./Members";

export function Section({ title, to, note, first = false, children }: { title: string; to?: string; note?: string; first?: boolean; children: ReactNode }): ReactNode {
  return (
    <div className={first ? "" : SECTION}>
      <KitSection title={title} {...(to !== undefined && { to })} {...(note !== undefined && { note })}>{children}</KitSection>
    </div>
  );
}

function AllPage(): ReactNode {
  const { ui, state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const { archived, load } = useArchived();
  const agents = state.agents.filter((one) => one.archived !== true);
  const list = useSquadList();
  const squads = writes ? list.ordered(state.squads) : [];
  const { table: agentTable, dialog } = useAgentsTable(agents, "all", () => void load());
  const { table: squadTable, menus } = useSquadsTable(squads, list.display);
  return (
    <>
      <PageHeader title="Team">{writes && <PlusMenu label="New in the team" size="compact" items={newTeamItems(ui.newAgent)} />}</PageHeader>
      <PageBody wide pulls>
        {agents.length === 0 && squads.length === 0 ? (
          <AgentsEmpty agents={archived.length} first={writes} />
        ) : (
          <>
            {agents.length > 0 && (
              <Section title="Agents" to={href.page("team", "agents")} first>
                {agentTable}
              </Section>
            )}
            {squads.length > 0 && (
              <Section title="Squads" to={href.page("team", "squads")} first={agents.length === 0}>
                {squadTable}
              </Section>
            )}
          </>
        )}
        {dialog}
        {menus}
      </PageBody>
    </>
  );
}

export function TeamPage({ page, person }: { page: "all" | "agents" | "people" | "squads"; person?: string | null }): ReactNode {
  if (page === "all") return <AllPage />;
  if (page === "people") return <MembersPage person={person ?? null} />;
  if (page === "squads") return <SquadsPage />;
  return <AgentsPage />;
}
