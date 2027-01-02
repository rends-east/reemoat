import { Empty, Skeleton, useSettled } from "@reemoat/ui";
import { Plug, Blocks, RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { Table, type Column } from "../../ui/kit/Table";
import { useApp } from "../context";
import { go, href } from "../route";
import { Scene } from "../scene/Scene";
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

export function AppsPart(): ReactNode {
  const { state } = useApp();
  const staff = isStaff(state.workspace?.role);
  const { held, failed, load } = useAppsHeld();
  const settled = useSettled(held !== null || failed !== null);
  const rows: Row[] = (held?.apps ?? []).map((app) => ({ app, ...accountsOf(held!.accounts, app.id, state.me?.id) }));
  return (
    <section aria-label="Apps">
      {!settled ? (
        <Skeleton rows={2} />
      ) : held === null ? (
        failed !== null && <Empty page act={{ icon: RotateCw, label: "Try again", onPress: () => void load(), fill: true }}>{failed}</Empty>
      ) : rows.length === 0 ? (
        <Empty page scene={staff && <Scene name="apps" onPress={() => go(href.app("new"))} />} act={staff ? { icon: Blocks, label: "Add an app", onPress: () => go(href.app("new")) } : undefined}>
          {staff ? "Give agents the tools you use" : "There are no apps yet"}
        </Empty>
      ) : (
        <Table label="Apps" columns={COLUMNS} rows={rows} rowKey={(row) => row.app.id} lead={() => <Icon as={Plug} size={16} className="text-muted" />} href={(row) => href.app(row.app.id)} rowName={(row) => row.app.name} />
      )}
    </section>
  );
}
