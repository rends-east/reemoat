import { UserMinus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Badge, Button, Dropdown } from "../../ui/bits";
import type { MenuItem } from "../../ui/kit/menuModel";
import { RowActions } from "../../ui/kit/RowActions";
import { useApp } from "../context";
import { Table, type Column } from "../../ui/kit/Table";
import { Modal, PageBody, PersonAvatar, ProjectChecks, ROLE_NAME } from "../parts";
import { memberActions, rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { ConfirmAct } from "../settings/kit";
import type { Member, Role } from "../types";

export function MemberRow({ member, chosen: opened = false, manage = false }: { member: Member; chosen?: boolean; manage?: boolean }): ReactNode {
  const row = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    if (opened) row.current?.scrollIntoView({ block: "center" });
  }, [opened]);
  const { store, state } = useApp();
  const me = state.me?.id ?? "";
  const actions = manage ? memberActions(state.workspace?.role ?? "guest", me, member) : { roles: [], remove: false, projects: false };
  const [armed, setArmed] = useState(false);
  /** Choosing projects: for a member becoming a guest, or a guest's own list. */
  const [placing, setPlacing] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const name = member.name || member.email || "Somebody";
  const theirs = state.projects.filter((project) => member.projects?.includes(project.id));

  const after = (done: boolean): void => {
    if (done) void store.refreshPeople();
  };
  const choose = (role: Role): void => {
    if (role === member.role) return;
    if (role === "guest") return place();
    void store.act((w) => store.client.changeMember(w, member.userId, role)).then(after);
  };
  const place = (): void => {
    setChosen(member.projects ?? []);
    setPlacing(true);
  };
  const save = (): void => {
    setPlacing(false);
    void store
      .act((w) => (member.role === "guest" ? store.client.setGuestProjects(w, member.userId, chosen) : store.client.changeMember(w, member.userId, "guest", chosen)))
      .then(after);
  };

  return (
    <li ref={row} aria-current={opened ? "true" : undefined} className={`group/row relative flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 ${actions.remove || actions.projects ? "pr-14" : ""} ${opened ? "bg-raised" : "hover:bg-raised/60 focus-within:bg-raised/60"}`}>
      <PersonAvatar name={name} size={32} />
      <span className="min-w-0 flex-1 basis-36">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm font-medium">{name}</span>
          {member.userId === me && <Badge>You</Badge>}
        </span>
        <span className="block truncate text-xs text-muted">{member.email ?? "No address"}</span>
        {member.role === "guest" && theirs.length > 0 && <span className="block truncate text-2xs text-faint">{theirs.map((one) => one.name).join(", ")}</span>}
      </span>
      <span className="ml-auto flex flex-wrap items-center gap-1">
        {actions.roles.length > 0 ? (
          <Dropdown<Role>
            variant="chip"
            label={`Role of ${name}`}
            align="right"
            items={actions.roles.map((role) => ({ value: role, label: ROLE_NAME[role] }))}
            value={member.role}
            onChange={choose}
            trigger={<span className="text-xs">{ROLE_NAME[member.role]}</span>}
          />
        ) : (
          <span className="px-2 text-xs text-muted">{ROLE_NAME[member.role]}</span>
        )}
      </span>
      {(actions.projects || actions.remove) && (
        <RowActions
          label={`Actions for ${name}`}
          items={[
            ...(actions.projects ? ([{ kind: "act", label: "Projects…", onPick: place }] satisfies MenuItem[]) : []),
            ...(actions.remove ? ([{ kind: "line" }, { kind: "act", label: "Remove…", danger: true, onPick: () => setArmed(true) }] satisfies MenuItem[]) : []),
          ]}
        />
      )}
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
              <Button size="sm" onClick={() => setPlacing(false)}>Cancel</Button>
              <Button size="sm" tone="primary" disabled={chosen.length === 0} onClick={save}>Save</Button>
            </>
          }
        >
          {member.role !== "guest" && <p className="mb-3 text-sm">A guest only reads the projects named here. Their agents are archived and their runs stopped.</p>}
          <ProjectChecks projects={state.projects} chosen={chosen} onChange={setChosen} />
        </Modal>
      )}
    </li>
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
          <span className="block min-w-0">
            <span className="flex items-center gap-3">
              <span className="truncate text-sm font-medium">{member.name || member.email || "Somebody"}</span>
              {member.userId === me && <Badge>You</Badge>}
            </span>
            {dropped.includes("mail") && <span className="block truncate text-xs font-normal text-muted">{member.email ?? "No address"}</span>}
            {projects !== null && dropped.includes("projects") && <span className="block truncate text-xs font-normal text-faint">{projects}</span>}
          </span>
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
        {rights.people && <Button size="sm" tone="ghost" onClick={() => go(href.setting("members"))}>Manage members</Button>}
      </PageHeader>
      <PageBody wide>
        <div ref={body}>
          <Table label="Members" columns={columns} rows={state.members} rowKey={(member) => member.userId} lead={(member) => <PersonAvatar name={member.name || member.email || "Somebody"} size={28} />} href={() => null} current={(member) => member.userId === person} />
        </div>
      </PageBody>
    </>
  );
}
