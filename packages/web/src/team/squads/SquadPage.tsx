import { Archive, ArrowLeft, MoreHorizontal, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, DangerButton, Disclosure, Empty, FIELD, Icon, IconButton, Skeleton } from "../../ui/bits";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { QuietPick } from "../../ui/kit/QuietPick";
import { RowActions } from "../../ui/kit/RowActions";
import { VERBATIM_FIELD } from "../../ui/composing";
import { FIELD_LABEL } from "../../ui/kit/Field";
import { mayStart } from "../agents/model";
import { AREA, Choice, Labelled } from "../automation/Fields";
import { agentItems, AssigneeLabel, SquadMark } from "../board/Assign";
import { useApp } from "../context";
import { ago, AgentAvatar, Modal, PageBody, PersonAvatar, StatusMark } from "../parts";
import { Section } from "../people/TeamPage";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { Trail } from "../shell/Trail";
import type { SquadBody } from "./api";
import type { Squad, SquadAgentStatus, SquadMember } from "./types";
import { addable, AGENT_STATE_WORD, archiveWords, memberKey, ROUTING_NAME, ROUTING_WORDS } from "./words";

export const toTeam = (): void => go(href.section("team"));
export const toSquads = (): void => go(href.page("team", "squads"));

const back = <IconButton icon={ArrowLeft} label="All squads" size="bar" onClick={toSquads} />;

/** Read again on every word of a squad; a failed second read keeps what is shown. */
function useRead<T>(read: (w: string) => Promise<T>, deps: readonly unknown[]): { value: T | undefined; failed: ApiError | true | null; again(): void } {
  const { store, state } = useApp();
  const [value, setValue] = useState<T>();
  const [failed, setFailed] = useState<ApiError | true | null>(null);
  const [tries, setTries] = useState(0);
  const w = state.workspace?.id ?? "";
  useEffect(() => {
    let live = true;
    read(w).then(
      (next) => {
        if (!live) return;
        setValue(next);
        setFailed(null);
      },
      (cause) => {
        if (ApiError.isApiError(cause) && cause.status === 401) return store.signedOut();
        if (live) setFailed(ApiError.isApiError(cause) ? cause : true);
      },
    );
    return () => {
      live = false;
    };
  }, [w, tries, ...deps]);
  return { value, failed, again: () => setTries(tries + 1) };
}

export function SquadPage({ id }: { id: string }): ReactNode {
  const { store, state } = useApp();
  const squad = useRead((w) => store.client.squads.get(w, id), [id, state.squadTick]);
  if (squad.value !== undefined) return <Opened squad={squad.value} reload={squad.again} />;
  const gone = squad.failed !== null && squad.failed !== true && squad.failed.status === 404;
  return (
    <>
      <PageHeader title={<Trail parent="Squads" to={href.page("team", "squads")} />} back={back} />
      <PageBody>
        {squad.failed === null ? (
          <Skeleton rows={5} />
        ) : gone ? (
          <Empty action={<Button size="sm" onClick={toSquads}>All squads</Button>}>This squad does not exist, or you may not see it.</Empty>
        ) : (
          <Empty failed action={<Button size="sm" onClick={squad.again}>Retry</Button>}>The squad did not load.</Empty>
        )}
      </PageBody>
    </>
  );
}

