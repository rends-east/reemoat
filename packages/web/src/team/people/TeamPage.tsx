import type { ReactNode } from "react";
import { Squads } from "../squads/Squads";
import { SETTINGS_HEADING, SETTINGS_SECTION } from "../../ui/bits";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { rightsOf } from "../roles";
import { PageHeader } from "../shell/PageHeader";
import { Agents } from "./Agents";
import { Invitations, ShareLink } from "./Invites";
import { Machines } from "./Machines";
import { Members } from "./Members";

export function Section({ title, first = false, children }: { title: string; first?: boolean; children: ReactNode }): ReactNode {
  return (
    <section aria-label={title} className={first ? "" : SETTINGS_SECTION}>
      <h2 className={`${SETTINGS_HEADING} mb-2`}>{title}</h2>
      {children}
    </section>
  );
}

export function TeamPage({ person }: { person?: string | null }): ReactNode {
  const { state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  return (
    <>
      <PageHeader title="Team" />
      <PageBody>
        <Members chosen={person ?? null} />
        {rights.people && <Invitations />}
        {rights.people && <ShareLink />}
        {rights.write && <Machines />}
        <Agents />
        {rights.write && <Squads />}
      </PageBody>
    </>
  );
}
