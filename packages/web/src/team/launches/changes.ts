const listeners = new Set<(taskId: string) => void>();

/** Told by the feed's `launch.changed`. */
export const launchChanged = (taskId: string): void => listeners.forEach((listener) => listener(taskId));

export function onLaunchChanged(listener: (taskId: string) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
