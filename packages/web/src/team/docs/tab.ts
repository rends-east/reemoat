/** A name for this tab that outlives a reload, held as a lock so that other tabs can tell it is open. */
const KEY = "reemoat.team.tab";
const LOCK = "reemoat.doc.tab.";

const fresh = (): string => Math.random().toString(36).slice(2, 10);

let mine: Promise<string> | null = null;

function claim(name: string): Promise<boolean> {
  if (navigator.locks === undefined) return Promise.resolve(true);
  return new Promise((resolve) => {
    void navigator.locks.request(LOCK + name, { ifAvailable: true }, (lock) => {
      resolve(lock !== null);
      // Held until the tab closes.
      return lock === null ? undefined : new Promise<void>(() => {});
    });
  });
}

export function tabName(): Promise<string> {
  mine ??= (async () => {
    let name = fresh();
    try {
      name = window.sessionStorage.getItem(KEY) ?? name;
    } catch {
      // A new name for this load.
    }
    // A duplicated tab starts with the other's name.
    if (!(await claim(name))) await claim((name = fresh()));
    try {
      window.sessionStorage.setItem(KEY, name);
    } catch {
      // Not remembered across a reload.
    }
    return name;
  })();
  return mine;
}

export async function openTabs(): Promise<ReadonlySet<string>> {
  const held = (await navigator.locks?.query())?.held ?? [];
  return new Set(held.flatMap((one) => (one.name?.startsWith(LOCK) === true ? [one.name.slice(LOCK.length)] : [])));
}
