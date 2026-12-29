import { Button, Button as KitButton, Confirm, Dialog, DialogBody, DialogFoot, DialogHead, Dot, IconButton, MoreMenu, SideNote, SideRow, Stack, Text, type MenuItem } from "@reemoat/ui";
import { Play, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { errorText } from "../../http";
import { copyText } from "../../ui/clipboard";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { rightsOf } from "../roles";
import { realLaunches, type Launch, type LaunchApi, type LaunchCommand, type TaskLaunches } from "./api";
import { launchChanged, onLaunchChanged } from "./changes";
import { Fold } from "../task/Fold";
import { launchLine } from "../task/model";
import { anything, commandWords, live, openable, startable, stateWords } from "./model";

const WHILE_WAITING_MS = 3_000;
const real = realLaunches();
type Startable = ReturnType<typeof startable>[number];

/** Servers and previews the task's runs brought up, as last read; null where there are none to show. */
export function useLaunches(taskId: string, api: LaunchApi = real): TaskLaunches | null {
  const { state } = useApp();
  const w = state.workspace?.id ?? "";
  const shown = rightsOf(state.workspace?.role).write;
  const [read, setRead] = useState<{ taskId: string; read: TaskLaunches } | null>(null);

  const load = useCallback((): void => {
    if (!shown) return;
    api.read(w, taskId).then(
      (next) => setRead({ taskId, read: next }),
      () => {
        // A server without launches has nothing to show here.
      },
    );
  }, [api, w, taskId, shown]);
  useEffect(() => {
    load();
    return onLaunchChanged((task) => task === taskId && load());
  }, [load, taskId]);
  const own = shown && read !== null && read.taskId === taskId && anything(read.read) ? read.read : null;
  const waiting = (own?.pending.length ?? 0) > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(load, WHILE_WAITING_MS);
    return () => window.clearInterval(timer);
  }, [waiting, load]);
  return own;
}

const sameAs = (command: LaunchCommand, launch: { machineId: string; repo: string; name: string }): boolean => command.machineId === launch.machineId && command.repo === launch.repo && command.name === launch.name;

