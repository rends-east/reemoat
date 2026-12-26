/** Which parts of an agent's own CLI arguments read as secrets: by the flag or header naming them, or by their shape. */

const NAMED = /(key|token|secret|password|passwd|pwd|credentials?|bearer|cookie|auth|authorization)$/i;
const FLAG = /^--?[\w.-]+$/;
const SHAPES = [
  /(?<=^--?[\w.-]*(?:key|token|secret|password|passwd|pwd|credentials?|bearer|cookie|auth)=).+$/gis,
  /(?<=(?:authorization|api-key|apikey|cookie|token|secret)\s*:\s*(?:(?:bearer|basic|token)\s+)?)(?!(?:bearer|basic|token)\s)[^\s].*$/gi,
  /(?<=^[A-Za-z_]\w*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD)=).+$/gis,
  /(?<=:\/\/[^/\s:@]*:)[^/\s@]+(?=@)/g,
  /(?:sk-[\w-]{8,}|gh[pousr]_\w{16,}|github_pat_\w{16,}|xox[abprs]-[\w-]{8,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|glpat-[\w-]{16,}|rt_[\w-]{30,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]+)/g,
];

export const SECRET_MASK = "****";

/** The secret stretches of one argument, in order and apart. */
function spans(arg: string, before: string | undefined): [number, number][] {
  if (before !== undefined && FLAG.test(before) && NAMED.test(before) && !arg.startsWith("-") && arg !== "") return [[0, arg.length]];
  const found: [number, number][] = [];
  for (const shape of SHAPES) {
    for (const match of arg.matchAll(shape)) found.push([match.index, match.index + match[0].length]);
  }
  found.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [from, to] of found) {
    const last = merged.at(-1);
    if (last !== undefined && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

export function maskArgs(args: readonly string[]): string[] {
  return args.map((arg, i) => spans(arg, args[i - 1]).reduceRight((out, [from, to]) => out.slice(0, from) + SECRET_MASK + out.slice(to), arg));
}

export function argSecrets(args: readonly string[]): string[] {
  return args.flatMap((arg, i) => spans(arg, args[i - 1]).map(([from, to]) => arg.slice(from, to)));
}

/** `****` where a secret was keeps the held argument; null where it matches none. */
export function unmaskArgs(wanted: readonly string[], held: readonly string[]): string[] | null {
  const shown = maskArgs(held);
  const used = new Set<number>();
  const out: string[] = [];
  for (const [i, arg] of wanted.entries()) {
    if (!arg.includes(SECRET_MASK)) {
      out.push(arg);
      continue;
    }
    const fits = (j: number): boolean => !used.has(j) && shown[j] === arg && (arg !== SECRET_MASK || wanted[i - 1] === held[j - 1]);
    const j = fits(i) ? i : shown.findIndex((_, at) => fits(at));
    if (j < 0) return null;
    used.add(j);
    out.push(held[j] as string);
  }
  return out;
}
