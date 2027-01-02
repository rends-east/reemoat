import { fed, isStep, offsetAt, PULL, REST, stretch, ticked, unstretch, type PullState } from "../../ui/src/pull.js";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { check } from "./webcheck.env.js";

process.stdout.write("\na pull at the end of a page\n");

interface Seen {
  state: PullState;
  offsets: [number, number][];
  now: number;
}

const played = (events: readonly (readonly [number, number])[], after = 1400): Seen => {
  let state = REST;
  const offsets: [number, number][] = [];
  const last = events.at(-1)![0];
  let next = 0;
  for (let now = 0; now <= last + after; now += 4) {
    while (next < events.length && events[next]![0] <= now) {
      state = fed(ticked(state, events[next]![0]), events[next]![1], events[next]![0], true);
      next += 1;
    }
    state = ticked(state, now);
    offsets.push([now, offsetAt(state, now)]);
  }
  return { state, offsets, now: last + after };
};
const every = (sizes: readonly number[], gap: number, start = 0): [number, number][] => sizes.map((size, at) => [start + at * gap, size]);
const top = ({ offsets }: Seen): number => Math.max(...offsets.map(([, offset]) => offset));
const near = (seen: Seen): number => {
  const at = offsetsNear(seen);
  return at.at(-1)! - at[0]!;
};
const offsetsNear = (seen: Seen): number[] => seen.offsets.filter(([, offset]) => offset >= top(seen) - 3).map(([now]) => now);

check("nothing pulled is no way, and the way never reaches its end", [stretch(0), stretch(-5), stretch(1e9) < PULL.max, stretch(1e9) > PULL.max - 1], [0, 0, true, true]);
check("the more is pulled the less each further pull gives", [100, 400, 1000, 2000].map((x) => stretch(x + 100) - stretch(x)).every((gain, at, all) => at === 0 || gain < all[at - 1]!), true);
check("what was pulled is found again from the way", [20, 120, 180].map((d) => Math.round(stretch(unstretch(d)))), [20, 120, 180]);

const flick = [4, 9, 16, 24, 33, 41, 45, 46];
for (let size = 44; size > 1; size *= 0.95) flick.push(Math.round(size));
const flung = played(every(flick, 8));
check("the first touch is answered at once", offsetAt(fed(REST, 9, 0, true), 0) > 0, true);
check("a flick goes out by 60 to 200, hangs nowhere and is at rest within a second and a half", [top(flung) >= 60 && top(flung) <= PULL.max, near(flung) < 150, flung.state.phase], [true, true, "rest"]);

const merged = every(flick, 8).reduce<[number, number][]>((all, [at, size]) => {
  const frame = Math.floor(at / 16.7) * 16.7;
  const before = all.at(-1);
  if (before !== undefined && before[0] === frame) before[1] += size;
  else all.push([frame, size]);
  return all;
}, []);
const uneven = played(merged);
check("nor does it hang when a browser gives the pad's events two at a time", [near(uneven) < 150, uneven.state.phase], [true, "rest"]);

const pulling = every(Array.from({ length: 120 }, (_, at) => 6 + ((at * 7) % 9)), 14);
const held = played(pulling);
const while_held = held.offsets.filter(([now]) => now <= pulling.at(-1)![0]).map(([, offset]) => offset);
check("under uneven fingers the content never trembles back", while_held.every((one, at) => at === 0 || one >= while_held[at - 1]! - 2), true);
check("and comes to rest when they let go", held.state.phase, "rest");
check("the way back never swings past the rest", [flung, uneven, held].every(({ offsets }) => offsets.every(([, offset]) => offset >= 0)), true);

check("away from the end nothing is pulled", offsetAt(fed(REST, 40, 0, false), 0), 0);
check("lines, and steps of 120, are a stepped wheel; a pad is not", [isStep({ deltaMode: 1, deltaY: 3 }), isStep({ deltaMode: 0, deltaY: 120, wheelDeltaY: -120 }), isStep({ deltaMode: 0, deltaY: 14, wheelDeltaY: -42 })], [true, true, false]);

const installs = readFileSync(new URL("../../ui/src/pullScroll.ts", import.meta.url), "utf8");
check("one listener for the whole page, which never holds the scroll up, and none for those who asked for calm", [/addEventListener\("wheel", wheel, \{ capture: true, passive: true \}\)/.test(installs), /prefers-reduced-motion: reduce/.test(installs), /preventDefault/.test(installs)], [true, true, false]);
check("a page with a film never pulls", /\[data-empty-page\]"\) === null \? node : null/.test(installs), true);

const team = new URL("../src/team/", import.meta.url);
const files = (dir: URL): string[] => readdirSync(dir).flatMap((name) => (statSync(new URL(name, dir)).isDirectory() ? files(new URL(`${name}/`, dir)).map((one) => `${name}/${one}`) : name.endsWith(".tsx") ? [name] : []));
const pulls = files(team).filter((name) => /data-pulls=|<PageBody[^>]* pulls/.test(readFileSync(new URL(name, team), "utf8")));
check("menus, windows, analytics and the account never pull", pulls.filter((name) => /^(?:usage|account|shell|scene)\/|Dialog|Menu/.test(name)), []);
check("the board, lists, tasks, documents and chats do", ["board/Board.tsx", "views/List.tsx", "views/Table.tsx", "task/TaskPage.tsx", "docs/DocsPage.tsx", "chat/Conversation.tsx"].filter((name) => !pulls.includes(name)), []);
