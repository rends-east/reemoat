import { check } from "./webcheck.env.js";

const { merge } = await import("../src/team/docs/merge.js");

process.stdout.write("\nthe team page: two people's changes to one document\n");

const cases: [string, string, string, string, string | null][] = [
  ["nobody changed it", "a\n", "a\n", "a\n", "a\n"],
  ["only mine", "a\nb\n", "a\nB\n", "a\nb\n", "a\nB\n"],
  ["only theirs", "a\nb\n", "a\nb\n", "A\nb\n", "A\nb\n"],
  ["different paragraphs", "one\n\ntwo\n\nthree\n", "one\n\ntwo\n\nthree mine\n", "one theirs\n\ntwo\n\nthree\n", "one theirs\n\ntwo\n\nthree mine\n"],
  ["the same change on both sides is taken once", "a\nb\n", "a\nX\n", "a\nX\n", "a\nX\n"],
  ["one line changed two ways", "a\nb\nc\n", "a\nX\nc\n", "a\nY\nc\n", null],
  ["mine changed what they deleted", "a\n\nb\n\nc\n", "a\n\nb more\n\nc\n", "a\n\nc\n", null],
  ["two endings written in one place", "a\n", "a\nmine\n", "a\ntheirs\n", null],
  ["a section added at the end while the middle is typed in", "# p\n\n- [ ] x\n\nend", "# p\n\n- [ ] x w1\n\nend", "# p\n\n- [ ] x\n\nend\n\n## After\n\nTell", "# p\n\n- [ ] x w1\n\nend\n\n## After\n\nTell"],
  ["windows lines", "a\r\n\r\nb\r\n\r\nc\r\n", "a\r\n\r\nb\r\n\r\nC\r\n", "A\r\n\r\nb\r\n\r\nc\r\n", "A\r\n\r\nb\r\n\r\nC\r\n"],
];
for (const [name, base, mine, theirs, want] of cases) {
  check(name, merge(base, mine, theirs), want);
  check(`${name}, the other way round`, merge(base, theirs, mine), want);
}

let seed = 7;
const rand = (n: number): number => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return Math.floor((seed / 0x80000000) * n);
};
const wrong: string[] = [];
let merged = 0;
for (let n = 0; n < 4000; n += 1) {
  // Many lines are alike, as blank ones are, so a careless pairing shows.
  const base = Array.from({ length: 3 + rand(14) }, () => ["", "", "x", "y", `l${rand(6)}`][rand(5)]!);
  const change = (who: string): string[] => {
    const next = [...base];
    for (let k = 0; k <= rand(2); k += 1) next.splice(rand(next.length + 1), rand(3), ...Array.from({ length: rand(3) }, (_, i) => `${who}${n}.${k}.${i}`));
    return next;
  };
  const [mine, theirs] = [change("m"), change("t")];
  const got = merge(base.join("\n"), mine.join("\n"), theirs.join("\n"));
  if (got === null) continue;
  merged += 1;
  const out = got.split("\n");
  const own = [...mine, ...theirs].filter((line) => /^[mt]\d+\./.test(line));
  const order = (from: string[], who: string): string => from.filter((line) => line.startsWith(who) && /\./.test(line)).join();
  if (own.some((line) => out.filter((one) => one === line).length !== 1) || order(out, "m") !== order(mine, "m") || order(out, "t") !== order(theirs, "t")) wrong.push(JSON.stringify([base, mine, theirs, out]));
}
check("no word of either side is lost, doubled or moved", wrong.slice(0, 3), []);
check("and most changes in different places do merge", merged > 1200, true);
{
  const base = Array.from({ length: 2000 }, (_, i) => `Line ${i} of a long document, some words.`);
  const mine = base.map((line, i) => (i === 1990 ? `${line} mine` : line)).join("\n");
  const theirs = base.map((line, i) => (i % 40 === 5 ? `${line} theirs` : line)).join("\n");
  const start = performance.now();
  const got = merge(base.join("\n"), mine, theirs);
  check("a long document is merged at once", [got?.includes("mine"), got?.split("theirs").length, performance.now() - start < 60], [true, 51, true]);
}
