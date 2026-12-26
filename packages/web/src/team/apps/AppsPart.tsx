import { Plug } from "lucide-react";
import type { ReactNode } from "react";
import { Button, Empty, Icon, Skeleton } from "../../ui/bits";
import { Table, type Column } from "../../ui/kit/Table";
import { useApp } from "../context";
import { go, href } from "../route";
import { isStaff, useAppsHeld } from "./hooks";
import type { Account, App } from "./types";
import { accountsOf, STATE_WORDS } from "./words";

interface Row {
  app: App;
  mine: Account | undefined;
  team: Account | undefined;
}

const whose = ({ mine, team }: Row): string => (mine && team ? "Mine and the team's" : mine ? "Mine" : team ? "The team's" : "None");

function stateOf({ mine, team }: Row): ReactNode {
  if (!mine && !team) return <span className="text-faint">Not connected</span>;
  const words = (account: Account): string => STATE_WORDS[account.state];
  if (mine && team) {
    if (mine.state === team.state) return words(mine);
    return `Mine: ${words(mine).toLowerCase()} · Team's: ${words(team).toLowerCase()}`;
  }
  const only = (mine ?? team)!;
  return <span className={only.state === "expired" ? "text-danger" : ""}>{words(only)}</span>;
}

const COLUMNS: Column<Row>[] = [
  { id: "app", name: "App", cell: (row) => <span className="truncate text-sm font-medium">{row.app.name}</span> },
  { id: "whose", name: "Whose account", width: "13rem", hideBelow: "sm", cell: whose },
  { id: "state", name: "State", width: "16rem", cell: stateOf },
];

/** What the Apps page holds. */
export function AppsPart(): ReactNode {
  const { state } = useApp();
  const staff = isStaff(state.workspace?.role);
  const { held, failed, load } = useAppsHeld();
  const rows: Row[] = (held?.apps ?? []).map((app) => ({ app, ...accountsOf(held!.accounts, app.id, state.me?.id) }));
  return (
    <section aria-label="Apps">
      {held === null ? (
        failed === null ? <Skeleton rows={2} /> : <Empty failed action={<Button size="sm" onClick={() => void load()}>Retry</Button>}>{failed}</Empty>
      ) : rows.length === 0 ? (
        <Empty action={staff ? <Button size="sm" onClick={() => go(href.app("new"))}>New app</Button> : undefined}>
          A service people sign in to with their own account, or one account for the team, for agents to use. None yet.
        </Empty>
      ) : (
        <Table label="Apps" columns={COLUMNS} rows={rows} rowKey={(row) => row.app.id} lead={() => <Icon as={Plug} size={16} className="text-muted" />} href={(row) => href.app(row.app.id)} rowName={(row) => row.app.name} />
      )}
    </section>
  );
}
