import { check } from "./webcheck.env.js";
import { srcFile, srcFiles, stripComments } from "./webcheck.source.js";

const { repeats, TIP_GAP, tipSpot } = await import("../src/team/shell/tip.js");

const source = (file: string): string => stripComments(srcFile(`team/${file}`));
const view = { width: 1280, height: 800 };
const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });

process.stdout.write("\nthe team page: a hint stands beside its thing, never over what is next to it\n");
{
  const tip = { width: 60, height: 24 };
  const work = box(8, 140, 36, 36);
  check("in the rail, right of the button and level with it", tipSpot(work, tip, view, "right"), { left: 44 + TIP_GAP, top: 146 });
  check("elsewhere, under it and centred", tipSpot(box(600, 100, 40, 32), tip, view, "below"), { left: 590, top: 132 + TIP_GAP });
  check("with no room under it, over it", tipSpot(box(600, 760, 40, 32), tip, view, "below").top, 760 - TIP_GAP - 24);
  const corners = [box(0, 0, 20, 20), box(1260, 0, 20, 20), box(0, 780, 20, 20), box(1260, 780, 20, 20)];
  const outside = corners.flatMap((one) => (["below"] as const).map((side) => tipSpot(one, tip, view, side))).filter((spot) => spot.left < 8 || spot.top < 8 || spot.left + tip.width > view.width - 8 || spot.top + tip.height > view.height - 8);
  check("never outside the window", outside, []);
  check("a name that is there in full is not said twice", [repeats("Release crew", " Release\n crew ", false), repeats("Release crew", "Release crew", true), repeats("Work", "", false)], [true, false, false]);
  check("the rail asks for them on its right", source("shell/Rail.tsx").includes('data-tips="right"'), true);
  check("drawn once, by the shell, and not under a thumb", [source("shell/Shell.tsx").includes("{!phone && <Tooltips />}"), srcFiles().filter((file) => file.startsWith("team/") && stripComments(srcFile(file)).includes("<Tooltips")).length], [true, 1]);
  check("the element gets its title back", /hasAttribute\("title"\)\) held\.element\.setAttribute\("title", held\.title\)/.test(source("shell/Tooltips.tsx")), true);
}

process.stdout.write("\nthe team page: a sideways swipe over a column moves the board\n");
{
  const css = stripComments(srcFile("index.css"));
  const rule = (name: string): string => new RegExp(`\\.${name} \\{([^}]*)\\}`).exec(css)?.[1] ?? "missing";
  check("hiding a scrollbar holds no gesture", /overscroll/.test(rule("no-scrollbar")), false);
  check("the board itself does not hand it to the browser's history", /overscroll-behavior-x: contain/.test(rule("board-scroll")), true);
  const column = source("board/Board.tsx").split("\n").find((line) => line.includes("no-scrollbar") && line.includes("overflow-y-auto")) ?? "missing";
  check("a column scrolls down and holds nothing sideways", [column.includes("missing"), /overscroll-(x-)?(contain|none)/.test(column)], [false, false]);
  const strips = srcFiles().filter((file) => file.startsWith("team/")).flatMap((file) => source(file.slice(5)).split("\n").filter((line) => line.includes("no-scrollbar") && line.includes("overflow-x-auto") && !line.includes("overscroll-x-contain")));
  check("a strip of tabs keeps its own", strips, []);
}
