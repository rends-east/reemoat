import { isActive, type Machine, type Run, type Task } from "../types";

/** A session is offered to its machine's owner alone, while the machine is online. */
export const mayOpenSession = (machines: readonly Machine[], machineId: string): boolean => machines.some((one) => one.id === machineId && one.mine && one.online);

/** The live run of the server that holds a session, among the runs this page knows. */
export function holdingRun(sessionId: string, tasks: readonly Task[], runs: ReadonlyMap<string, readonly Run[]>, others: readonly (Run | null)[] = []): Run | null {
  const known = new Map<string, Run>();
  for (const run of [...tasks.map((task) => task.run), ...others]) if (run !== null) known.set(run.id, run);
  // The fuller list of an opened task is the fresher word on its runs.
  for (const list of runs.values()) for (const run of list) known.set(run.id, run);
  return [...known.values()].find((run) => run.sessionId === sessionId && isActive(run)) ?? null;
}
