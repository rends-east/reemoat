import { keeperOfId } from "../agents/model";
import { Blocks, Empty, Button as KitButton, Notice, SidePane, Stack, Text } from "@reemoat/ui";
import { ArrowLeft, MoreHorizontal, RotateCw } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IconButton, Skeleton } from "../../ui/bits";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { DocText } from "../editor/DocText";
import { useApp } from "../context";
import { useMedia, usePhone } from "../hooks";
import { PageBody } from "../parts";
import { Section } from "../people/TeamPage";
import { go, href } from "../route";
import { PageHeader, useShell } from "../shell/PageHeader";
import { squadValue } from "../squads/words";
import type { Detail } from "./api";
import { useRunner } from "./AutopilotFields";
import { AutopilotForm } from "./AutopilotForm";
import { AutopilotSide } from "./AutopilotSide";
import { useAutopilotActions } from "./AutopilotTable";
import { Deliveries, Firings, FiringSheet } from "./History";
import { useAuto } from "./hooks";
import { Triggers } from "./Triggers";
import type { Firing } from "./types";
import { pauseWords, sentence } from "./words";

const list = (): void => go(href.section("automations"));

export function AutopilotPage({ id, editing = false }: { id: string; editing?: boolean }): ReactNode {
  const { store } = useApp();
  const auto = useAuto();
  useEffect(() => void store.automation.open(id), [store, id]);
  const shellPhone = useShell().phone;
  const detail = auto.details.get(id);
  if (typeof detail === "object") {
    const { autopilot } = detail;
    return editing && autopilot.may.change && autopilot.status !== "archived" ? <AutopilotForm editing={autopilot} /> : <Opened detail={detail} />;
  }
  return (
    <>
      <PageHeader title="Autopilot" {...(shellPhone && { back: <IconButton icon={ArrowLeft} label="All autopilots" size="bar" onClick={list} /> })} />
      <PageBody>
        {detail === undefined ? (
          <Skeleton rows={6} />
        ) : detail === "failed" ? (
          <Empty page act={{ icon: RotateCw, label: "Try again", onPress: () => void store.automation.open(id), fill: true }}>The autopilot did not load</Empty>
        ) : (
          <Empty page act={{ icon: ArrowLeft, label: "Go to autopilots", fill: true, onPress: list }}>This autopilot does not exist, or you may not see it</Empty>
        )}
      </PageBody>
    </>
  );
}

function Opened({ detail }: { detail: Detail }): ReactNode {
  const app = useApp();
  const { autopilot, triggers } = detail;
  const { id } = autopilot;
  const [fired, setFired] = useState<Firing | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const more = useRef<HTMLButtonElement | null>(null);
  const docked = useMedia("(min-width: 1024px)");
  const actions = useAutopilotActions(list);
  const phone = usePhone();
  const shellPhone = useShell().phone;
  const writes = autopilot.may.change && autopilot.status !== "archived";
  const who = useRunner(autopilot.assignee.type === "squad" ? squadValue(autopilot.assignee.id) : autopilot.assignee.id);
  const run = async (): Promise<void> => {
    setBusy(true);
    await actions.run(autopilot);
    setBusy(false);
  };
  const edit = (): void => go(href.page("automations", `a/${id}/edit`));
  const side = <AutopilotSide autopilot={autopilot} writes={writes} onStatus={(next) => actions.setStatus(autopilot, next)} />;

  return (
    <>
      <PageHeader
        {...(shellPhone && { back: <IconButton icon={ArrowLeft} label="All autopilots" size="bar" onClick={list} /> })}
        title={<span className="truncate">{autopilot.title}</span>}
      >
        {writes && autopilot.status === "active" && <KitButton size="sm" kind="primary" busy={busy} onClick={() => void run()}>Run now</KitButton>}
        {writes && !phone && <KitButton size="sm" kind="quiet" onClick={edit}>Edit</KitButton>}
        <IconButton ref={more} icon={MoreHorizontal} label="Autopilot actions" size="nav" expanded={menu} haspopup="menu" onClick={() => setMenu(!menu)} />
        {menu && <ActionMenu anchor={more} label="Autopilot actions" items={[...(writes && phone ? [{ kind: "act", label: "Edit", onPick: edit } as const] : []), ...actions.items(autopilot, "page")]} onClose={() => setMenu(false)} />}
      </PageHeader>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <PageBody>
            <Blocks>
              <div data-head="">
                <Stack gap="xs">
                  <Text role="title" as="h1" wrap>{autopilot.title}</Text>
                  <Text tone="muted" as="p">{sentence(autopilot, who.name, triggers)}</Text>
                </Stack>
              </div>
              {autopilot.status === "paused" && <Notice {...(writes && { action: <KitButton size="sm" onClick={() => actions.setStatus(autopilot, "active")}>Resume</KitButton> })}>{pauseWords(autopilot.pauseReason, autopilot.assignee.type === "agent" ? (app.state.agents.find((one) => one.id === autopilot.assignee.id)?.name ?? "the agent") : "the squad", autopilot.assignee.type === "agent" ? keeperOfId(autopilot.assignee.id, app.state) : undefined)}</Notice>}
              {autopilot.status === "archived" && <Notice>Deleted. It fires no more; its history stays.</Notice>}
              {!autopilot.may.change && <Text role="small" tone="muted" as="p">Only its maker, its helpers, an owner or an admin changes this autopilot.</Text>}
              {!docked && <div data-end="row">{side}</div>}
              <Section title="Runbook">
                <DocText framed label="Runbook" value={autopilot.prompt} />
              </Section>
              <Triggers autopilot={autopilot} triggers={triggers} writes={writes} />
              <Section title="History">
                <Firings autopilotId={id} onOpen={setFired} />
              </Section>
              <Deliveries autopilot={autopilot} triggers={triggers} />
            </Blocks>
          </PageBody>
        </div>
        {docked && (
          <SidePane label="Properties" docked over={false} onClose={() => undefined}>
            {side}
          </SidePane>
        )}
      </div>
      {fired !== null && <FiringSheet key={fired.id} autopilotId={id} firing={fired} onClose={() => setFired(null)} />}
      {actions.dialog}
    </>
  );
}
