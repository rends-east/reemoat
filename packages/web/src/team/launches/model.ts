import type { Declared, Launch, LaunchCommand, TaskLaunches } from "./api";

const STATES: Record<Launch["state"], string> = {
  starting: "Starting",
  running: "Running",
  exited: "Ended by itself",
  stopped: "Stopped",
  unreachable: "Not reachable",
};

export const stateWords = (launch: Pick<Launch, "state" | "machineName" | "detail">): string =>
  `${STATES[launch.state]} on ${launch.machineName}${launch.detail === "" ? "" : `: ${launch.detail}`}`;

export const live = (launch: Pick<Launch, "state">): boolean => launch.state === "starting" || launch.state === "running" || launch.state === "unreachable";

function parsed(url: string): URL | null {
  try {
    const found = new URL(url);
    return found.protocol === "http:" || found.protocol === "https:" ? found : null;
  } catch {
    return null;
  }
}

/** Null for anything that is not a web address: it comes from a repository. */
export const openable = (launch: Pick<Launch, "url" | "state">): string | null => (live(launch) && parsed(launch.url) !== null ? launch.url : null);

/** `localhost` means the computer it runs on, and a browser is not known to be there. */
export function onlyThere(url: string): boolean {
  const host = parsed(url)?.hostname ?? "";
  return host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || host === "0.0.0.0" || /^127\./.test(host);
}

const DOING = { start: "Starting", stop: "Stopping", restart: "Restarting", logs: "Reading the log of" } as const;
const DONE = { start: "start", stop: "stop", restart: "restart", logs: "read the log of" } as const;

export const commandWords = (command: LaunchCommand): string =>
  command.code === "launch_changed"
    ? `${command.name} changed since it was last started.`
    : command.status === "pending"
    ? `${DOING[command.action]} ${command.name}…`
    : command.status === "expired"
      ? `The machine did not answer when asked to ${DONE[command.action]} ${command.name}.`
      : `Could not ${DONE[command.action]} ${command.name}: ${command.error}`;

/** What is declared and neither running there nor in a row that offers to restart it. */
export function startable(read: TaskLaunches): (Declared["items"][number] & Pick<Declared, "machineId" | "machineName" | "runId" | "online" | "canControl">)[] {
  return read.declared.flatMap(({ items, ...where }) =>
    items
      .filter((item) => !read.launches.some((one) => one.source === "config" && (live(one) || (one.canControl && one.controllable)) && one.machineId === where.machineId && one.repo === item.repo && one.name === item.name))
      .map((item) => ({ ...item, ...where })),
  );
}

export const anything = (read: TaskLaunches): boolean => read.launches.length + read.declared.length + read.pending.length + read.failed.length > 0;
