import type { ReactNode } from "react";
import { SquadsPage } from "../squads/Squads";
import { Section as KitSection } from "@reemoat/ui";
import { SECTION } from "../parts";
import { AgentsPage } from "./Agents";
import { MembersPage } from "./Members";

export function Section({ title, first = false, children }: { title: string; first?: boolean; children: ReactNode }): ReactNode {
  return (
    <div className={first ? "" : SECTION}>
      <KitSection title={title}>{children}</KitSection>
    </div>
  );
}

export function TeamPage({ page, person }: { page: "agents" | "people" | "squads"; person?: string | null }): ReactNode {
  if (page === "people") return <MembersPage person={person ?? null} />;
  if (page === "squads") return <SquadsPage />;
  return <AgentsPage />;
}
