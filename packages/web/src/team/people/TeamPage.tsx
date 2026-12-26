import type { ReactNode } from "react";
import { SquadsPage } from "../squads/Squads";
import { HEADING, SECTION } from "../parts";
import { AgentsPage } from "./Agents";
import { MembersPage } from "./Members";

export function Section({ title, first = false, children }: { title: string; first?: boolean; children: ReactNode }): ReactNode {
  return (
    <section aria-label={title} className={first ? "" : SECTION}>
      <h2 className={`${HEADING} mb-2`}>{title}</h2>
      {children}
    </section>
  );
}

export function TeamPage({ page, person }: { page: "agents" | "people" | "squads"; person?: string | null }): ReactNode {
  if (page === "people") return <MembersPage person={person ?? null} />;
  if (page === "squads") return <SquadsPage />;
  return <AgentsPage />;
}
