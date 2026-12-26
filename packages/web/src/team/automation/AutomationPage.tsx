import { ArrowLeft, Plus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, Empty, Icon, IconButton, Skeleton } from "../../ui/bits";
import { CHECKBOX } from "../../ui/kit/Field";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { wakeWords } from "../inbox";
import { PageBody } from "../parts";
import { Section } from "../people/TeamPage";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { AutopilotPage } from "./AutopilotPage";
import { ScheduleFields } from "./Fields";
import { createBody, draftOf, draftProblem, type Draft } from "./form";
import { AutopilotFields } from "./AutopilotFields";
import { useAuto } from "./hooks";
import type { ListedAutopilot } from "./types";
import { blankSchedule, FIRING_WORD, groupAutopilots, ownZone, STATUS_WORD, toCron, triggerWords } from "./words";

export function AutomationPage({ page, id }: { page: string; id: string | null }): ReactNode {
  if (page === "a" && id !== null) return <AutopilotPage key={id} id={id} />;
  return page === "new" ? <NewAutopilot /> : <Autopilots />;
}

const make = (): void => go(href.page("automations", "new"));

function Autopilots(): ReactNode {
  const { store } = useApp();
  const auto = useAuto();
  useEffect(() => void store.automation.load(), [store]);
  useEffect(() => void store.automation.schedules(), [store, auto.list]);
  const groups = groupAutopilots(auto.list ?? []);
  return (
    <>
      <PageHeader title="Automation">
        <IconButton icon={Plus} label="New autopilot" size="nav" onClick={make} />
      </PageHeader>
      <PageBody>
        {auto.list === null ? (
          auto.failed ? (
            <Empty failed action={<Button onClick={() => void store.automation.load()}>Retry</Button>}>The autopilots did not load.</Empty>
          ) : (
            <Skeleton rows={4} />
          )
        ) : groups.length === 0 ? (
          <Empty action={<Button onClick={make}>New autopilot</Button>}>An autopilot gives an agent work on a schedule, on a webhook, or when you press.</Empty>
        ) : (
          groups.map((group, at) => (
            <Section key={group.title} title={group.title} first={at === 0}>
              <ul className="divide-y divide-edge rounded-lg border border-edge">
                {group.items.map((one) => (
                  <Row key={one.id} one={one} />
                ))}
              </ul>
            </Section>
          ))
        )}
      </PageBody>
    </>
  );
}

function Row({ one }: { one: ListedAutopilot }): ReactNode {
  const auto = useAuto();
  const detail = auto.details.get(one.id);
  const schedules =
    typeof detail === "object" ? detail.triggers.flatMap((each) => (each.kind === "schedule" && each.enabled && each.cron !== null ? [{ cron: each.cron, timezone: each.timezone }] : [])) : null;
  return (
    <li>
      <a href={href.autopilot(one.id)} className="tap flex flex-col gap-0.5 px-3 py-2 hover:bg-raised">
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{one.title}</span>
          <span className="shrink-0 text-xs text-muted">{STATUS_WORD[one.status]}</span>
        </span>
        <span className="truncate text-xs text-muted">{triggerWords(one.triggerKinds, schedules)}</span>
        <span className="flex min-w-0 flex-wrap gap-x-3 text-2xs text-faint">
          {one.nextRunAt !== null && <span>Next {wakeWords(one.nextRunAt)}</span>}
          <span className={one.lastStatus === "failed" ? "font-medium text-danger" : ""}>
            {one.lastStatus === null ? "Never run" : `Last: ${FIRING_WORD[one.lastStatus].toLowerCase()}${one.lastRunAt === null ? "" : `, ${wakeWords(one.lastRunAt)}`}`}
          </span>
        </span>
      </a>
    </li>
  );
}

function NewAutopilot(): ReactNode {
  const { store, state } = useApp();
  const [draft, setDraft] = useState<Draft>(() => draftOf(null));
  const [scheduled, setScheduled] = useState(true);
  const [schedule, setSchedule] = useState(blankSchedule);
  const [zone, setZone] = useState(ownZone);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problem = draftProblem(draft);

  const create = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined || problem !== null || busy) return;
    setBusy(true);
    setError(null);
    const api = store.client.automation;
    try {
      // Asked first, so that a bad line makes nothing.
      if (scheduled) await api.cronPreview(w, toCron(schedule), zone.trim());
      const made = await api.create(w, createBody(draft));
      if (scheduled) {
        await api.createTrigger(w, made.id, { kind: "schedule", cron: toCron(schedule), timezone: zone.trim() }).catch((cause) => {
          toast("error", `The autopilot was made, its schedule was not: ${errorText(cause)}`);
        });
      }
      void store.automation.load();
      go(href.autopilot(made.id));
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(errorText(cause));
    }
  };

  return (
    <>
      <PageHeader title="New autopilot" back={<IconButton icon={ArrowLeft} label="All autopilots" size="bar" onClick={() => go(href.section("automations"))} />} />
      <PageBody>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <AutopilotFields draft={draft} writes onChange={setDraft} />
          <Section title="Schedule">
            <label className="mb-2 flex min-h-9 items-center gap-2 text-sm">
              <input type="checkbox" className={CHECKBOX} checked={scheduled} onChange={(event) => setScheduled(event.target.checked)} />
              <span>Run it on a schedule</span>
            </label>
            {scheduled && <ScheduleFields value={schedule} timezone={zone} onChange={setSchedule} onZone={setZone} />}
            <p className="mt-2 text-xs text-faint">A webhook can be added once it is made.</p>
          </Section>
          {error !== null && <p role="alert" className="mt-3 text-xs text-danger">{error}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button type="submit" tone="primary" disabled={problem !== null || busy}>
              <Icon as={Plus} size={14} />
              Create
            </Button>
            {problem !== null && <span className="text-xs text-faint">{problem}</span>}
          </div>
        </form>
      </PageBody>
    </>
  );
}
