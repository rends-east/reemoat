import { Copy, ExternalLink } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { errorText } from "../../http";
import { Button, Icon } from "../../ui/bits";
import { copyText } from "../../ui/clipboard";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { Modal } from "../parts";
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

  return (
    <section aria-label="Launches" className="mt-6">
      <h2 className="text-sm font-semibold">Launches</h2>
      <ul>
        {read.launches.map((launch) => {
          const url = openable(launch);
          const may = launch.canControl && launch.controllable && launch.pending === null;
          return (
            <li key={launch.id} className="border-b border-edge py-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 basis-40">
                  <span className="block font-medium wrap-anywhere">{launch.label}</span>
                  <span className="block text-xs text-muted wrap-anywhere">{stateWords(launch)}</span>
                </span>
                {url !== null && (
                  <>
                    <a href={url} target="_blank" rel="noreferrer noopener" title={url} className="tap inline-flex min-h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-brand">
                      <Icon as={ExternalLink} size={12} />
                      Open
                    </a>
                    {onlyThere(url) && <span className="text-xs text-muted">opens on {launch.machineName}</span>}
                  </>
                )}
                {launch.source === "config" && (
                  <Button size="sm" onClick={() => askLog(launch)} disabled={!launch.controllable || launch.pending !== null}>
                    Log
                  </Button>
                )}
                {may && (
                  <Button size="sm" onClick={() => said(api.ask(w, taskId, launch.id, "restart"))}>
                    Restart
                  </Button>
                )}
                {may && live(launch) && (
                  <Button size="sm" onClick={() => said(api.ask(w, taskId, launch.id, "stop"))}>
                    Stop
                  </Button>
                )}
              </div>
              {launch.excerpt !== "" && <pre className="mt-1 overflow-x-auto rounded-md bg-raised px-2 py-1 text-xs">{launch.excerpt}</pre>}
            </li>
          );
        })}
        {startable(read).map((one) => (
          <li key={`${one.machineId}/${one.repo}/${one.name}`} className="flex flex-wrap items-center gap-2 border-b border-edge py-2 text-sm">
            <span className="min-w-0 flex-1 basis-40">
              <span className="block font-medium wrap-anywhere">{one.label}</span>
              <span className="block text-xs text-muted wrap-anywhere">
                Declared on {one.machineName}
                {one.repo === "" ? "" : ` in ${one.repo}`}
                {one.online ? "" : ", which is not connected"}
              </span>
            </span>
            {one.canControl && one.online && (
              <Button size="sm" onClick={() => setStarting(one)}>
                Start
              </Button>
            )}
          </li>
        ))}
      </ul>
      {[...read.pending, ...read.failed].map((command) => (
        <p key={command.id} role="status" className={`mt-1 text-xs wrap-anywhere ${command.status === "pending" ? "text-muted" : "text-danger"}`}>
          {commandWords(command)}
        </p>
      ))}
      {starting !== null && (
        <Modal
          title={`Start ${starting.label}?`}
          onClose={() => setStarting(null)}
          footer={
            <>
              <Button size="sm" onClick={() => setStarting(null)}>Cancel</Button>
              <Button size="sm"
                tone="primary"
                onClick={() => {
                  setStarting(null);
                  said(api.start(w, taskId, { runId: starting.runId, repo: starting.repo, name: starting.name }));
                }}
              >
                Start
              </Button>
            </>
          }
        >
          <p className="text-sm wrap-anywhere">
            This command from the repository runs on {starting.machineName}
            {ownerWords(state.machines.find((one) => one.id === starting.machineId))}, with the rights of its owner and no sandbox.
          </p>
          <pre className="mt-2 max-h-60 overflow-auto rounded-md bg-raised px-3 py-2 text-xs whitespace-pre-wrap wrap-anywhere">{starting.start}</pre>
        </Modal>
      )}
      {log !== null && <LogDialog api={api} w={w} launch={log.launch} asked={log.command} onClose={() => setLog(null)} />}
    </section>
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
    <Modal
      wide
      title={`Log of ${launch.label}`}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" disabled={output === ""} onClick={() => void copyText(output).then((done) => toast(done ? "ok" : "error", done ? "Log copied" : "Copying failed"))}>
            <Icon as={Copy} size={14} />
            Copy
          </Button>
          <Button size="sm" onClick={onClose}>Close</Button>
        </>
      }
    >
      {command.status !== "succeeded" ? (
        <p role="status" className="text-sm text-muted wrap-anywhere">{commandWords(command)}</p>
      ) : (
        <pre className="max-h-[60vh] overflow-auto rounded-md bg-raised px-3 py-2 text-xs whitespace-pre-wrap wrap-anywhere">{output === "" ? "The log is empty." : output}</pre>
      )}
    </Modal>
  );
}