function Opened({ squad, reload }: { squad: Squad; reload: () => void }): ReactNode {
  const { store, state } = useApp();
  const [archiving, setArchiving] = useState(false);
  const [menu, setMenu] = useState(false);
  const more = useRef<HTMLButtonElement | null>(null);
  const archived = squad.archivedAt !== null;
  const writes = squad.may.change && !archived;
  const leader = state.agents.find((one) => one.id === squad.leaderId)?.name ?? "the leader";

  const act = (work: (w: string) => Promise<unknown>): Promise<void> =>
    store.act(work).then(async (done) => {
      if (!done) return;
      reload();
      await store.loadSquads();
    });

  return (
    <>
      <PageHeader
        back={back}
        title={
          <Trail parent="Squads" to={href.page("team", "squads")}>
            <span className="truncate">{squad.name}</span>
          </Trail>
        }
      >
        {writes && (
          <>
            <IconButton ref={more} icon={MoreHorizontal} label="Squad actions" size="nav" expanded={menu} haspopup="menu" onClick={() => setMenu(!menu)} />
            {menu && <ActionMenu anchor={more} label="Squad actions" items={[{ kind: "act", label: "Archive…", icon: Archive, danger: true, onPick: () => setArchiving(true) }]} onClose={() => setMenu(false)} />}
          </>
        )}
      </PageHeader>
      <PageBody>
        {archived && <p role="status" className="mb-4 rounded-md bg-raised px-3 py-2 text-xs">Archived. It takes no more work.</p>}
        {!squad.may.change && <p className="mb-3 text-xs text-muted">Only its maker, an owner or an admin changes this squad.</p>}
        <Settings squad={squad} writes={writes} reload={reload} />
        <Section title={`Members · ${squad.members.length}`}>
          <Members squad={squad} writes={writes} act={act} />
        </Section>
        {squad.may.change && <Briefs squad={squad} />}
      </PageBody>
      {archiving && (
        <Modal
          title={`Archive ${squad.name}?`}
          onClose={() => setArchiving(false)}
          footer={
            <>
              <Button size="sm" onClick={() => setArchiving(false)}>Cancel</Button>
              <DangerButton size="sm"
                icon={Archive}
                onClick={() => {
                  setArchiving(false);
                  void store.act((w) => store.client.squads.archive(w, squad.id)).then(async (done) => {
                    if (!done) return;
                    await store.loadSquads();
                    toSquads();
                  });
                }}
              >
                Archive
              </DangerButton>
            </>
          }
        >
          {archiveWords(leader).map((line) => (
            <p key={line} className="mb-2 text-sm">{line}</p>
          ))}
        </Modal>
      )}
    </>
  );
}

function Settings({ squad, writes, reload }: { squad: Squad; writes: boolean; reload: () => void }): ReactNode {
  const { store, state } = useApp();
  const [changes, setChanges] = useState<SquadBody>({});
  const [busy, setBusy] = useState(false);
  const shown = { name: squad.name, description: squad.description, instructions: squad.instructions, routing: squad.routing, leaderId: squad.leaderId, ...changes };
  const leader = state.agents.find((one) => one.id === shown.leaderId);
  const dirty = Object.keys(changes).length > 0;
  const unnamed = shown.name.trim() === "";

  // Back to what was read is no edit.
  const set = <K extends keyof SquadBody>(key: K, value: NonNullable<SquadBody[K]>): void =>
    setChanges((held) => {
      const next = { ...held, [key]: value };
      if (value === squad[key]) delete next[key];
      return next;
    });
  const save = async (): Promise<void> => {
    if (!dirty || unnamed || busy) return;
    setBusy(true);
    const done = await store.act((w) => store.client.squads.patch(w, squad.id, changes));
    if (done) {
      setChanges({});
      reload();
      await store.loadSquads();
    }
    setBusy(false);
  };

  if (!writes) {
    return (
      <div className="flex flex-col gap-3 text-sm">
        {squad.description !== "" && <p className="wrap-anywhere">{squad.description}</p>}
        <div>
          <p className={FIELD_LABEL}>Leader</p>
          <AssigneeLabel agent={leader} />
        </div>
        <div>
          <p className={FIELD_LABEL}>How work goes round</p>
          <p>{ROUTING_NAME[squad.routing]}. {ROUTING_WORDS[squad.routing]}</p>
        </div>
        {squad.instructions !== "" && (
          <div>
            <p className={FIELD_LABEL}>Instructions</p>
            <p className="whitespace-pre-wrap wrap-anywhere">{squad.instructions}</p>
          </div>
        )}
      </div>
    );
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <SquadFields value={shown} set={set} />
      {dirty && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" type="submit" tone="primary" disabled={unnamed || busy}>Save</Button>
          <Button size="sm" tone="ghost" onClick={() => setChanges({})}>Discard changes</Button>
          {unnamed && <span className="text-xs text-danger">Give it a name.</span>}
        </div>
      )}
    </form>
  );
}

