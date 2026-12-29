import { Button, Empty, Grid, LinkCard, Stack, Tabs } from "@reemoat/ui";
import { Plus } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Empty as Failed, Button as SmallButton, IconButton, Skeleton } from "../../ui/bits";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { DisplayButton, FilterButton } from "../views/ListHead";
import { AutopilotForm } from "./AutopilotForm";
import { AutopilotPage } from "./AutopilotPage";
import { AutopilotTable } from "./AutopilotTable";
import { useAuto } from "./hooks";
import {
  COLUMN_NAME, COLUMNS, FIRST_DIR, filtered, inView, MODE_NAME, narrowed, NO_FILTER, ORDER_NAME, ORDERS, ordered, readListDisplay, TRIGGER_NAME, writeListDisplay,
  type Display, type Filter, type Which,
} from "./list";
import { TEMPLATE_MARK } from "./marks";
import { TEMPLATES } from "./templates";
import type { ListedAutopilot } from "./types";
import { WakeupList } from "./WakeupList";
import { scheduleWords, ownZone } from "./words";

export function AutomationPage({ page, id, sub }: { page: string; id: string | null; sub?: string }): ReactNode {
  if (page === "a" && id !== null) return <AutopilotPage key={`${id}/${sub ?? ""}`} id={id} editing={sub === "edit"} />;
  if (page === "wakeups") return <WakeupList />;
  return page === "new" ? <AutopilotForm key={id ?? ""} template={id} /> : <Autopilots />;
}

const make = (template?: string): void => go(href.page("automations", template === undefined ? "new" : `new/${template}`));

function Templates(): ReactNode {
  return (
    <Grid>
      {TEMPLATES.map((one) => (
        <LinkCard key={one.id} href={href.page("automations", `new/${one.id}`)} icon={TEMPLATE_MARK[one.mark]} title={one.name} line={one.line} foot={scheduleWords(one.cron, ownZone())} />
      ))}
    </Grid>
  );
}

function Autopilots(): ReactNode {
  const { store, state } = useApp();
  const auto = useAuto();
  const w = state.workspace?.id ?? "";
  const [which, setWhich] = useState<Which>("all");
  const [display, setDisplay] = useState<Display>(() => readListDisplay(window.localStorage, w));
  useEffect(() => setDisplay(readListDisplay(window.localStorage, w)), [w]);
  useEffect(() => void store.automation.load(), [store]);
  const change = (next: Display): void => {
    setDisplay(next);
    writeListDisplay(window.localStorage, w, next);
  };
  const list = auto.list;
  const rows = useMemo(() => ordered(filtered(inView(list ?? [], which), display.filter), display.order, display.dir), [list, which, display]);
  const none = list !== null && inView(list, "all").length === 0;

  const filterFields = (held: readonly ListedAutopilot[]) => {
    const live = inView(held, "all");
    const distinct = (values: string[]): string[] => [...new Set(values)];
    const assignee = distinct(live.map((one) => `${one.assignee.type}:${one.assignee.id}`)).map((value) => {
      const [type, id = ""] = value.split(":");
      const found = type === "squad" ? state.squads.find((one) => one.id === id) : state.agents.find((one) => one.id === id);
      return { value, label: found?.name ?? "An archived agent" };
    });
    return [
      { key: "assignee" as const, label: "Assignee", choices: assignee },
      { key: "trigger" as const, label: "Trigger", choices: (["schedule", "webhook", "none"] as const).map((value) => ({ value, label: TRIGGER_NAME[value] })) },
      { key: "mode" as const, label: "Mode", choices: (["create_task", "run_only"] as const).map((value) => ({ value, label: MODE_NAME[value] })) },
      { key: "createdBy" as const, label: "Created by", choices: distinct(live.map((one) => one.createdBy)).map((value) => ({ value, label: state.members.find((one) => one.userId === value)?.name || "Somebody" })) },
    ];
  };

  return (
    <>
      <PageHeader title="Autopilots">
        {list !== null && !none && (
          <>
            <FilterButton
              fields={filterFields(list)}
              filter={display.filter}
              onChange={(key, next) => change({ ...display, filter: { ...display.filter, [key]: next } as Filter })}
              onClear={() => change({ ...display, filter: NO_FILTER })}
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
              onChange={(patch) => change({ ...display, ...patch })}
            />
            <IconButton icon={Plus} label="New autopilot" size="nav" onClick={() => make()} />
          </>
        )}
      </PageHeader>
      <PageBody wide>
        {list === null ? (
          auto.failed ? (
            <Failed failed action={<SmallButton size="sm" onClick={() => void store.automation.load()}>Retry</SmallButton>}>The autopilots did not load.</Failed>
          ) : (
            <Skeleton rows={4} />
          )
        ) : none ? (
          <Stack>
            <Empty action={<Button size="sm" kind="primary" onClick={() => make()}>New autopilot</Button>}>An autopilot gives an agent work on a schedule, on a webhook, or when you press.</Empty>
            <Templates />
          </Stack>
        ) : (
          <Stack gap="s">
            <Tabs<Which>
              label="Which autopilots"
              items={(["all", "active", "paused"] as const).map((one) => ({ value: one, label: one === "all" ? "All" : one === "active" ? "Active" : "Paused", count: inView(list, one).length }))}
              value={which}
              onChange={setWhich}
            />
            {rows.length === 0 ? (
              <Empty {...(narrowed(display.filter) && { action: <Button size="sm" onClick={() => change({ ...display, filter: NO_FILTER })}>Clear the filter</Button> })}>
                {narrowed(display.filter) ? "Nothing matches the filter." : which === "paused" ? "None is paused." : "None is active."}
              </Empty>
            ) : (
              <AutopilotTable rows={rows} shown={display.columns} />
            )}
          </Stack>
        )}
      </PageBody>
    </>
  );
}
