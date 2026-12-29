import { Button, Empty, FaceStack, Inline, Stack, Tabs } from "@reemoat/ui";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { Table, type Column } from "../../ui/kit/Table";
import { AgentAvatar } from "../agents/Avatar";
import { menuClick } from "../board/TaskMenu";
import { useApp } from "../context";
import { day, PageBody, PersonAvatar } from "../parts";
import { rightsOf } from "../roles";
import { href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { DisplayButton, FilterButton } from "../views/ListHead";
import { importSquad, newSquad, NewSquadButton, useSquadActions } from "./actions";
import { SquadFace } from "./Face";
import {
  COLUMN_NAME, COLUMNS, FIRST_DIR, filtered, inView, narrowed, NO_FILTER, ORDER_NAME, ORDERS, ordered, readListDisplay, writeListDisplay,
  type Display, type SquadColumn, type Which,
} from "./list";
import { personName } from "./parts";
import type { Squad } from "./types";
import { membersWords } from "./words";

export { membersWords };

export function SquadsPage(): ReactNode {
  const { state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const w = state.workspace?.id ?? "";
  const me = state.me?.id ?? "";
  const [display, setDisplay] = useState<Display>(() => readListDisplay(window.localStorage, w));
  useEffect(() => setDisplay(readListDisplay(window.localStorage, w)), [w]);
  const change = (patch: Partial<Display>): void => {
    const next = { ...display, ...patch };
    setDisplay(next);
    writeListDisplay(window.localStorage, w, next);
  };
  const actions = useSquadActions();
  const [at, setAt] = useState<{ one: Squad; x: number; y: number } | null>(null);
  const myAgents = useMemo(() => new Set(state.agents.filter((one) => one.owner?.id === me).map((one) => one.id)), [state.agents, me]);
  const agentName = (id: string): string => state.agents.find((one) => one.id === id)?.name ?? "An archived agent";
  const person = (id: string): string => personName(state.members.find((one) => one.userId === id));
  const live = inView(state.squads, "all", me, myAgents);
  const rows = ordered(filtered(inView(state.squads, display.which, me, myAgents), display.filter), display.order, display.dir, { agent: agentName, person });

  const cells: Record<SquadColumn, Omit<Column<Squad>, "id" | "name">> = {
    leader: {
      width: "11rem",
      cell: (squad) => {
        const agent = state.agents.find((one) => one.id === squad.leaderId);
        return (
          <Inline gap="xs" wrap={false}>
            <AgentAvatar agent={agent} size={20} />
            <span className="min-w-0 truncate">{agentName(squad.leaderId)}</span>
          </Inline>
        );
      },
    },
    members: {
      width: "8rem",
      hideBelow: "md",
      cell: (squad) => (
        <span title={membersWords(squad.members.length)}>
          <FaceStack>
            {squad.members.slice(0, 3).map((one) =>
              one.type === "agent" ? (
                <AgentAvatar key={one.id} agent={state.agents.find((each) => each.id === one.id)} size={20} />
              ) : (
                <PersonAvatar key={one.id} id={one.id} name={person(one.id)} size={20} />
              ),
            )}
            {squad.members.length > 3 && <span className="text-xs text-muted">+{squad.members.length - 3}</span>}
          </FaceStack>
        </span>
      ),
    },
    createdBy: {
      width: "9rem",
      hideBelow: "lg",
      cell: (squad) => (
        <Inline gap="xs" wrap={false}>
          <PersonAvatar id={squad.createdBy} name={person(squad.createdBy)} size={20} />
          <span className="min-w-0 truncate">{person(squad.createdBy)}</span>
        </Inline>
      ),
    },
    created: { width: "7rem", hideBelow: "lg", cell: (squad) => day(squad.createdAt) },
  };
  const columns: Column<Squad>[] = [
    {
      id: "squad",
      name: "Squad",
      cell: (squad) => (
        <span className="flex min-w-0 items-baseline gap-2" title={squad.description || squad.name}>
          <span className="max-w-full shrink-0 truncate font-medium">{squad.name}</span>
          <span className="min-w-0 truncate text-muted">{squad.description}</span>
        </span>
      ),
    },
    ...display.columns.map((id) => ({ id, name: COLUMN_NAME[id], ...cells[id] })),
  ];

  return (
    <>
      <PageHeader title="Squads">
        {live.length > 0 && (
          <>
            <FilterButton
              fields={[
                { key: "leader", label: "Leader", choices: [...new Set(live.map((one) => one.leaderId))].map((value) => ({ value, label: agentName(value) })) },
                { key: "createdBy", label: "Created by", choices: [...new Set(live.map((one) => one.createdBy))].map((value) => ({ value, label: person(value) })) },
              ]}
              filter={display.filter}
              onChange={(key, next) => change({ filter: { ...display.filter, [key]: next } })}
              onClear={() => change({ filter: NO_FILTER })}
            />
            <DisplayButton
              order={display.order}
              dir={display.dir}
              columns={display.columns}
              orders={ORDERS}
              orderName={ORDER_NAME}
              allColumns={COLUMNS}
              columnName={COLUMN_NAME}
              firstDir={FIRST_DIR}
              onChange={change}
            />
          </>
        )}
        {writes && <NewSquadButton />}
      </PageHeader>
      <PageBody wide>
        {live.length === 0 ? (
          <Empty
            {...(writes && {
              action: (
                <Inline gap="xs">
                  <Button size="sm" kind="primary" onClick={newSquad}>New squad</Button>
                  <Button size="sm" kind="quiet" onClick={importSquad}>Import squad</Button>
                </Inline>
              ),
            })}
          >
            A squad is a leader and the agents it hands work to.
          </Empty>
        ) : (
          <Stack gap="s">
            <Tabs<Which>
              label="Which squads"
              items={(["mine", "all"] as const).map((one) => ({ value: one, label: one === "mine" ? "My squads" : "All squads", count: inView(state.squads, one, me, myAgents).length }))}
              value={display.which}
              onChange={(which) => change({ which })}
            />
            {rows.length === 0 ? (
              <Empty
                {...(narrowed(display.filter)
                  ? { action: <Button size="sm" onClick={() => change({ filter: NO_FILTER })}>Clear the filter</Button> }
                  : { action: <Button size="sm" onClick={() => change({ which: "all" })}>All squads</Button> })}
              >
                {narrowed(display.filter) ? "Nothing matches the filter." : "None of them is yours."}
              </Empty>
            ) : (
              <Table
                label="Squads"
                columns={columns}
                rows={rows}
                rowKey={(squad) => squad.id}
                lead={(squad) => <SquadFace squad={squad} size={20} />}
                href={(squad) => href.squad(squad.id)}
                rowName={(squad) => squad.name}
                actions={(squad) => actions.items(squad)}
                onRowMenu={(squad, event) => menuClick(event, (point) => setAt({ one: squad, ...point }))}
              />
            )}
          </Stack>
        )}
      </PageBody>
      {at !== null && <ActionMenu at={at} label={`Actions for ${at.one.name}`} items={actions.items(at.one)} onClose={() => setAt(null)} />}
      {actions.dialogs}
    </>
  );
}