export function SquadFields({ value, set }: { value: Required<SquadBody>; set: <K extends keyof SquadBody>(key: K, next: NonNullable<SquadBody[K]>) => void }): ReactNode {
  const { state } = useApp();
  const leader = state.agents.find((one) => one.id === value.leaderId);
  return (
    <>
      <Labelled label="Name">
        {(id) => <input id={id} maxLength={120} value={value.name} onChange={(event) => set("name", event.target.value)} className={`w-full min-w-0 ${FIELD}`} />}
      </Labelled>
      <Labelled label="Description">
        {(id) => <input id={id} maxLength={2000} value={value.description} onChange={(event) => set("description", event.target.value)} className={`w-full min-w-0 ${FIELD}`} />}
      </Labelled>
      <div className="flex min-w-0 flex-col gap-1">
        <span className={FIELD_LABEL}>Leader</span>
        <QuietPick
          label="Leader"
          search
          items={agentItems(state.agents, false).slice(1)}
          value={value.leaderId === "" ? null : value.leaderId}
          onChange={(next) => set("leaderId", next)}
          trigger={value.leaderId === "" ? <span className="text-faint">Choose an agent</span> : <AssigneeLabel agent={leader} />}
        />
      </div>
      <div className="flex flex-col gap-1">
        <span className={FIELD_LABEL}>How work goes round</span>
        <Choice label="How work goes round" names={ROUTING_NAME} value={value.routing} onChange={(next) => set("routing", next)} />
        <p className="text-xs text-faint">{ROUTING_WORDS[value.routing]}</p>
      </div>
      <Labelled label="Instructions" hint="Told to every member on a task of the squad.">
        {(id) => <textarea {...VERBATIM_FIELD} id={id} rows={3} value={value.instructions} onChange={(event) => set("instructions", event.target.value)} className={`min-h-20 ${AREA}`} />}
      </Labelled>
    </>
  );
}

function Members({ squad, writes, act }: { squad: Squad; writes: boolean; act: (work: (w: string) => Promise<unknown>) => Promise<void> }): ReactNode {
  const { store, state } = useApp();
  const status = useRead((w) => store.client.squads.status(w, squad.id), [squad.id, state.squadTick, state.agentTicks]);
  const api = store.client.squads;
  const spare = addable(squad, state.agents, state.members);
  const items = [
    ...spare.agents.map((one) => ({ value: `agent:${one.id}`, label: one.name, group: "Agents", disabled: !mayStart(one), description: mayStart(one) ? null : "You may not start it", adornment: <AgentAvatar agent={one} size={20} /> })),
    ...spare.people.map((one) => ({ value: `person:${one.userId}`, label: one.name || one.email || "Somebody", group: "People", adornment: <PersonAvatar name={one.name || one.email || "Somebody"} size={20} /> })),
  ];
  const add = (value: string): void => {
    const [type = "", ...rest] = value.split(":");
    void act((w) => api.addMember(w, squad.id, { type: type as SquadMember["type"], id: rest.join(":"), role: "" }));
  };
  return (
    <>
      <ul aria-label="Members" className="divide-y divide-edge">
        {squad.members.map((one) => (
          <Member key={memberKey(one)} squad={squad} member={one} status={status.value?.find((each) => one.type === "agent" && each.agentId === one.id)} writes={writes} act={act} />
        ))}
      </ul>
      {status.failed !== null && (
        <p role="alert" className="mt-1 text-xs text-danger">
          The agents’ status did not load. <Button size="sm" tone="ghost" onClick={status.again}>Retry</Button>
        </p>
      )}
      {writes && items.length > 0 && (
        <QuietPick
          look="chip"
          label="Add a member"
          search
          className="mt-2"
          items={items}
          value={null}
          onChange={add}
          trigger={
            <span className="flex items-center gap-1 text-xs">
              <Icon as={Plus} size={13} />
              Add a member
            </span>
          }
        />
      )}
    </>
  );
}

