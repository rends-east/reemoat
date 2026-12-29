/** Three texts into one, by lines: what one side changed is taken, and null where the two changed the same place differently. */

interface Hunk {
  /** The lines of the base it takes away, and what stands there instead. */
  start: number;
  end: number;
  lines: string[];
}

/** Past this many differing lines the middle counts as one change. */
const MAX_DIFF = 1500;

/** The pairs of equal lines of a shortest edit (Myers); null past the bound. */
function common(a: readonly string[], b: readonly string[]): [number, number][] | null {
  const n = a.length;
  const m = b.length;
  const most = Math.min(n + m, MAX_DIFF);
  const off = most + 1;
  const reach = new Int32Array(2 * most + 3);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= most; d += 1) {
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && reach[off + k - 1]! < reach[off + k + 1]!) ? reach[off + k + 1]! : reach[off + k - 1]! + 1;
      while (x < n && x - k < m && a[x] === b[x - k]) x += 1;
      reach[off + k] = x;
      if (x >= n && x - k >= m) {
        trace.push(reach.slice(off - d, off + d + 1));
        return walk(trace, n, m);
      }
    }
    trace.push(reach.slice(off - d, off + d + 1));
  }
  return null;
}

/** Back along the path, gathering the lines that were stepped over together. */
function walk(trace: readonly Int32Array[], n: number, m: number): [number, number][] {
  const out: [number, number][] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d > 0; d -= 1) {
    const before = trace[d - 1]!;
    const at = (k: number): number => before[k + d - 1] ?? 0;
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const from = down ? at(k + 1) : at(k - 1);
    const start = down ? from : from + 1;
    while (x > start) out.push([--x, --y]);
    x = from;
    y = from - (down ? k + 1 : k - 1);
  }
  while (x > 0 && y > 0) out.push([--x, --y]);
  return out.reverse();
}

function changes(base: readonly string[], other: readonly string[]): Hunk[] {
  let head = 0;
  while (head < base.length && head < other.length && base[head] === other[head]) head += 1;
  let tail = 0;
  while (tail < base.length - head && tail < other.length - head && base[base.length - 1 - tail] === other[other.length - 1 - tail]) tail += 1;
  const a = base.slice(head, base.length - tail);
  const b = other.slice(head, other.length - tail);
  if (a.length === 0 && b.length === 0) return [];
  const pairs = common(a, b) ?? [];
  const out: Hunk[] = [];
  let [i, j] = [0, 0];
  for (const [x, y] of [...pairs, [a.length, b.length] as const]) {
    if (x > i || y > j) out.push({ start: head + i, end: head + x, lines: b.slice(j, y) });
    [i, j] = [x + 1, y + 1];
  }
  return compact(base, out);
}

/** Blank lines all match, so one change comes out as two; an insertion that can slide back to the one before is its end. */
function compact(base: readonly string[], all: readonly Hunk[]): Hunk[] {
  const out: Hunk[] = [];
  for (const one of all) {
    const before = out.at(-1);
    let { start, lines } = one;
    while (before !== undefined && one.start === one.end && start > before.end && base[start - 1] === lines.at(-1)) {
      lines = [lines.at(-1)!, ...lines.slice(0, -1)];
      start -= 1;
    }
    if (before !== undefined && start === before.end) out[out.length - 1] = { start: before.start, end: one.end === one.start ? before.end : one.end, lines: [...before.lines, ...lines] };
    else out.push(one);
  }
  return out;
}

/** Every place the same change can be said to stand: among equal lines an insertion or a removal slides. Latest first. */
function places(base: readonly string[], one: Hunk, low: number, high: number): Hunk[] {
  const slide = (from: Hunk, by: 1 | -1): Hunk | null => {
    const { start, end, lines } = from;
    if (by === 1 ? end >= high : start <= low) return null;
    if (start === end) {
      if (by === 1) return base[start] === lines[0] ? { start: start + 1, end: end + 1, lines: [...lines.slice(1), lines[0]!] } : null;
      return base[start - 1] === lines.at(-1) ? { start: start - 1, end: end - 1, lines: [lines.at(-1)!, ...lines.slice(0, -1)] } : null;
    }
    if (lines.length > 0) return null;
    const same = by === 1 ? base[start] === base[end] : base[start - 1] === base[end - 1];
    return same ? { start: start + by, end: end + by, lines } : null;
  };
  let last = one;
  for (let next = slide(last, 1); next !== null; next = slide(last, 1)) last = next;
  const out = [last];
  for (let next = slide(last, -1); next !== null && out.length < 64; next = slide(next, -1)) out.push(next);
  return out;
}

const movable = (base: readonly string[], all: readonly Hunk[]): Hunk[][] =>
  all.map((one, at) => places(base, one, at === 0 ? 0 : all[at - 1]!.end + 1, at === all.length - 1 ? base.length : all[at + 1]!.start - 1));

const touch = (a: Hunk, b: Hunk): boolean => a.start <= b.end && b.start <= a.end;

const alike = (a: Hunk, b: Hunk): boolean => a.start === b.start && a.end === b.end && a.lines.length === b.lines.length && a.lines.every((line, at) => line === b.lines[at]);

export function merge(base: string, mine: string, theirs: string): string | null {
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  // Split at "\n" alone: a "\r" stays with its line, and a missing last line end stays missing.
  const lines = base.split("\n");
  const ours = movable(lines, changes(lines, mine.split("\n")));
  const their = movable(lines, changes(lines, theirs.split("\n")));
  const taken: Hunk[] = ours.map((one) => one[0]!);
  const added: Hunk[] = [];
  let from = 0;
  for (const options of their) {
    const [low, high] = [options.at(-1)!.start, options[0]!.end];
    while (from < ours.length && ours[from]![0]!.end < low) from += 1;
    const near: number[] = [];
    for (let at = from; at < ours.length && ours[at]!.at(-1)!.start <= high; at += 1) near.push(at);
    // Made by both: taken once.
    if (near.some((at) => ours[at]!.some((one) => options.some((other) => alike(one, other))))) continue;
    const placed = options.find((other) => near.every((at) => ours[at]!.some((one) => !touch(one, other))));
    if (placed === undefined) return null;
    for (const at of near) if (touch(taken[at]!, placed)) taken[at] = ours[at]!.find((one) => !touch(one, placed))!;
    added.push(placed);
  }
  const all = [...taken, ...added].sort((a, b) => a.start - b.start || a.end - b.end);
  if (all.some((one, at) => at > 0 && touch(all[at - 1]!, one))) return null;
  const out: string[] = [];
  let done = 0;
  for (const one of all) {
    for (let at = done; at < one.start; at += 1) out.push(lines[at]!);
    for (const line of one.lines) out.push(line);
    done = one.end;
  }
  for (let at = done; at < lines.length; at += 1) out.push(lines[at]!);
  return out.join("\n");
}
