import { Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, FIELD, Icon } from "../../ui/bits";
import { useApp } from "../context";
import { InviteDialog, PendingInvitations, ShareLink, useInvitations } from "../people/Invites";
import { MemberRow } from "../people/Members";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { Segments, SettingsBody, SettingsCard, SettingsGroup, ViewOnly } from "./kit";

type Tab = "all" | "members" | "guests" | "invitations" | "links";

export function MembersPage({ tab }: { tab: string | null }): ReactNode {
  const { state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  const [query, setQuery] = useState("");
  const [inviting, setInviting] = useState(false);
  const invitations = useInvitations(rights.people);
  const tabs: Tab[] = ["all", "members", "guests", ...(rights.people ? (["invitations", "links"] as const) : [])];
  const shown = tabs.find((one) => one === tab) ?? "all";
  const guests = state.members.filter((one) => one.role === "guest").length;
  const needle = query.trim().toLowerCase();
  const people = state.members.filter(
    (one) => (shown === "all" || (shown === "guests") === (one.role === "guest")) && `${one.name} ${one.email ?? ""}`.toLowerCase().includes(needle),
  );
  const count: Record<Tab, number | undefined> = { all: state.members.length, members: state.members.length - guests, guests, invitations: invitations.list.length, links: undefined };
  const names: Record<Tab, string> = { all: "All", members: "Members", guests: "Guests", invitations: "Pending invitations", links: "Share links" };
  const listed = shown === "all" || shown === "members" || shown === "guests";
  return (
    <SettingsBody
      title="Members"
      wide
      actions={
        rights.people && (
          <Button size="sm" tone="primary" onClick={() => setInviting(true)}>
            <Icon as={Plus} size={14} />
            Invite member
          </Button>
        )
      }
    >
      {!rights.settings && <ViewOnly />}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segments<Tab>
          label="Members"
          items={tabs.map((value) => ({ value, label: names[value], ...(count[value] !== undefined && { count: count[value] }) }))}
          value={shown}
          onChange={(next) => go(href.setting("members", next === "all" ? undefined : next))}
        />
        {listed && <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search name or email" placeholder="Search name or email" className={`ml-auto w-full sm:w-64 ${FIELD}`} />}
      </div>
      {listed &&
        (people.length === 0 ? (
          <p className="py-4 text-sm text-muted">{needle === "" ? "No members found." : "No members match this search."}</p>
        ) : (
          <SettingsGroup>
            <SettingsCard>
              <ul className="divide-y divide-edge">
                {people.map((member) => (
                  <MemberRow key={member.userId} member={member} manage />
                ))}
              </ul>
            </SettingsCard>
          </SettingsGroup>
        ))}
      {shown === "invitations" && <PendingInvitations list={invitations.list} onChanged={invitations.load} />}
      {shown === "links" && <ShareLink />}
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
    </SettingsBody>
  );
}
