import { readFileSync } from "node:fs";
import { check } from "./webcheck.env.js";

process.stdout.write("\nthe team page: an open tab takes the new build by itself\n");
{
  const { ASK_EVERY_MS, built, entryOf, mayAsk, mayReload, newer } = await import("../src/team/fresh.js");
  const page = '<script src="/theme.js"></script><script type="module" crossorigin src="/assets/team-abc123.js"></script>';
  check("the build is the entry script's address, and no other script's", [entryOf(page), entryOf('<script src="/theme.js"></script>'), entryOf("<h1>502</h1>"), entryOf('<SCRIPT TYPE="module" SRC="/assets/team-a.js"></SCRIPT>')], ["/assets/team-abc123.js", null, null, "/assets/team-a.js"]);
  check("a page of the dev server has no build, so nothing is watched there", [built("/assets/team-abc123.js"), built("/src/team/main.tsx"), built(null)], [true, false, false]);
  check("only another build is newer, and never the one already reloaded for", [newer("a", "b", null), newer("a", "a", null), newer("a", null, null), newer("a", "b", "b"), newer("a", "c", "b")], [true, false, false, false, true]);

  const at = { now: 100_000, last: 100_000 - ASK_EVERY_MS, hidden: false, asking: false, afterBreak: false };
  check("it is asked once in a while, one at a time, never out of sight, and at once after a break", [mayAsk(at), mayAsk({ ...at, last: at.last + 1 }), mayAsk({ ...at, last: at.now, afterBreak: true }), mayAsk({ ...at, hidden: true, afterBreak: true }), mayAsk({ ...at, asking: true, afterBreak: true })], [true, false, true, false, false]);

  const calm = { caret: false, open: false, unsaved: false, sending: false, typed: false };
  const held = (Object.keys(calm) as (keyof typeof calm)[]).flatMap((one) => (["page", "shown", "stream"] as const).map((moment) => mayReload(moment, { ...calm, [one]: true })));
  check("any one thing that would be lost holds the reload at every moment", held.length === 15 && held.every((one) => !one), true);
  check("with nothing to lose it reloads, and never merely because the window got the focus", [mayReload("page", calm), mayReload("shown", calm), mayReload("stream", calm), mayReload("focus", calm)], [true, true, true, false]);
  const api = readFileSync(new URL("../src/team/api.ts", import.meta.url), "utf8");
  check("what is being sent and what is going up both count as sending", [/method === "GET" \? work\(\) : counted\(work\)/.test(api), /counted\(\(\) => transfer\(/.test(api)], [true, true]);
}

process.stdout.write("\nthe team page: what is an address of a repository\n");
{
  const { addressProblem } = await import("../src/team/git/model.js");
  const good = ["https://github.com/a/b", "http://h/a", "ssh://git@h/a/b.git", "git://h/a", "git@github.com:a/b.git", "host:path"];
  const bad = ["https://github.com", "ftp:", "a b:c", "github.com/a/b", "a/b@c:d/", "host://x"];
  check("an address is taken, and what is not one is not", [good.filter((one) => addressProblem(one) !== null), bad.filter((one) => addressProblem(one) === null)], [[], []]);
  const began = Date.now();
  addressProblem(`ssh://!/${"!/".repeat(200_000)}`);
  check("a very long one is read at once", Date.now() - began < 500, true);
}
