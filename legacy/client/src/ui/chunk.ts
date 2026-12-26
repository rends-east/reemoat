import { lazy, type ComponentType, type LazyExoticComponent } from "react";

export interface Chunk<P> {
  Screen: LazyExoticComponent<ComponentType<P>>;
  load: () => Promise<unknown>;
}

/** A screen outside the first load. Once its code is here, the render that asks draws it: what React has once waited for, it keeps behind 300 ms of fallback (Q3.768). */
export function chunk<P>(fetch: () => Promise<ComponentType<P>>): Chunk<P> {
  type Got = { default: ComponentType<P> };
  let held: Got | null = null;
  let asked: Promise<Got> | null = null;
  const load = (): Promise<Got> =>
    (asked ??= fetch().then(
      (screen) => (held = { default: screen }),
      (error: unknown) => {
        asked = null;
        throw error;
      },
    ));
  // React reads a thenable that settles as it is subscribed to as settled already.
  const here = (got: Got): Promise<Got> => ({ then: (done: (got: Got) => void) => done(got) }) as unknown as Promise<Got>;
  return { Screen: lazy(() => (held === null ? load() : here(held))), load };
}

const WARM_EVERY_MS = 400;

/** Before anything asks: one at a time, out of the way of what is on screen. A failure is left to the press that needs it. */
export async function warm(chunks: readonly Pick<Chunk<never>, "load">[]): Promise<void> {
  for (const one of chunks) {
    await one.load().catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, WARM_EVERY_MS));
  }
}
