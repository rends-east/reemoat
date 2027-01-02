import type { Film } from "./Scene";

type Loaders = Record<string, () => Promise<{ default: Film }>>;

type Glob = { glob: (pattern: string, options?: { query: string }) => Loaders };

const films = (): Loaders => (import.meta as unknown as Glob).glob("./films/*.tsx");
const second = (): Loaders => (import.meta as unknown as Glob).glob("./films/*.tsx", { query: "?second" });
const third = (): Loaders => (import.meta as unknown as Glob).glob("./films/*.tsx", { query: "?third" });

const AGAIN = [
  { after: 1000, from: second },
  { after: 4000, from: third },
];

const held = new Map<string, Film>();
const asked = new Map<string, Promise<Film>>();

async function load(name: string): Promise<Film> {
  const path = `./films/${name}.tsx`;
  let from = films;
  for (let turn = 0; ; turn += 1) {
    try {
      const loader = from()[path];
      if (loader === undefined) throw new Error(name);
      return (await loader()).default;
    } catch (error) {
      const next = AGAIN[turn];
      if (next === undefined) throw error;
      await new Promise((done) => setTimeout(done, next.after));
      from = next.from;
    }
  }
}

export const heldFilm = (name: string): Film | null => held.get(name) ?? null;

export function fetchFilm(name: string): Promise<Film> {
  const known = asked.get(name);
  if (known !== undefined) return known;
  const pending = load(name).then((film) => {
    held.set(name, film);
    return film;
  });
  asked.set(name, pending);
  pending.catch(() => asked.delete(name));
  return pending;
}

const quiet = (run: () => void): void => {
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 4000 });
  else window.setTimeout(run, 600);
};

const saving = (): boolean => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

function fetchRest(names: string[]): void {
  const next = names.shift();
  if (next === undefined || saving()) return;
  const on = (): void => quiet(() => fetchRest(names));
  fetchFilm(next).then(on, on);
}

function warm(): void {
  if (!window.location.hash.startsWith("#/w/")) return void window.addEventListener("hashchange", warm, { once: true });
  const begin = (): void => quiet(() => fetchRest(Object.keys(films()).map((path) => path.slice("./films/".length, -".tsx".length))));
  if (document.readyState === "complete") begin();
  else window.addEventListener("load", begin, { once: true });
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function" && typeof window.location?.hash === "string") warm();
