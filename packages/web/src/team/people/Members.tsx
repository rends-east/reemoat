import { UserMinus } from "lucide-react";
import { Badge, Button, Inline, ListRow, RowActions, Stack, Text } from "@reemoat/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Dropdown } from "../../ui/bits";
import type { MenuItem } from "../../ui/kit/menuModel";
import { useApp } from "../context";
import { Table, type Column } from "../../ui/kit/Table";
import { day, Modal, PageBody, PersonAvatar, ProjectChecks, ROLE_NAME } from "../parts";
import { memberActions, rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { ConfirmAct, useAct, useServer, type Report } from "../settings/kit";
import type { Member, Role } from "../types";
import { useOrderedProjects } from "../projects/FolderTree";

export function MemberRow({ member, chosen: opened = false, manage = false, report = () => {} }: { member: Member; chosen?: boolean; manage?: boolean; report?: Report }): ReactNode {
  const row = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    if (opened) row.current?.scrollIntoView({ block: "center" });
  }, [opened]);
  const { store, state } = useApp();
  const ordered = useOrderedProjects();
  const me = state.me?.id ?? "";
  const actions = manage ? memberActions(state.workspace?.role ?? "guest", me, member) : { roles: [], remove: false, projects: false };
  const [armed, setArmed] = useState(false);
  /** Choosing projects: for a member becoming a guest, or a guest's own list. */
  const [placing, setPlacing] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const name = member.name || member.email || "Somebody";
  const theirs = state.projects.filter((project) => member.projects?.includes(project.id));
  const server = useServer();
  const [fault, act] = useAct(report);

  const after = (done: boolean): void => {
    if (done) void store.refreshPeople();
  };
  const changed = (work: (w: string) => Promise<unknown>): void => void act(() => server(() => work(state.workspace?.id ?? ""))).then(after);
  const choose = (role: Role): void => {
    if (role === member.role) return;
    if (role === "guest") return place();
    changed((w) => store.client.changeMember(w, member.userId, role));
  };
  const place = (): void => {
    setChosen(member.projects ?? []);
    setPlacing(true);
  };
  const save = (): void => {
    setPlacing(false);
    changed((w) => (member.role === "guest" ? store.client.setGuestProjects(w, member.userId, chosen) : store.client.changeMember(w, member.userId, "guest", chosen)));
  };

  const menu =
    actions.projects || actions.remove ? (
      <RowActions
        label={`Actions for ${name}`}
        items={[
          ...(actions.projects ? ([{ kind: "act", label: "Projects…", onPick: place }] satisfies MenuItem[]) : []),
          ...(actions.remove ? ([{ kind: "line" }, { kind: "act", label: "Remove…", danger: true, onPick: () => setArmed(true) }] satisfies MenuItem[]) : []),
        ]}
      />
    ) : undefined;
  return (
    <>
      <span ref={row} aria-hidden="true" className="sr-only" />
      <ListRow
        lead={<PersonAvatar name={name} size={32} />}
        title={
          <Inline gap="xs">
            <Text weight={500} truncate>{name}</Text>
            {member.userId === me && <Badge>You</Badge>}
          </Inline>
        }
        note={
          <Stack gap="none">
            <Text role="small" tone="muted" truncate>
              {[member.email ?? "No address", `Joined ${day(member.joinedAt)}`, ...(member.role === "guest" && theirs.length > 0 ? [theirs.map((one) => one.name).join(", ")] : [])].join(" · ")}
            </Text>
            {fault !== null && <Text role="small" tone="danger" wrap>{fault}</Text>}
          </Stack>
        }
        current={opened}
        menu={menu}
      >
        {actions.roles.length > 0 ? (
          <Dropdown<Role>
            variant="chip"
            label={`Role of ${name}`}
            align="right"
            items={actions.roles.map((role) => ({ value: role, label: ROLE_NAME[role] }))}
            value={member.role}
            onChange={choose}
            trigger={<Text role="small">{ROLE_NAME[member.role]}</Text>}
          />
        ) : (
          <Text role="small" tone="muted">{ROLE_NAME[member.role]}</Text>
        )}
      </ListRow>
      {armed && (
        <ConfirmAct
          title={`Remove ${name}?`}
          words="Their agents are archived and their runs stopped."
          act="Remove" icon={UserMinus}
          onAct={() => void store.act((w) => store.client.removeMember(w, member.userId)).then(after)}
          onClose={() => setArmed(false)}
        />
      )}
      {placing && (
        <Modal
          title={member.role === "guest" ? `Projects of ${name}` : `Make ${name} a guest`}
          onClose={() => setPlacing(false)}
          footer={
            <>
              <Button size="sm" kind="quiet" onClick={() => setPlacing(false)}>Cancel</Button>
              <Button size="sm" kind="finish" disabled={chosen.length === 0} onClick={save}>Save</Button>
            </>
          }
        >
          <Stack gap="s">
            {member.role !== "guest" && <Text as="p">Sees and comments in the projects named here. Their agents are archived and their runs stopped.</Text>}
            <ProjectChecks projects={ordered} chosen={chosen} onChange={setChosen} />
          </Stack>
        </Modal>
      )}
    </>
  );
}

export function MembersPage({ person }: { person: string | null }): ReactNode {
  const { state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  const me = state.me?.id ?? "";
  const body = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (person !== null) body.current?.querySelector("[aria-current=true]")?.scrollIntoView({ block: "center" });
  }, [person]);
  const projectsOf = (member: Member): string | null => {
    if (member.role !== "guest") return null;
    const names = state.projects.filter((project) => member.projects?.includes(project.id)).map((one) => one.name);
    return names.length === 0 ? null : names.join(", ");
  };
  const columns: Column<Member>[] = [
    {
      id: "member",
      name: "Member",
      cell: (member, dropped) => {
        const projects = projectsOf(member);
        return (
          <Stack gap="none">
            <Inline gap="xs">
              <Text weight={500} truncate>{member.name || member.email || "Somebody"}</Text>
              {member.userId === me && <Badge>You</Badge>}
            </Inline>
            {dropped.includes("mail") && <Text role="small" tone="muted" truncate>{member.email ?? "No address"}</Text>}
            {projects !== null && dropped.includes("projects") && <Text role="small" tone="faint" truncate>{projects}</Text>}
          </Stack>
        );
      },
    },
    { id: "mail", name: "Mail", width: "14rem", hideBelow: "md", cell: (member) => member.email ?? "No address" },
    { id: "role", name: "Role", width: "7rem", cell: (member) => ROLE_NAME[member.role] },
    { id: "projects", name: "Projects", width: "12rem", hideBelow: "lg", cell: projectsOf },
  ];
  return (
    <>
      <PageHeader title="Members">
        {rights.people && <Button size="sm" kind="quiet" onClick={() => go(href.setting("members"))}>Manage members</Button>}
      </PageHeader>
      <PageBody wide>
        <div ref={body}>
          <Table label="Members" columns={columns} rows={state.members} rowKey={(member) => member.userId} lead={(member) => <PersonAvatar name={member.name || member.email || "Somebody"} size={28} />} href={() => null} current={(member) => member.userId === person} />
        </div>
      </PageBody>
    </>
  );
}
