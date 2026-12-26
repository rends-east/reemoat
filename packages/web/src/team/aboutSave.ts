/** A text that saves itself after a pause and on leaving; no React, so the checks can run it. */
export const ABOUT_MAX = 2_000;
export const SAVE_AFTER_MS = 650;

export type SaveState = "idle" | "saving" | "saved" | "failed";

export function aboutSaver(held: string, save: (text: string) => Promise<void>, state: (next: SaveState) => void, failed: (cause: unknown) => void, after: number = SAVE_AFTER_MS) {
  let saved = held;
  let latest = held;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // One at a time, so an older text never lands after a newer one.
  let chain: Promise<void> = Promise.resolve();
  const flush = (): Promise<void> => {
    clearTimeout(timer);
    chain = chain.then(async () => {
      const text = latest;
      if (text === saved || text.length > ABOUT_MAX) return;
      state("saving");
      try {
        await save(text);
        saved = text;
        state("saved");
      } catch (cause) {
        state("failed");
        failed(cause);
      }
    });
    return chain;
  };
  return {
    flush,
    type(text: string): void {
      latest = text;
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), after);
    },
  };
}
