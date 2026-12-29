import { Archive, ArrowLeft, MoreHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, DangerButton, Empty, IconButton, Skeleton } from "../../ui/bits";
import { FIELD_LABEL } from "../../ui/kit/Field";
import { QuietPick as ChipPick } from "../../ui/kit/QuietPick";
import { Button as KitButton, ListRow, type MenuItem, Foot, FootActs, Form as KitForm, FormGroup, FormRow, Input, QuietPick, Stack, TextArea } from "@reemoat/ui";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { RowActions } from "../../ui/kit/RowActions";
import { mayStart } from "../agents/model";
import { agentItems, AssigneeLabel, SquadMark } from "../board/Assign";
import { useApp } from "../context";
import { RoleDialog } from "./RoleDialog";
import { ago, AgentAvatar, Modal, PageBody, PersonAvatar, StatusMark } from "../parts";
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
        <Members squad={squad} writes={writes} act={act} />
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
    <KitForm onSubmit={() => void save()}>
      <Stack gap="s">
        <SquadFields value={shown} set={set} />
        {dirty && (
          <>
            <Foot>
              <KitButton wide kind="finish" type="submit" busy={busy} disabled={unnamed}>Save</KitButton>
            </Foot>
            <FootActs cancel={{ label: "Discard", onPress: () => setChanges({}) }} />
          </>
        )}
      </Stack>
    </KitForm>
  );
}

export function SquadFields({ value, set }: { value: Required<SquadBody>; set: <K extends keyof SquadBody>(key: K, next: NonNullable<SquadBody[K]>) => void }): ReactNode {
  const { state } = useApp();
  const leader = state.agents.find((one) => one.id === value.leaderId);
  return (
    <>
      <FormGroup>
        <FormRow label="Name" field={<Input bare verbatim label="Name" placeholder="Required" maxLength={120} value={value.name} onChange={(next) => set("name", next)} />} />
        <FormRow label="Description" field={<TextArea bare verbatim rows={1} label="Description" maxLength={2000} value={value.description} onChange={(next) => set("description", next)} />} />
      </FormGroup>
      <FormGroup note={ROUTING_WORDS[value.routing]}>
        <FormRow label="Leader">
          <QuietPick
            label="Leader"
            search
            items={agentItems(state.agents, false).slice(1)}
            value={value.leaderId === "" ? null : value.leaderId}
            onChange={(next) => set("leaderId", next)}
            align="right" look="words"
            trigger={value.leaderId === "" ? <span className="text-faint">Choose an agent</span> : <AssigneeLabel agent={leader} />}
          />
        </FormRow>
        <FormRow label="How work goes round">
          <QuietPick label="How work goes round" value={value.routing} items={(Object.keys(ROUTING_NAME) as (keyof typeof ROUTING_NAME)[]).map((one) => ({ value: one, label: ROUTING_NAME[one] }))} onChange={(next) => set("routing", next)} align="right" look="words" trigger={<span>{ROUTING_NAME[value.routing]}</span>} />
        </FormRow>
      </FormGroup>
      <FormGroup note="Told to every member on a task of the squad.">
        <FormRow label="Instructions" field={<TextArea bare verbatim label="Instructions" rows={3} value={value.instructions} onChange={(next) => set("instructions", next)} />} />
      </FormGroup>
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
  const [editing, setEditing] = useState<SquadMember | null>(null);
  return (
    <>
      <FormGroup title={`Members · ${squad.members.length}`} note={status.failed !== null ? "The agents’ status did not load." : undefined}>
        {squad.members.map((one) => (
          <Member key={memberKey(one)} squad={squad} member={one} status={status.value?.find((each) => one.type === "agent" && each.agentId === one.id)} writes={writes} act={act} onRole={() => setEditing(one)} />
        ))}
        {status.failed !== null && <FormRow kind="act" label="Try the status again" onPress={status.again} />}
        {writes && items.length > 0 && (
          <FormRow label={<ChipPick look="value" label="Add a member" search items={items} value={null} onChange={add} trigger={<span className="font-semibold">Add a member</span>} />} />
        )}
      </FormGroup>
      {editing !== null && (
        <RoleDialog
          member={editing}
          onClose={() => setEditing(null)}
          onSave={(role) => {
            setEditing(null);
            void act((w) => api.changeMember(w, squad.id, { type: editing.type, id: editing.id, role }));
          }}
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
  onRole,
}: {
  squad: Squad;
  member: SquadMember;
  status: SquadAgentStatus | undefined;
  writes: boolean;
  act: (work: (w: string) => Promise<unknown>) => Promise<void>;
  onRole: () => void;
}): ReactNode {
  const { store, state } = useApp();
  const api = store.client.squads;
  const agent = member.type === "agent" ? state.agents.find((one) => one.id === member.id) : undefined;
  const person = member.type === "person" ? state.members.find((one) => one.userId === member.id) : undefined;
  const name = member.type === "agent" ? (agent?.name ?? "An archived agent") : person?.name || person?.email || "Somebody";
  const leads = member.type === "agent" && member.id === squad.leaderId;
  // The server's own word for a leader is not a role anybody wrote.
  const role = member.role === "leader" ? "" : member.role;
  const said = [
    leads ? "Leader" : "",
    member.type === "person" ? "Person" : "",
    status !== undefined ? AGENT_STATE_WORD[status.status] : "",
    status?.lastWorkAt != null && status.status !== "working" ? `last worked ${ago(status.lastWorkAt)}` : "",
    role,
  ].filter((one) => one !== "").join(" · ");
  return (
    <>
      <ListRow
        lead={member.type === "agent" ? <AgentAvatar agent={agent} size={28} /> : <PersonAvatar name={name} size={28} />}
        title={agent !== undefined ? <a href={href.agent(agent.id)}>{name}</a> : name}
        note={
          <>
            {said !== "" && <span className="block">{said}</span>}
            {status !== undefined &&
              status.tasks.map((task) => (
                <a key={task.id} href={href.task(task.id)} className="flex min-w-0 items-center gap-2 hover:underline">
                  <StatusMark status={task.status} size={12} />
                  <span className="shrink-0">{task.key}</span>
                  <span className="truncate">{task.title}</span>
                </a>
              ))}
          </>
        }
        {...(writes && {
          menu: (
            <RowActions
              label={`Actions for ${name}`}
              items={[
                { kind: "act", label: role === "" ? "Add a role" : "Change the role", onPick: onRole },
                ...(!leads ? ([{ kind: "line" }, { kind: "act", label: "Remove from the squad", icon: X, danger: true, onPick: () => void act((w) => api.removeMember(w, squad.id, member.type, member.id)) }] satisfies MenuItem[]) : []),
              ]}
            />
          ),
        })}
      />
    </>
  );
}

function Briefs({ squad }: { squad: Squad }): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <FormGroup title="What each is told" note="The exact words added to each agent’s instructions on a task of this squad.">
      <FormRow kind="disclosure" open={open} label="Show" onPress={() => setOpen(!open)} />
      {open && <FormRow label={<BriefList squad={squad} />} />}
    </FormGroup>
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
          <pre className="mt-1 max-h-64 overflow-auto rounded-md bg-raised p-bar-2 font-mono text-2xs whitespace-pre-wrap wrap-anywhere">{one.text}</pre>
        </li>
      ))}
    </ul>
  );
}
