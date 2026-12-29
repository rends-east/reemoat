/** The task opened from the inbox, where the inbox's keys act on it too. */
let from: string | null = null;

export const openedFromInbox = (): string | null => from;
export const fromInbox = (taskId: string | null): void => void (from = taskId);
