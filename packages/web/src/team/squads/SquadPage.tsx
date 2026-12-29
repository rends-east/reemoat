import { Badge, Button, Empty, IconButton, Inline, Input, List, ListRow, MoreMenu, Notice, QuietPick, RowActions, Section, SidePane, Skeleton, Stack, Text } from "@reemoat/ui";
import { ArrowLeft, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AgentAvatar, imageUrl } from "../agents/Avatar";
import { AvatarPicker } from "../agents/AvatarPicker";
import { mayStart } from "../agents/model";
import { useApp } from "../context";
import { useMedia } from "../hooks";
import { ago, PageBody, PersonAvatar, StatusMark } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { Trail } from "../shell/Trail";
import { Editable } from "../task/Editable";
import { useSquadActions } from "./actions";
import type { SquadBody } from "./api";
import { SquadFace } from "./Face";
import { memberChoices, personName, RoutingChoice } from "./parts";
import { useRead } from "./read";
import { Briefs, Instructions } from "./Sections";
import { SquadSide } from "./SquadSide";
import type { Squad, SquadAgentStatus, SquadMember } from "./types";
import { addable, AGENT_STATE_WORD, memberKey, roleOf, squadValue } from "./words";

const toSquads = (): void => go(href.page("team", "squads"));
const back = <IconButton icon={ArrowLeft} label="All squads" size="compact" onClick={toSquads} />;

/** A write that answers the squad as it now stands; true when it was made. */
type Write = (work: (w: string) => Promise<Squad>) => Promise<boolean>;

function Opened({ squad, take }: { squad: Squad; take: (next: Squad) => void }): ReactNode {
  const { store, state, ui } = useApp();
  const docked = useMedia("(min-width: 1024px)");
  const actions = useSquadActions(toSquads);
  const archived = squad.archivedAt !== null;
  const writes = squad.may.change && !archived;
  const leader = state.agents.find((one) => one.id === squad.leaderId);
  const assigns = !archived && rightsOf(state.workspace?.role).write && leader !== undefined && leader.archived !== true && mayStart(leader);
  const items = actions.items(squad, "page");

  const write: Write = async (work) => {
    let next: Squad | undefined;
    const done = await store.act(async (w) => {
      next = await work(w);
    });
    if (!done || next === undefined) return false;
    take(next);
    await store.loadSquads();
    return true;
  };
  const save = async (body: SquadBody): Promise<null | void> => ((await write((w) => store.client.squads.patch(w, squad.id, body))) ? undefined : null);
  const side = <SquadSide squad={squad} writes={writes} onLeader={(leaderId) => void save({ leaderId })} />;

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
        {assigns && <Button size="sm" kind="primary" onClick={() => ui.newTask({ agentId: squadValue(squad.id) })}>Assign work</Button>}
        {items.length > 0 && <MoreMenu label="Squad actions" items={items} />}
      </PageHeader>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <PageBody>
            <Stack gap="m">
              {archived && <Notice>Archived. It takes no more work.</Notice>}
              {leader === undefined && !archived && <Notice tone="warn">The leader is archived. Choose another one to give this squad work.</Notice>}
              <div className="flex items-start gap-4">
                <Picture squad={squad} writes={writes} write={write} />
                <div className="min-w-0 flex-1">
                  <Editable title value={squad.name} label="Name" placeholder="Name" readOnly={!writes} onSave={(name) => save({ name })} />
                  <Editable value={squad.description} label="Description" placeholder="Add a description" readOnly={!writes} onSave={(description) => save({ description })} />
                </div>
              </div>
              {!docked && side}
              <Members squad={squad} writes={writes} write={write} />
              <RoutingChoice value={squad.routing} {...(writes && { onChange: (routing) => void save({ routing }) })} />
              <Instructions squad={squad} writes={writes} save={save} />
              {squad.may.change && <Briefs squad={squad} />}
            </Stack>
          </PageBody>
        </div>
        {docked && (
          <SidePane label="Properties" docked over={false} onClose={() => undefined}>
            {side}
          </SidePane>
        )}
      </div>
      {actions.dialogs}
    </>
  );
}

function Picture({ squad, writes, write }: { squad: Squad; writes: boolean; write: Write }): ReactNode {
  const { store } = useApp();
  const [upload, setUpload] = useState<string | null>(null);
  useEffect(() => () => void (upload !== null && URL.revokeObjectURL(upload)), [upload]);
  const api = store.client.squads;
  const after = (change: (w: string) => Promise<unknown>): void =>
    void write(async (w) => {
      await change(w);
      return api.get(w, squad.id);
    }).then(() => setUpload(null));
  return (
    <AvatarPicker
      face={<SquadFace squad={squad} upload={upload} size={48} />}
      has={(squad.emoji ?? "") !== "" || squad.avatar !== null}
      disabled={!writes}
      align="left"
      onEmoji={(emoji) => after((w) => api.patch(w, squad.id, { emoji }))}
      onImage={(file) => {
        setUpload(imageUrl(file));
        after((w) => api.putAvatar(w, squad.id, file));
      }}
      onRemove={() => after(async (w) => (squad.avatar !== null && "image" in squad.avatar ? api.deleteAvatar(w, squad.id) : api.patch(w, squad.id, { emoji: null })))}
    />
  );
}

