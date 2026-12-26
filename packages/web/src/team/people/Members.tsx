import { UserMinus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Badge, Button, DangerButton, Dropdown, TwoStep } from "../../ui/bits";
import { useApp } from "../context";
import { Modal, PersonAvatar, ProjectChecks, ROLE_NAME } from "../parts";
import { memberActions } from "../roles";
import type { Member, Role } from "../types";
import { Section } from "./TeamPage";

export function Members({ chosen }: { chosen: string | null }): ReactNode {
  const { state } = useApp();
  return (
    <Section title={`Members · ${state.members.length}`} first>
      <ul className="divide-y divide-edge rounded-lg border border-edge">
        {state.members.map((member) => (
          <Row key={member.userId} member={member} chosen={member.userId === chosen} />
        ))}
      </ul>
    </Section>
  );
}

function Row({ member, chosen: opened }: { member: Member; chosen: boolean }): ReactNode {
  const row = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    if (opened) row.current?.scrollIntoView({ block: "center" });
  }, [opened]);
  const { store, state } = useApp();
  const me = state.me?.id ?? "";
  const actions = memberActions(state.workspace?.role ?? "guest", me, member);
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
    <li ref={row} aria-current={opened ? "true" : undefined} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 ${opened ? "bg-raised" : ""}`}>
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
        {actions.projects && <Button size="sm" tone="ghost" onClick={place}>Projects</Button>}
        {actions.remove && (
          <TwoStep
            armed={armed}
            onArm={setArmed}
            question={`Remove ${name}? Their agents are archived and their runs stopped.`}
            act={{ label: "Remove", danger: true, icon: UserMinus }}
            onAct={() => store.act((w) => store.client.removeMember(w, member.userId)).then(after)}
            rest={
              <DangerButton icon={UserMinus} size="sm" ariaLabel={`Remove ${name}`} onClick={() => setArmed(true)}>
                Remove
              </DangerButton>
            }
          />
        )}
      </span>
      {placing && (
        <Modal
          title={member.role === "guest" ? `Projects of ${name}` : `Make ${name} a guest`}
          onClose={() => setPlacing(false)}
          footer={
            <>
              <Button onClick={() => setPlacing(false)}>Cancel</Button>
              <Button tone="primary" disabled={chosen.length === 0} onClick={save}>Save</Button>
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
