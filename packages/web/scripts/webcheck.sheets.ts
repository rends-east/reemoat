import { check, report } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

process.stdout.write("\nwhat a released drag does to a sheet\n");
{
  const { DISMISS_PX, FLING, VELOCITY_MS, claimDrag, dismissAt, releaseVelocity, sheetRelease } =
    await import("../src/ui/sheetMotion.js");

  check("a flick dismisses although it travelled less than the distance", sheetRelease(60, 1, 257), "dismiss");
  check("and the same distance dragged slowly does not", sheetRelease(60, 0.1, 257), "stay");
  check("a slow drag past the distance dismisses", sheetRelease(DISMISS_PX, 0, 800), "dismiss");
  check("and one pixel short of it does not", sheetRelease(DISMISS_PX - 1, 0, 800), "stay");
  check("a short panel needs a third of itself, not the whole distance", [dismissAt(150), sheetRelease(50, 0, 150)], [50, "dismiss"]);
  check("flung back toward open, no distance dismisses", sheetRelease(400, -FLING, 800), "stay");
  check("and a fling from above its resting edge is no dismissal either", sheetRelease(-10, 3, 800), "stay");
  check("the fling threshold is its own boundary", [sheetRelease(1, FLING, 800), sheetRelease(1, FLING - 0.01, 800)], ["dismiss", "stay"]);

  const steady = Array.from({ length: 8 }, (_, index) => ({ t: 1000 + index * 16, at: index * 16 }));
  check("a steady finger's speed is its speed", releaseVelocity(steady, 1112), 1);
  check("a finger that stopped before lifting has none", releaseVelocity(steady, 1112 + VELOCITY_MS + 1), 0);
  check("half a window of stillness halves it", releaseVelocity(steady, 1112 + VELOCITY_MS / 2) < 1, true);
  check("and a release with no moves has none", releaseVelocity([], 5), 0);

  const top = { atStart: true, atEnd: false };
  const middle = { atStart: false, atEnd: false };
  const bottom = { atStart: false, atEnd: true };
  check("a scroller at its top hands a downward drag to the panel", claimDrag(20, 0, top, true), true);
  check("one scrolled down keeps it, to scroll back", claimDrag(20, 0, middle, true), false);
  check("and an upward drag stays the scroller's while it has more", [claimDrag(-20, 0, top, true), claimDrag(-20, 0, bottom, true)], [false, true]);
  check("outside any scroller, the panel's either way", [claimDrag(20, 0, null, true), claimDrag(-20, 0, null, true)], [true, true]);
  check("a move mostly across the axis is never the panel's", claimDrag(20, 20, null, true), false);
  check("and an engine already panning is not argued with", claimDrag(40, 0, null, false), false);
}