function Members({ squad, writes, write }: { squad: Squad; writes: boolean; write: Write }): ReactNode {
  const { store, state } = useApp();
  const status = useRead((w) => store.client.squads.status(w, squad.id), [squad.id, state.squadTick, state.agentTicks]);
  const api = store.client.squads;
  const items = memberChoices(addable(squad, state.agents, state.members));
  return (
    <Section title="Members" count={squad.members.length} {...(status.failed !== null && { note: "The agents’ status did not load." })}>
      <List>
        {squad.members.map((one) => (
          <Member key={memberKey(one)} squad={squad} member={one} status={status.value?.find((each) => one.type === "agent" && each.agentId === one.id)} writes={writes} write={write} />
        ))}
        {status.failed !== null && <ListRow marker={false} title={<Button size="sm" kind="quiet" onClick={status.again}>Try the status again</Button>} />}
        {writes && items.length > 0 && (
          <ListRow
            marker={false}
            title={
              <QuietPick
                label="Add a member"
                search
                items={items}
                value={null}
                onChange={(chosen) => {
                  const [type = "", ...rest] = chosen.split(":");
                  void write((w) => api.addMember(w, squad.id, { type: type as SquadMember["type"], id: rest.join(":"), role: "" }));
                }}
                trigger={<Text weight={500}>Add member</Text>}
              />
            }
          />
        )}
      </List>
    </Section>
  );
}

function Member({ squad, member, status, writes, write }: { squad: Squad; member: SquadMember; status: SquadAgentStatus | undefined; writes: boolean; write: Write }): ReactNode {
  const { store, state } = useApp();
  const api = store.client.squads;
  const agent = member.type === "agent" ? state.agents.find((one) => one.id === member.id) : undefined;
  const person = member.type === "person" ? state.members.find((one) => one.userId === member.id) : undefined;
  const name = member.type === "agent" ? (agent?.name ?? "An archived agent") : personName(person);
  const leads = member.type === "agent" && member.id === squad.leaderId;
  const said = [
    member.type === "person" ? "Person" : "",
    status !== undefined ? AGENT_STATE_WORD[status.status] : "",
    status?.lastWorkAt != null && status.status !== "working" ? `last worked ${ago(status.lastWorkAt)}` : "",
  ].filter((one) => one !== "").join(" · ");
  return (
    <ListRow
      marker={false}
      lead={member.type === "agent" ? <AgentAvatar agent={agent} size={28} /> : <PersonAvatar name={name} size={28} />}
      title={
        <Inline gap="xs" wrap={false}>
          {agent !== undefined ? <a href={href.agent(agent.id)} className="min-w-0 truncate">{name}</a> : <span className="min-w-0 truncate">{name}</span>}
          {leads && <Badge>Leader</Badge>}
        </Inline>
      }
      note={
        <>
          {said !== "" && <span className="block">{said}</span>}
          {status?.tasks.map((task) => (
            <a key={task.id} href={href.task(task.id)} className="flex min-w-0 items-center gap-2 hover:underline">
              <StatusMark status={task.status} size={12} />
              <span className="shrink-0">{task.key}</span>
              <span className="truncate">{task.title}</span>
            </a>
          ))}
          <Role name={name} value={roleOf(member)} writes={writes} onSave={(role) => write((w) => api.changeMember(w, squad.id, { type: member.type, id: member.id, role }))} />
        </>
      }
      {...(writes && !leads && {
        menu: <RowActions label={`Actions for ${name}`} items={[{ kind: "act", label: "Remove from the squad", icon: X, danger: true, onPick: () => void write((w) => api.removeMember(w, squad.id, member.type, member.id)) }]} />,
      })}
    />
  );
}

/** Written on the row: Enter and leaving keep it, Escape gives back what stood. */
function Role({ name, value, writes, onSave }: { name: string; value: string; writes: boolean; onSave: (role: string) => Promise<boolean> }): ReactNode {
  const [draft, setDraft] = useState<string | null>(null);
  const dropped = useRef(false);
  if (!writes) return value === "" ? null : <span className="block text-fg">{value}</span>;
  const keep = (): void => {
    const next = draft?.trim();
    if (dropped.current || next === undefined || next === value) {
      dropped.current = false;
      setDraft(null);
      return;
    }
    void onSave(next).then((done) => void (done && setDraft(null)));
  };
  return (
    <Input
      bare
      verbatim
      label={`Role of ${name}`}
      placeholder="Add a role"
      value={draft ?? value}
      onChange={(next) => setDraft(next.slice(0, 200))}
      onBlur={keep}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== "Escape") return;
        if (event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Escape") dropped.current = true;
        event.currentTarget.blur();
      }}
    />
  );
}

export function SquadPage({ id }: { id: string }): ReactNode {
  const { store, state } = useApp();
  const squad = useRead((w) => store.client.squads.get(w, id), [id, state.squadTick]);
  if (squad.value !== undefined) return <Opened squad={squad.value} take={squad.take} />;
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
          <Empty action={<Button size="sm" onClick={squad.again}>Retry</Button>}>The squad did not load.</Empty>
        )}
      </PageBody>
    </>
  );
}