function Member({
  squad,
  member,
  status,
  writes,
  act,
}: {
  squad: Squad;
  member: SquadMember;
  status: SquadAgentStatus | undefined;
  writes: boolean;
  act: (work: (w: string) => Promise<unknown>) => Promise<void>;
}): ReactNode {
  const { store, state } = useApp();
  const api = store.client.squads;
  const agent = member.type === "agent" ? state.agents.find((one) => one.id === member.id) : undefined;
  const person = member.type === "person" ? state.members.find((one) => one.userId === member.id) : undefined;
  const name = member.type === "agent" ? (agent?.name ?? "An archived agent") : person?.name || person?.email || "Somebody";
  const leads = member.type === "agent" && member.id === squad.leaderId;
  // The server's own word for a leader is not a role anybody wrote.
  const role = member.role === "leader" ? "" : member.role;
  const saveRole = (next: string): void => {
    if (next !== role) void act((w) => api.changeMember(w, squad.id, { type: member.type, id: member.id, role: next }));
  };
  return (
    <li className="group/row relative flex items-start gap-3 py-2 pr-10">
      {member.type === "agent" ? <AgentAvatar agent={agent} size={28} /> : <PersonAvatar name={name} size={28} />}
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 flex-wrap items-center gap-x-2">
          {agent !== undefined ? (
            <a href={href.agent(agent.id)} className="truncate text-sm font-medium underline-offset-2 hover:underline">{name}</a>
          ) : (
            <span className="truncate text-sm font-medium">{name}</span>
          )}
          {leads && <span className="rounded-full bg-raised px-2 py-0.5 text-2xs">Leader</span>}
          {member.type === "person" && <span className="text-2xs text-faint">Person</span>}
          {status !== undefined && (
            <span className={`text-2xs ${status.status === "working" ? "font-medium text-brand" : "text-muted"}`}>{AGENT_STATE_WORD[status.status]}</span>
          )}
          {status?.lastWorkAt != null && status.status !== "working" && <span className="text-2xs text-faint">last worked {ago(status.lastWorkAt)}</span>}
        </p>
        <RoleText name={name} role={role} writes={writes} onSave={saveRole} />
        {status !== undefined && status.tasks.length > 0 && (
          <ul aria-label={`Tasks of ${name}`} className="mt-1">
            {status.tasks.map((task) => (
              <li key={task.id}>
                <a href={href.task(task.id)} className="tap flex min-h-6 min-w-0 items-center gap-1.5 text-xs hover:underline">
                  <StatusMark status={task.status} size={12} />
                  <span className="shrink-0 text-faint">{task.key}</span>
                  <span className="truncate">{task.title}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
      {writes && !leads && (
        <RowActions
          label={`Actions for ${name}`}
          items={[{ kind: "act", label: "Remove from the squad", icon: X, danger: true, onPick: () => void act((w) => api.removeMember(w, squad.id, member.type, member.id)) }]}
        />
      )}
    </li>
  );
}

/** A role is text until touched; a press makes it a field, which saves on leaving it. */
function RoleText({ name, role, writes, onSave }: { name: string; role: string; writes: boolean; onSave: (next: string) => void }): ReactNode {
  const [editing, setEditing] = useState(false);
  if (!writes) return role === "" ? null : <p className="text-xs text-muted wrap-anywhere">{role}</p>;
  if (editing) {
    return (
      <input
        autoFocus
        defaultValue={role}
        maxLength={200}
        aria-label={`Role of ${name}`}
        placeholder="Role, in a few words"
        onBlur={(event) => {
          setEditing(false);
          onSave(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          else if (event.key === "Escape") {
            event.stopPropagation();
            event.currentTarget.value = role;
            event.currentTarget.blur();
          }
        }}
        className={`mt-1 w-full min-w-0 ${FIELD}`}
      />
    );
  }
  return (
    <button
      type="button"
      aria-label={`Role of ${name}: ${role === "" ? "none" : role}`}
      onClick={() => setEditing(true)}
      className={`tap press -mx-2 mt-0.5 block max-w-[calc(100%+1rem)] rounded-md px-2 py-0.5 text-left text-xs wrap-anywhere hover:bg-raised focus-visible:bg-raised ${role === "" ? "text-faint" : "text-muted"}`}
    >
      {role === "" ? "Add a role" : role}
    </button>
  );
}

function Briefs({ squad }: { squad: Squad }): ReactNode {
  return (
    <Section title="What each is told">
      <p className="text-xs text-muted">The exact words added to each agent’s instructions on a task of this squad.</p>
      <Disclosure first label="Show">
        <BriefList squad={squad} />
      </Disclosure>
    </Section>
  );
}

function BriefList({ squad }: { squad: Squad }): ReactNode {
  const { store, state } = useApp();
  const briefs = useRead((w) => store.client.squads.briefs(w, squad.id), [squad.id, state.squadTick]);
  if (briefs.value === undefined) {
    return briefs.failed === null ? <Skeleton rows={2} /> : <Empty failed action={<Button size="sm" onClick={briefs.again}>Retry</Button>}>They did not load.</Empty>;
  }
  if (briefs.value.length === 0) return <p className="text-xs text-faint">No agent of this squad is in use.</p>;
  return (
    <ul className="flex flex-col gap-2 pt-1">
      {briefs.value.map((one) => (
        <li key={one.agentId}>
          <p className="flex items-center gap-2 text-xs font-semibold">
            <SquadMark size={12} />
            {state.agents.find((agent) => agent.id === one.agentId)?.name ?? "Agent"}
          </p>
          <pre className="mt-1 max-h-64 overflow-auto rounded-md bg-raised p-2 font-mono text-2xs whitespace-pre-wrap wrap-anywhere">{one.text}</pre>
        </li>
      ))}
    </ul>
  );
}
