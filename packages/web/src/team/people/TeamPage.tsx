import type { ReactNode } from "react";
import { Squads } from "../squads/Squads";
import { LINK, SETTINGS_HEADING, SETTINGS_SECTION } from "../../ui/bits";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { rightsOf } from "../roles";
import { href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { Agents } from "./Agents";
import { Machines } from "./Machines";
import { MemberRow } from "./Members";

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
        <Section title={`Members · ${state.members.length}`} first>
          <ul className="divide-y divide-edge rounded-lg border border-edge">
            {state.members.map((member) => (
              <MemberRow key={member.userId} member={member} chosen={member.userId === person} />
            ))}
          </ul>
          {rights.people && (
            <p className="mt-2 text-sm">
              <a href={href.setting("members")} className={LINK}>Manage members</a>
            </p>
          )}
        </Section>
        {rights.write && <Machines />}
        <Agents />
        {rights.write && <Squads />}
      </PageBody>
    </>
  );
}
