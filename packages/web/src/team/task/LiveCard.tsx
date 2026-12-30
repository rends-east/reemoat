import { Button, Confirm, Divider, FaceStack, Inline, LivePill, Popover, Stack, Text } from "@reemoat/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "../context";
import { useNow } from "../hooks";
import { AgentAvatar, duration } from "../parts";
import { mayStop, rightsOf } from "../roles";
import { isActive, type Run } from "../types";
import { LogWindow } from "./LogWindow";
import { hasLog, pillWords, runLine } from "./model";
import { placeOf } from "./feed";
import { TroubleLine, useTrouble } from "./trouble";

const HOVER_MS = 200;
const LEAVE_MS = 150;

/** The head's sign that work is going on, and the card of the runs behind it: on a press, or a pointer resting on it. */
export function LiveCard({ taskId, runs, compact }: { taskId: string; runs: readonly Run[]; compact: boolean }): ReactNode {
  const { store, state } = useApp();
  const live = runs.filter(isActive);
  const now = useNow(live.length > 0);
  const [open, setOpen] = useState<"hover" | "press" | null>(null);
  const [stopping, setStopping] = useState<Run | null>(null);
  const [log, setLog] = useState<Run | null>(null);
  const pill = useRef<HTMLButtonElement | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const wait = (ms: number, run: () => void): void => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(run, ms);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const agentOf = (run: Run) => state.agents.find((one) => one.id === run.agentId);
  const troubled = useTrouble();
  const rights = rightsOf(state.workspace?.role);
  const since = (run: Run): string => duration(now - (run.startedAt ?? run.queuedAt));
  const only = live.length === 1 ? live[0] : undefined;
  const faces = [...new Set(live.map((run) => run.agentId))].slice(0, 3);
  const goTo = (run: Run): void => {
    setOpen(null);
    store.box.point(taskId, placeOf(run, state.talk.get(taskId) ?? []));
  };

  return (
    <>
      {live.length > 0 && (
        <span
          className="flex min-w-0"
          onPointerEnter={(event) => {
            if (event.pointerType !== "mouse") return;
            if (open === null) wait(HOVER_MS, () => setOpen("hover"));
            else window.clearTimeout(timer.current);
          }}
          onPointerLeave={(event) => {
            if (event.pointerType !== "mouse") return;
            window.clearTimeout(timer.current);
            if (open === "hover") wait(LEAVE_MS, () => setOpen(null));
          }}
        >
          <LivePill
            ref={pill}
            compact={compact}
            expanded={open !== null}
            face={
              <FaceStack>
                {faces.map((id) => (
                  <AgentAvatar key={id} agent={state.agents.find((one) => one.id === id)} size={16} />
                ))}
              </FaceStack>
            }
            words={(only !== undefined ? troubled(only)?.words : undefined) ?? pillWords(live, (id) => state.agents.find((one) => one.id === id)?.name ?? "Agent")}
            {...(only !== undefined && troubled(only) === null && { time: since(only) })}
            onPress={() => {
              window.clearTimeout(timer.current);
              setOpen(open === "press" ? null : "press");
            }}
          />
          {open !== null && (
            <Popover anchor={pill} label="Runs going on" holds="content" width="22rem" align="right" onClose={() => setOpen(null)} {...(open === "hover" && { initialFocus: () => null })}>
              <Stack gap="xs">
                {live.map((run, at) => {
                  const agent = agentOf(run);
                  const trouble = troubled(run);
                  return (
                    <Stack key={run.id} gap="xs">
                      {at > 0 && <Divider />}
                      <Inline>
                        <AgentAvatar agent={agent} size={20} />
                        <Text weight={600}>{agent?.name ?? "Agent"}</Text>
                        {trouble === null && <Text role="small" tone="muted">{`${runLine(run).words} · ${since(run)}`}</Text>}
                      </Inline>
                      {trouble !== null && <TroubleLine trouble={trouble} agent={agent} />}
                      <Inline gap="2xs" controls="sm">
                        <Button size="sm" kind="quiet" flush="start" onClick={() => goTo(run)}>Go to run</Button>
                        {rights.runDetails && hasLog(run) && (
                          <Button
                            size="sm"
                            kind="quiet"
                            onClick={() => {
                              setOpen(null);
                              setLog(run);
                            }}
                          >
                            Full log
                          </Button>
                        )}
                        {mayStop(state.workspace?.role, state.me?.id, run, agent) && (
                          <Button
                            size="sm"
                            kind="danger"
                            disabled={run.cancelling}
                            onClick={() => {
                              setOpen(null);
                              setStopping(run);
                            }}
                          >
                            Stop
                          </Button>
                        )}
                      </Inline>
                    </Stack>
                  );
                })}
              </Stack>
            </Popover>
          )}
        </span>
      )}
      {stopping !== null && (
        <Confirm
          title="Stop this run?"
          confirm="Stop"
          danger
          onClose={() => setStopping(null)}
          onConfirm={() => {
            setStopping(null);
            void store.cancelRun(stopping.id);
          }}
        >
          It cannot be resumed.
        </Confirm>
      )}
      {log !== null && <LogWindow run={runs.find((one) => one.id === log.id) ?? log} onClose={() => setLog(null)} />}
    </>
  );
}
