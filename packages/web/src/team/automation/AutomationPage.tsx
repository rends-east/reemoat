import { Button, Empty, LinkCard, LinkCards, Stack, Tabs, useSettled } from "@reemoat/ui";
import { Plus, Repeat, RotateCw } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { IconButton, Skeleton } from "../../ui/bits";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { go, href } from "../route";
import { Scene } from "../scene/Scene";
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

const make = (): void => go(href.page("automations", "new"));

function Templates(): ReactNode {
  return (
    <LinkCards>
      {TEMPLATES.map((one) => (
        <LinkCard key={one.id} href={href.page("automations", `new/${one.id}`)} icon={TEMPLATE_MARK[one.mark]} title={one.name} line={one.line} foot={scheduleWords(one.cron, ownZone())} />
      ))}
    </LinkCards>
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
      { key: "assignee" as const, label: "Assignee", who: true, choices: assignee },
      { key: "trigger" as const, label: "Trigger", choices: (["schedule", "webhook", "none"] as const).map((value) => ({ value, label: TRIGGER_NAME[value] })) },
      { key: "mode" as const, label: "Mode", choices: (["create_task", "run_only"] as const).map((value) => ({ value, label: MODE_NAME[value] })) },
      { key: "createdBy" as const, label: "Created by", who: true, choices: distinct(live.map((one) => one.createdBy)).map((value) => ({ value, label: state.members.find((one) => one.userId === value)?.name || "Somebody" })) },
    ];
  };

  const settled = useSettled(list !== null || auto.failed === true);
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
      <PageBody wide pulls foot="room">
        {!settled ? (
          <Skeleton rows={4} />
        ) : list === null ? (
          auto.failed && (
            <Empty page act={{ icon: RotateCw, label: "Try again", onPress: () => void store.automation.load(), fill: true }}>The autopilots did not load</Empty>
          )
        ) : none ? (
          <Empty
            page
            act={{ icon: Repeat, label: "Create your first autopilot", onPress: () => make() }}
            scene={<Scene name="autopilots" onPress={() => make()} />}
            apart
            below={<Templates />}
          >
            Let your agents work on a schedule
          </Empty>
        ) : (
          <Stack gap="s">
            <Tabs<Which>
              label="Which autopilots"
              items={(["all", "active", "paused"] as const).map((one) => ({ value: one, label: one === "all" ? "All" : one === "active" ? "Active" : "Paused", count: inView(list, one).length }))}
              value={which}
              onChange={setWhich}
            />
            {rows.length === 0 ? (
              <Empty {...(narrowed(display.filter) && { action: <Button size="sm" kind="quiet" flush="start" onClick={() => change({ ...display, filter: NO_FILTER })}>Reset filters</Button> })}>
                {narrowed(display.filter) ? "Nothing matches…" : `Nothing ${which}…`}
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
