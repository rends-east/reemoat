import { ArrowLeft } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { errorText } from "../../http";
import { Button, Empty, FIELD, IconButton, Skeleton } from "../../ui/bits";
import { useApp } from "../context";
import { PageBody } from "../parts";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import type { WakeQuery } from "./api";
import { Pick } from "./Fields";
import { useAuto } from "./hooks";
import type { Wakeup } from "./types";
import { WakeForm } from "./WakeForm";
import { Rule } from "./Wakeups";

const PAGE = 50;
const named = (all: string, names: Record<string, string>): { value: string; label: string }[] => [{ value: "", label: all }, ...Object.entries(names).map(([value, label]) => ({ value, label }))];
const STATE = named("Any state", { active: "On", paused: "Paused", disabled: "Turned off", ended: "Ended" });
const KIND = named("Any kind", { event: "When something happens", at: "Once", recurring: "Repeated" });
const SOURCE = named("Set by anybody", { member: "Set by a person", agent: "Set by an agent" });

/** Every task's wake-ups in one place. */
export function WakeupList(): ReactNode {
  const { store, state } = useApp();
  const auto = useAuto();
  const w = state.workspace?.id ?? "";
  const [query, setQuery] = useState<WakeQuery>({ state: "", kind: "", source: "", agentId: "", q: "", limit: PAGE, offset: 0 });
  const [found, setFound] = useState<{ wakeups: Wakeup[]; total: number } | { error: string } | null>(null);
  const [editing, setEditing] = useState<Wakeup | null>(null);
  const [tick, setTick] = useState(0);
  const narrow = (patch: Partial<WakeQuery>): void => setQuery((held) => ({ ...held, offset: 0, ...patch }));
  const reload = (): void => setTick((held) => held + 1);
  useEffect(() => {
    let live = true;
    store.client.automation.allWakeups(w, query).then(
      (read) => live && setFound(read),
      (cause) => live && setFound({ error: errorText(cause) }),
    );
    return () => {
      live = false;
    };
  }, [store, w, query, tick, auto.ticks]);
  const list = found !== null && "wakeups" in found ? found : null;
  const task = editing === null ? undefined : state.tasks.find((one) => one.id === editing.taskId);

  return (
    <>
      <PageHeader title="Wake-ups" back={<IconButton icon={ArrowLeft} label="All autopilots" size="bar" onClick={() => go(href.section("automations"))} />} />
      <PageBody>
        <div className="mb-3 grid gap-2 sm:grid-cols-2">
          <Pick label="State" items={STATE} value={query.state} onChange={(next) => narrow({ state: next })} />
          <Pick label="Kind" items={KIND} value={query.kind} onChange={(next) => narrow({ kind: next })} />
          <Pick label="Source" items={SOURCE} value={query.source} onChange={(next) => narrow({ source: next })} />
          <Pick label="Agent" items={[{ value: "", label: "Any agent" }, ...state.agents.map((one) => ({ value: one.id, label: one.name }))]} value={query.agentId} onChange={(next) => narrow({ agentId: next })} />
          <input aria-label="Find in instructions" placeholder="Find in instructions" maxLength={256} value={query.q} onChange={(event) => narrow({ q: event.target.value })} className={`min-w-0 sm:col-span-2 ${FIELD}`} />
        </div>
        {found !== null && "error" in found ? (
          <Empty failed action={<Button size="sm" onClick={reload}>Retry</Button>}>{found.error}</Empty>
        ) : list === null ? (
          <Skeleton rows={4} />
        ) : list.wakeups.length === 0 ? (
          <Empty>No wake-up is like that. One is added on a task.</Empty>
        ) : (
          <>
            <ul className="divide-y divide-edge rounded-lg border border-edge">
              {list.wakeups.map((rule) => {
                const of = state.tasks.find((one) => one.id === rule.taskId);
                return of === undefined ? null : <Rule key={rule.id} task={of} rule={rule} onEdit={() => setEditing(rule)} after={reload} />;
              })}
            </ul>
            {list.total > PAGE && (
              <div className="mt-2 flex items-center gap-2 text-xs text-muted">
                <Button size="sm" tone="ghost" disabled={query.offset === 0} onClick={() => narrow({ offset: Math.max(0, query.offset - PAGE) })}>Previous</Button>
                <span>
                  {query.offset + 1}–{query.offset + list.wakeups.length} of {list.total}
                </span>
                <Button size="sm" tone="ghost" disabled={query.offset + PAGE >= list.total} onClick={() => narrow({ offset: query.offset + PAGE })}>Next</Button>
              </div>
            )}
          </>
        )}
      </PageBody>
      {editing !== null && task !== undefined && (
        <WakeForm
          task={task}
          old={editing}
          onClose={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </>
  );
}
