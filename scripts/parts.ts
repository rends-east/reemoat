/**
 * The parts a driver runs: all of them, the ones named, or `2/4`, the second of four shares that together are all of them.
 * `slow` says about how many seconds a part takes, so that shares end together; one not in it counts as a second.
 */
export function partsOf(all: readonly string[], args: readonly string[], slow: Readonly<Record<string, number>> = {}): string[] {
  const share = args.length === 1 ? /^(\d+)\/(\d+)$/.exec(args[0] ?? "") : null;
  if (share === null) {
    const unknown = args.filter((name) => !all.includes(name));
    if (unknown.length > 0) throw new Error(`no part called ${unknown.join(", ")}; there are ${all.join(", ")}`);
    return args.length === 0 ? [...all] : all.filter((name) => args.includes(name));
  }
  const [at, of] = [Number(share[1]), Number(share[2])];
  if (at < 1 || at > of) throw new Error(`there is no share ${args[0]}`);
  const weigh = (name: string): number => slow[name] ?? 1;
  const loads = Array.from({ length: of }, () => 0);
  const mine = new Set<string>();
  // The heaviest first, each to the lightest share: `sort` is stable, so every runner divides them alike.
  for (const name of [...all].sort((a, b) => weigh(b) - weigh(a))) {
    const lightest = loads.indexOf(Math.min(...loads));
    loads[lightest] = (loads[lightest] ?? 0) + weigh(name);
    if (lightest === at - 1) mine.add(name);
  }
  return all.filter((name) => mine.has(name));
}
