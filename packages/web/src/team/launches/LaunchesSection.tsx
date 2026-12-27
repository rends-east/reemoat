import { Button as KitButton, Confirm, MoreMenu, type MenuItem, Dialog, DialogBody, DialogFoot, DialogHead, FormGroup, FormRow, Stack, Text } from "@reemoat/ui";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { errorText } from "../../http";
import { copyText } from "../../ui/clipboard";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import { realLaunches, type Launch, type LaunchApi, type LaunchCommand, type TaskLaunches } from "./api";
import { onLaunchChanged } from "./changes";
import { anything, commandWords, live, onlyThere, openable, startable, stateWords } from "./model";

const WHILE_WAITING_MS = 3_000;
const real = realLaunches();
type Startable = ReturnType<typeof startable>[number];

/** Servers and previews the task's runs brought up; nothing where there are none. */
export function LaunchesSection({ taskId, api = real }: { taskId: string; api?: LaunchApi }): ReactNode {
  const { state } = useApp();
  const w = state.workspace?.id ?? "";
  const shown = rightsOf(state.workspace?.role).write;
  const [read, setRead] = useState<TaskLaunches | null>(null);
  const [starting, setStarting] = useState<Startable | null>(null);
  const [log, setLog] = useState<{ launch: Launch; command: LaunchCommand } | null>(null);

  const load = useCallback((): void => {
    if (!shown) return;
    api.read(w, taskId).then(setRead, () => {
      // A server without launches has nothing to show here.
    });
  }, [api, w, taskId, shown]);
  useEffect(() => {
    load();
    return onLaunchChanged((task) => task === taskId && load());
  }, [load, taskId]);
  const waiting = (read?.pending.length ?? 0) > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(load, WHILE_WAITING_MS);
    return () => window.clearInterval(timer);
  }, [waiting, load]);

  if (read === null || !shown || !anything(read)) return null;
  const said = (sent: Promise<LaunchCommand>): void => {
    sent.then(load, (cause) => toast("error", errorText(cause)));
  };
  const askLog = (launch: Launch): void => {
    api.ask(w, taskId, launch.id, "logs").then(
      (command) => setLog({ launch, command }),
      (cause) => toast("error", errorText(cause)),
    );
  };

  const notes = [...read.pending, ...read.failed].map((command) => commandWords(command)).join(" ");
  return (
    <div className="mt-6">
    <FormGroup title="Launches" note={notes === "" ? undefined : notes}>
      {read.launches.flatMap((launch) => {
        const url = openable(launch);
        const may = launch.canControl && launch.controllable && launch.pending === null;
        const running = live(launch);
        const main = url !== null && running ? "open" : may ? "restart" : null;
        const items: MenuItem[] = [
          ...(launch.source === "config" ? [{ kind: "act", label: "Log", disabled: !launch.controllable || launch.pending !== null, onPick: () => askLog(launch) } satisfies MenuItem] : []),
          ...(may && main !== "restart" ? [{ kind: "act", label: "Restart", onPick: () => said(api.ask(w, taskId, launch.id, "restart")) } satisfies MenuItem] : []),
          ...(may && running ? [{ kind: "act", label: "Stop", danger: true, onPick: () => said(api.ask(w, taskId, launch.id, "stop")) } satisfies MenuItem] : []),
        ];
        return [
          <FormRow
            key={launch.id}
            label={
              <span className="flex min-w-0 flex-col">
                <span className="wrap-anywhere">{launch.label}</span>
                <span className="text-xs text-muted wrap-anywhere">{stateWords(launch)}{url !== null && onlyThere(url) ? `, opens on ${launch.machineName}` : ""}</span>
              </span>
            }
          >
            {main === "open" && url !== null && <a href={url} target="_blank" rel="noreferrer noopener" title={url} className="tap inline-flex min-h-9 items-center px-2 text-sm font-semibold underline underline-offset-2">Open</a>}
            {main === "restart" && <KitButton kind="secondary" size="sm" onClick={() => said(api.ask(w, taskId, launch.id, "restart"))}>Restart</KitButton>}
            {items.length > 0 && <MoreMenu label={`More for ${launch.label}`} items={items} />}
          </FormRow>,
          ...(launch.excerpt !== "" ? [<FormRow key={`${launch.id}-excerpt`} label={<pre className="max-w-full overflow-x-auto text-xs">{launch.excerpt}</pre>} />] : []),
        ];
      })}
      {startable(read).map((one) => (
        <FormRow
          key={`${one.machineId}/${one.repo}/${one.name}`}
          label={
            <span className="flex min-w-0 flex-col">
              <span className="wrap-anywhere">{one.label}</span>
              <span className="text-xs text-muted wrap-anywhere">
                Declared on {one.machineName}
                {one.repo === "" ? "" : ` in ${one.repo}`}
                {one.online ? "" : ", which is not connected"}
              </span>
            </span>
          }
        >
          {one.canControl && one.online && <KitButton kind="secondary" size="sm" flush="end" onClick={() => setStarting(one)}>Start</KitButton>}
        </FormRow>
      ))}
      {starting !== null && (
        <Confirm
          title={`Start ${starting.label}?`}
          confirm="Start"
          onClose={() => setStarting(null)}
          onConfirm={() => {
            setStarting(null);
            said(api.start(w, taskId, { runId: starting.runId, repo: starting.repo, name: starting.name }));
          }}
        >
          <Stack gap="xs">
            <Text as="p" wrap>
              This command from the repository runs on {starting.machineName}
              {ownerWords(state.machines.find((one) => one.id === starting.machineId))}, with the rights of its owner and no sandbox.
            </Text>
            <pre className="max-h-60 overflow-auto rounded-tile bg-fill px-3 py-2 text-xs whitespace-pre-wrap wrap-anywhere">{starting.start}</pre>
          </Stack>
        </Confirm>
      )}
      {log !== null && <LogDialog api={api} w={w} launch={log.launch} asked={log.command} onClose={() => setLog(null)} />}
    </FormGroup>
    </div>
  );
}