process.stdout.write("\none clock, one curve, every sliding panel\n");
{
  const { SHEET_EASE, SHEET_MS } = await import("../src/ui/sheetMotion.js");
  const css = stripComments(srcFile("index.css"));
  check("the stylesheet's clock is the scripts'", /--sheet-ms:\s*(\d+)ms;/.exec(css)?.[1], String(SHEET_MS));
  check("and so is its curve", /--sheet-ease:\s*([^;]+);/.exec(css)?.[1], SHEET_EASE);
  const tokens = ["sheet", "sheet-out", "scrim", "scrim-out", "drawer", "drawer-out"].map((name) => [
    name,
    new RegExp(`--animate-${name}:\\s*${name} var\\(--sheet-ms\\) var\\(--sheet-ease\\)`).test(css),
  ]);
  check("every arrival and exit runs on both", tokens.filter(([, ok]) => ok !== true).map(([name]) => name), []);
  check("and no exit curve starts at rest", /cubic-bezier\(1, 0, 0\.68, 0\.28\)/.test(css), false);
  check(
    "an exit has no `from`, so a dragged panel leaves from where it was let go",
    [/@keyframes sheet-out \{\s*to \{/.test(css), /@keyframes drawer-out \{\s*to \{/.test(css), /@keyframes (?:sheet|drawer)-out \{\s*from/.test(css)],
    [true, true, false],
  );
  check(
    "and a routed sheet's close is the same exit, not the arrival reversed",
    [
      /:root\[data-nav="sheet-close"\]::view-transition-old\(sheet\) \{\s*animation: var\(--animate-sheet-out\);/.test(css),
      /:root\[data-nav="sheet-close"\]::view-transition-old\(scrim\) \{\s*animation: var\(--animate-scrim-out\);/.test(css),
      /view-transition-old\((?:sheet|scrim)\) \{\s*animation: (?:sheet|scrim) [^;]*reverse/.test(css),
    ],
    [true, true, false],
  );
}

process.stdout.write("\none drag, and every surface uses it\n");
{
  const drag = stripComments(srcFile("ui/sheetDrag.ts"));
  const motion = stripComments(srcFile("ui/sheetMotion.ts"));
  report("both halves were read", drag.length > 0 && motion.length > 0, `${drag.length} + ${motion.length} chars`);
  check("the decisions import nothing, so this driver reaches them", /\bimport\b/.test(motion), false);
  check("a finger goes through the one touch plumbing", /useTouchGesture<T>\(/.test(drag), true);
  check(
    "and its slop and the mouse's are touch.ts's, never re-typed",
    /import \{ MOUSE_SLOP, PRESS_MS, PRESS_SLOP, useTouchGesture, type TouchOps \} from "\.\/touch";/.test(drag),
    true,
  );
  check("a finger never takes the pointer path", /if \(event\.pointerType === "touch"\) \{/.test(drag), true);
  check(
    "the scroll is refused only once the drag is the panel's",
    /if \(mine && event\.cancelable\) event\.preventDefault\(\);/.test(drag),
    true,
  );
  check("a touchcancel is a cancel, never a release", /finish\(going, event\.timeStamp, event\.type === "touchcancel"\)/.test(drag), true);
  check(
    "a mouse is captured at engage and never at the press",
    [/if \(mine && !was\) event\.currentTarget\.setPointerCapture\(event\.pointerId\);/.test(drag), /onPointerDown[\s\S]{0,400}?setPointerCapture/.test(drag)],
    [true, false],
  );
  check(
    "the click a drag leaves behind is swallowed, and only that one",
    [/onClickCapture: \(event\) => \{\s*if \(event\.timeStamp - ended\.current > CLICK_AFTER_DRAG_MS\) return;/.test(drag), /ended\.current = Number\.NEGATIVE_INFINITY;\s*const now = latest\.current;/.test(drag)],
    [true, true],
  );
  check("the layout gate is asked per gesture, never cached", /now\.gate\.current\?\.offsetParent/.test(drag), true);
  check("and no breakpoint is read in JavaScript", /matchMedia|innerWidth|clientWidth/.test(drag), false);
  check(
    "a drag that begins mid-arrival or mid-settle starts where the panel is drawn",
    [/new DOMMatrixReadOnly\(getComputedStyle\(node\)\.transform\)/.test(drag), /if \("animationName" in running\) running\.finish\(\);/.test(drag)],
    [true, true],
  );
  check(
    "a dismissal leaves the offset where it is",
    /if \(sheetRelease\(state\.current\.from \+ travel, velocity, state\.current\.extent\) === "dismiss"\) \{\s*state\.current\.left = node;\s*dismiss\.current\(\);\s*\} else settle\(node\);/.test(drag),
    true,
  );
  check("and a settle is the sheet's own curve", /`\$\{name\} \$\{String\(SHEET_MS\)\}ms \$\{SHEET_EASE\}`/.test(drag), true);

  check(
    "a finger held past a long press is selecting text or arming a row, and is left alone",
    /if \(!going\.decided && event\.timeStamp - going\.t > PRESS_MS\) \{/.test(drag),
    true,
  );
  check("and a move an inner gesture already refused is not argued with", /const free = event\.cancelable && !event\.defaultPrevented;/.test(drag), true);
  check(
    "a mouse on a field is editing or selecting, never moving the panel",
    [/const EDITABLE = "input, textarea, select, \[contenteditable\]";/.test(drag), /going\.target\?\.closest\(EDITABLE\) != null/.test(drag)],
    [true, true],
  );
  check(
    "reduced motion zeroes every settle and exit, inline ones included",
    /@media \(prefers-reduced-motion: reduce\) \{\s*\*,\s*\*::before,\s*\*::after \{\s*animation-duration: 0\.01ms !important;[^}]*transition-duration: 0\.01ms !important;/.test(
      stripComments(srcFile("index.css")),
    ),
    true,
  );

}

process.stdout.write("\nwhat a moving panel costs a frame\n");
{
  const drag = stripComments(srcFile("ui/sheetDrag.ts"));
  check(
    "the panel is its own layer for the gesture, and gives it back once still",
    [/node\.style\.transition = "none";\s+node\.style\.willChange = "transform";/.test(drag), /export function letGo\(node: HTMLElement\): void \{\s+node\.style\.transition = "none";\s+node\.style\.willChange = "";/.test(drag)],
    [true, true],
  );
  check(
    "and its offset is whole device pixels",
    [/export function snap\(css: number\): number \{\s+const ratio = window\.devicePixelRatio \|\| 1;\s+return Math\.round\(css \* ratio\) \/ ratio;/.test(drag), /const by = snap\(Math\.max\(0, at\)\);/.test(drag)],
    [true, true],
  );
  check(
    "moves are written once per frame, and the last one before a release",
    [/frame\.current \?\?= window\.requestAnimationFrame\(flush\);/.test(drag), /if \(!going\.engaged\) return;\s+flush\(\);/.test(drag)],
    [true, true],
  );
  check("and only there does a frame get asked for", (drag.match(/requestAnimationFrame\(/g) ?? []).length, 1);
  check("nothing a plain panel writes lays it out", /style\.(?:height|width|maxHeight|maxWidth)|style\[/.test(drag), false);
  check(
    "and a settle ends by handing the layer back",
    /state\.current\.timer = null;\s+letGo\(node\);/.test(drag),
    true,
  );
}

process.stdout.write("\nthe list's other two gestures: the drawer and the refresh\n");
{
  const { FLING, sheetRelease } = await import("../src/ui/sheetMotion.js");
  check("opening the drawer is the sheets' release, sideways: a flick or a distance", [sheetRelease(40, FLING, 350), sheetRelease(96, 0, 350), sheetRelease(95, 0, 350)], ["dismiss", "dismiss", "stay"]);

}

process.stdout.write("\nthe scrim is a grip too\n");
{
  const drag = stripComments(srcFile("ui/sheetDrag.ts"));
  check(
    "one gesture record serves both grips, so a second finger anywhere is a pinch",
    [/useTouchGesture<T>\(touchOps\(false\), held\)/.test(drag), /useTouchGesture<HTMLElement>\(touchOps\(true\), scrim\)/.test(drag), /bind: pointerBind<HTMLElement>\(true\)/.test(drag)],
    [true, true, true],
  );
  check(
    "a scrim begins only what lands on its bare surface, and answers only for that",
    [
      /if \(onScrim && event\.target !== event\.currentTarget\) return;/.test(drag),
      /if \(event\.button !== 0 \|\| \(onScrim && event\.target !== event\.currentTarget\)\) return;/.test(drag),
      (drag.match(/going\.scrim !== onScrim/g) ?? []).length,
    ],
    [true, true, 5],
  );
}

process.stdout.write("\na conversation dragged back to the list\n");
{
  const { DISMISS_PX, sheetRelease } = await import(
    "../src/ui/sheetMotion.js"
  );
  check(
    "it goes back on the sheets' release, sideways: a flick, or DISMISS_PX, never while flung back",
    [sheetRelease(60, 1, 412), sheetRelease(60, 0.1, 412), sheetRelease(DISMISS_PX, 0, 412), sheetRelease(300, -1, 412)],
    ["dismiss", "stay", "dismiss", "stay"],
  );

}
