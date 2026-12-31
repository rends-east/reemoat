import { isActive, type Machine, type Run, type Task } from "../types";

export const mayOpenSession = (machines: readonly Machine[], machineId: string): boolean => machines.some((one) => one.id === machineId && one.mine && one.online);

export function holdingRun(sessionId: string, tasks: readonly Task[], runs: ReadonlyMap<string, readonly Run[]>, others: readonly (Run | null)[] = []): Run | null {
  const known = new Map<string, Run>();
  for (const run of [...tasks.map((task) => task.run), ...others]) if (run !== null) known.set(run.id, run);
  for (const list of runs.values()) for (const run of list) known.set(run.id, run);
  return [...known.values()].find((run) => run.sessionId === sessionId && isActive(run)) ?? null;
}
