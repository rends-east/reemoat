import { Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Blocks, Button, Empty, Inline, SearchInput, Tabs } from "@reemoat/ui";
import { useApp } from "../context";
import { InviteDialog, PendingInvitations, ShareLink, useInvitations, useShareLink } from "../people/Invites";
import { MemberRow } from "../people/Members";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { SaveMark, SettingsBody, SettingsCard, useSaveMark, ViewOnly } from "./kit";

type Tab = "all" | "members" | "guests" | "invitations" | "links";

export function MembersPage({ tab }: { tab: string | null }): ReactNode {
  const { state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  const [query, setQuery] = useState("");
  const [inviting, setInviting] = useState(false);
  const invitations = useInvitations(rights.people);
  const shared = useShareLink(rights.people);
  const [mark, report] = useSaveMark();
  const tabs: Tab[] = ["all", "members", "guests", ...(rights.people ? (["invitations", "links"] as const) : [])];
  const shown = tabs.find((one) => one === tab) ?? "all";
  const guests = state.members.filter((one) => one.role === "guest").length;
  const needle = query.trim().toLowerCase();
  const people = state.members.filter(
    (one) => (shown === "all" || (shown === "guests") === (one.role === "guest")) && `${one.name} ${one.email ?? ""}`.toLowerCase().includes(needle),
  );
  const count: Record<Tab, number | undefined> = { all: state.members.length, members: state.members.length - guests, guests, invitations: invitations.list.filter((one) => one.expired !== true).length, links: shared.link === null ? 0 : 1 };
  const names: Record<Tab, string> = { all: "All", members: "Members", guests: "Guests", invitations: "Pending invitations", links: "Share link" };
  const listed = shown === "all" || shown === "members" || shown === "guests";
  return (
    <SettingsBody
      title="Members"
      wide
      actions={
        rights.people && (
          <Inline gap="s">
            <SaveMark {...mark} />
            <Button size="sm" kind="primary" icon={Plus} onClick={() => setInviting(true)}>Invite member</Button>
          </Inline>
        )
      }
    >
      {!rights.settings && <ViewOnly />}
      <div data-head-tabs=""><Blocks>
        <Tabs<Tab>
          label="Members"
          items={tabs.map((value) => ({ value, label: names[value], ...(count[value] !== undefined && { count: count[value] }) }))}
          value={shown}
          onChange={(next) => go(href.setting("members", next === "all" ? undefined : next))}
          end={
            listed && (
              <div className="w-full sm:w-64">
                <SearchInput label="Search name or email" value={query} onChange={setQuery} placeholder="Search name or email" />
              </div>
            )
          }
        />
      {listed &&
        (people.length === 0 ? (
          <Empty {...(needle !== "" && { action: <Button size="sm" kind="quiet" flush="start" onClick={() => setQuery("")}>Clear the search</Button> })}>{needle !== "" ? "Nothing matches…" : shown === "guests" ? "No guests yet…" : "No members yet…"}</Empty>
        ) : (
          <SettingsCard>
              <>
                {people.map((member) => (
                  <MemberRow key={member.userId} member={member} manage report={report} />
                ))}
              </>
          </SettingsCard>
        ))}
      {shown === "invitations" && <PendingInvitations list={invitations.list} onChanged={invitations.load} />}
      {shown === "links" && <ShareLink held={shared} />}
      </Blocks></div>
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
    </SettingsBody>
  );
}
