const KEY = "reemoat.team.tab";
const LOCK = "reemoat.doc.tab.";

const fresh = (): string => Math.random().toString(36).slice(2, 10);

let mine: Promise<string> | null = null;

function claim(name: string): Promise<boolean> {
  if (navigator.locks === undefined) return Promise.resolve(true);
  return new Promise((resolve) => {
    void navigator.locks.request(LOCK + name, { ifAvailable: true }, (lock) => {
      resolve(lock !== null);
      return lock === null ? undefined : new Promise<void>(() => {});
    });
  });
}

export function tabName(): Promise<string> {
  mine ??= (async () => {
    let name = fresh();
    try {
      name = window.sessionStorage.getItem(KEY) ?? name;
    } catch {}
    if (!(await claim(name))) await claim((name = fresh()));
    try {
      window.sessionStorage.setItem(KEY, name);
    } catch {}
    return name;
  })();
  return mine;
}

export async function openTabs(): Promise<ReadonlySet<string>> {
  const held = (await navigator.locks?.query())?.held ?? [];
  return new Set(held.flatMap((one) => (one.name?.startsWith(LOCK) === true ? [one.name.slice(LOCK.length)] : [])));
}