export function LaunchesSection({ taskId, read, api = real }: { taskId: string; read: TaskLaunches; api?: LaunchApi }): ReactNode {
  const { state } = useApp();
  const w = state.workspace?.id ?? "";
  const [starting, setStarting] = useState<Startable | null>(null);
  const [log, setLog] = useState<{ launch: Launch; command: LaunchCommand } | null>(null);
  // What this page asked for: one refused because the file changed opens the window with the new commands.
  const sent = useRef(new Set<string>());
  const said = (asked: Promise<LaunchCommand>): void => {
    asked.then(
      (command) => {
        sent.current.add(command.id);
        launchChanged(taskId);
        if (command.code === "launch_changed") shown(command);
      },
      (cause) => toast("error", errorText(cause)),
    );
  };
  const shown = (command: LaunchCommand): void => {
    sent.current.delete(command.id);
    api.read(w, taskId).then(
      (next) => {
        const at = next.declared.find((one) => one.machineId === command.machineId && one.items.some((item) => item.repo === command.repo && item.name === command.name));
        const item = at?.items.find((each) => each.repo === command.repo && each.name === command.name);
        if (at !== undefined && item !== undefined && at.canControl && at.online) setStarting({ ...item, machineId: at.machineId, machineName: at.machineName, runId: at.runId, online: at.online, canControl: at.canControl });
      },
      (cause) => toast("error", errorText(cause)),
    );
  };
  useEffect(() => {
    const refused = read.failed.find((one) => one.code === "launch_changed" && sent.current.has(one.id));
    if (refused !== undefined) shown(refused);
    // `shown` is new on every render; only what was read decides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read]);
  const askLog = (launch: Launch): void => {
    api.ask(w, taskId, launch.id, "logs").then(
      (command) => setLog({ launch, command }),
      (cause) => toast("error", errorText(cause)),
    );
  };
  const commands = [...read.pending, ...read.failed];
  const declared = startable(read);
  // A command that no row stands for is said on its own, so that it is not lost.
  const orphans = commands.filter((one) => !read.launches.some((launch) => sameAs(one, launch)) && !declared.some((item) => sameAs(one, item)));

  return (
    <Fold id="launches" title="Launches">
      {read.launches.map((launch) => {
        const url = openable(launch);
        const may = launch.canControl && launch.controllable && launch.pending === null;
        const running = live(launch);
        const main = url !== null && running ? "open" : may ? "restart" : null;
        const items: MenuItem[] = [
          ...(launch.source === "config" ? [{ kind: "act", label: "Log", disabled: !launch.controllable || launch.pending !== null, onPick: () => askLog(launch) } satisfies MenuItem] : []),
          ...(may && main !== "restart" ? [{ kind: "act", label: "Restart", onPick: () => said(api.ask(w, taskId, launch.id, "restart")) } satisfies MenuItem] : []),
          ...(may && running ? [{ kind: "act", label: "Stop", danger: true, onPick: () => said(api.ask(w, taskId, launch.id, "stop")) } satisfies MenuItem] : []),
        ];
        const line = launchLine(launch, commands.find((one) => sameAs(one, launch)));
        return (
          <SideRow
            key={launch.id}
            mark={<Dot tone={running ? "live" : "faint"} />}
            title={<span title={`${launch.label}: ${stateWords(launch)}`}>{launch.label}</span>}
            {...(line === null ? {} : { line: <span title={line.words}>{line.words}</span>, tone: line.tone })}
            end={
              main === "open" && url !== null ? (
                <Button kind="quiet" size="sm" href={url} external title={url}>Open</Button>
              ) : main === "restart" ? (
                <IconButton icon={RotateCcw} label={`Restart ${launch.label}`} onClick={() => said(api.ask(w, taskId, launch.id, "restart"))} />
              ) : undefined
            }
            {...(items.length > 0 ? { more: <MoreMenu label={`More for ${launch.label}`} items={items} /> } : {})}
          />
        );
      })}
      {declared.map((one) => {
        const command = commands.find((each) => sameAs(each, one));
        const where = `${one.machineName}${one.repo === "" ? "" : ` · ${one.repo}`}${one.online ? "" : ", not connected"}`;
        return (
          <SideRow
            key={`${one.machineId}/${one.repo}/${one.name}`}
            mark={<Dot tone="faint" />}
            title={<span title={`${one.label}: declared on ${where}`}>{one.label}</span>}
            line={command === undefined ? where : commandWords(command)}
            tone={command !== undefined && command.status !== "pending" ? "danger" : "muted"}
            {...(one.canControl && one.online ? { end: <IconButton icon={Play} label={`Start ${one.label}`} onClick={() => setStarting(one)} /> } : {})}
          />
        );
      })}
      {orphans.map((one) => <SideNote key={one.id} title={commandWords(one)} tone={one.status === "pending" ? "muted" : "danger"}>{commandWords(one)}</SideNote>)}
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
            <Command label="Start">{starting.start}</Command>
            {starting.stop !== undefined && <Command label="Stop">{starting.stop}</Command>}
          </Stack>
        </Confirm>
      )}
      {log !== null && <LogDialog api={api} w={w} launch={log.launch} asked={log.command} onClose={() => setLog(null)} />}
    </Fold>
  );
}

/** One of the file's commands as it will run, under its name. */
const Command = ({ label, children }: { label: string; children: string }): ReactNode => (
  <>
    <Text role="caption" tone="muted" as="p">{label}</Text>
    <pre className="max-h-60 overflow-auto rounded-tile bg-fill px-bar-3 py-2 text-xs whitespace-pre-wrap wrap-anywhere">{children}</pre>
  </>
);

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
          <pre className="max-h-[60vh] overflow-auto rounded-tile bg-fill px-bar-3 py-2 text-xs whitespace-pre-wrap wrap-anywhere">{output === "" ? "The log is empty." : output}</pre>
        )}
      </DialogBody>
      <DialogFoot>
        <KitButton kind="quiet" onClick={onClose}>Close</KitButton>
        <KitButton kind="primary" disabled={output === ""} onClick={() => void copyText(output).then((done) => toast(done ? "ok" : "error", done ? "Log copied" : "Copying failed"))}>Copy</KitButton>
      </DialogFoot>
    </Dialog>
  );
}