const ownerWords = (machine: { mine: boolean; ownerName?: string } | undefined): string =>
  machine === undefined ? "" : machine.mine ? ", your machine" : machine.ownerName === undefined ? "" : `, ${machine.ownerName}'s machine`;

function LogDialog({ api, w, launch, asked, onClose }: { api: LaunchApi; w: string; launch: Launch; asked: LaunchCommand; onClose: () => void }): ReactNode {
  const [command, setCommand] = useState(asked);
  useEffect(() => {
    if (command.status !== "pending") return;
    const timer = window.setTimeout(() => {
      api.command(w, command.id).then(setCommand, (cause) => setCommand({ ...command, status: "failed", error: errorText(cause) }));
    }, 1_000);
    return () => window.clearTimeout(timer);
  }, [api, w, command]);
  const output = command.output ?? "";
  return (
    <Dialog title={`Log of ${launch.label}`} width="lg" onClose={onClose}>
      <DialogHead />
      <DialogBody>
        {command.status !== "succeeded" ? (
          <Text role="small" tone="muted" as="p" wrap>{commandWords(command)}</Text>
        ) : (
          <pre className="max-h-[60vh] overflow-auto rounded-tile bg-fill px-3 py-2 text-xs whitespace-pre-wrap wrap-anywhere">{output === "" ? "The log is empty." : output}</pre>
        )}
      </DialogBody>
      <DialogFoot>
        <KitButton kind="quiet" onClick={onClose}>Close</KitButton>
        <KitButton kind="primary" disabled={output === ""} onClick={() => void copyText(output).then((done) => toast(done ? "ok" : "error", done ? "Log copied" : "Copying failed"))}>Copy</KitButton>
      </DialogFoot>
    </Dialog>
  );
}
