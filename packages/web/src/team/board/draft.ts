/** What was typed in New task and New project, kept on the device by workspace and person. */
export const taskDraftKey = (w: string, me: string): string => `reemoat.team.draft.${w}.${me}`;
export const projectDraftKey = (w: string, me: string): string => `reemoat.team.draft.project.${w}.${me}`;

export function readDraft<T extends object>(key: string): Partial<T> | null {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(key) ?? "null");
    return typeof stored === "object" && stored !== null ? (stored as Partial<T>) : null;
  } catch {
    return null;
  }
}

export function writeDraft(key: string, value: object | null): void {
  try {
    if (value === null || Object.keys(value).length === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The draft lasts as long as the window does.
  }
}

export const hasTaskDraft = (w: string, me: string): boolean => readDraft(taskDraftKey(w, me)) !== null;
