import { check, report } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

process.stdout.write("\nwhat a released drag does to a sheet\n");
{
  const { DISMISS_PX, FLING, VELOCITY_MS, claimDrag, detentAfter, dismissAt, releaseVelocity, sheetRelease } =
    await import("../src/ui/sheetMotion.js");

  // Measured in Chromium with touch emulation against the old picker: 60px in 60ms snapped back (Q3.650).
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
  // The expanded list claimed every touch before this, so a full picker could not be swiped at all.
  check("a scroller at its top hands a downward drag to the panel", claimDrag(20, 0, top, true), true);
  check("one scrolled down keeps it, to scroll back", claimDrag(20, 0, middle, true), false);
  check("and an upward drag stays the scroller's while it has more", [claimDrag(-20, 0, top, true), claimDrag(-20, 0, bottom, true)], [false, true]);
  check("outside any scroller, the panel's either way", [claimDrag(20, 0, null, true), claimDrag(-20, 0, null, true)], [true, true]);
  check("a move mostly across the axis is never the panel's", claimDrag(20, 20, null, true), false);
  check("and an engine already panning is not argued with", claimDrag(40, 0, null, false), false);

  check(
    "the picker's detents: a fling picks by direction, otherwise the nearer",
    [detentAfter(300, -1, 257, 791), detentAfter(700, 1, 257, 791), detentAfter(600, 0, 257, 791), detentAfter(400, 0, 257, 791)],
    ["full", "rest", "full", "rest"],
  );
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
  // The mirrored curve moved 8% of the way in 60% of the time: a flung sheet stopped dead under the finger.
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
  // Pointer events for a finger were the defect: the engine's pan fired pointercancel and the sheet never moved.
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
  // What a drag writes per move is the finger's own position; every movement it adds is CSS, which reduced motion zeroes.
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
  // Measured before (Q3.651): 55 main-thread paints of the whole viewport per 30 moves, and a bar whose edge pixels changed by 94 of 255.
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
  // Past open was a height per move: 25 layouts of New session per 30 moves upward.
  check("nothing a plain panel writes lays it out", /style\.(?:height|width|maxHeight|maxWidth)|style\[/.test(drag), false);
  check(
    "and a settle ends by handing the layer back",
    /state\.current\.timer = null;\s+letGo\(node\);/.test(drag),
    true,
  );
}

process.stdout.write("\nturning a machine's page\n");
{
  const { DISMISS_PX, FLING, pageOffset, pageTurn } = await import("../src/ui/sheetMotion.js");

  // Q3.655: the owner's words were "it slides where I want, then returns to the initial state and teleports to the new folder".
  check("the list follows the finger past the old 96px cap, up to a whole page", [pageOffset(-200, 412, true, true), pageOffset(-600, 412, true, true)], [-200, -412]);
  check(
    "and toward a side with no neighbour it does not move at all",
    [pageOffset(150, 412, false, true), pageOffset(-150, 412, true, false), pageOffset(-150, 412, false, false)],
    [0, 0, 0],
  );
  check("a slow drag past the sheets' distance turns the page it reveals", [pageTurn(-DISMISS_PX, 0, 412), pageTurn(DISMISS_PX, 0, 412)], [1, -1]);
  check("and one short of it gives the page back", pageTurn(-(DISMISS_PX - 1), 0, 412), 0);
  check("a flick turns it at any distance", [pageTurn(-30, -FLING, 412), pageTurn(30, FLING, 412)], [1, -1]);
  check("flung back the other way, no distance turns it", pageTurn(-300, FLING, 412), 0);
  check("and a drag that never left its page turns nothing", pageTurn(0, -3, 412), 0);

}

process.stdout.write("\nthe pill that marks a machine, and how it travels\n");
{
  const { SHEET_EASE, clipSpan, easeAt, pillBetween, pillPieces, scrollToShow } = await import("../src/ui/sheetMotion.js");

  // Q3.656: "the element that marks the selected folder moves together with the page ... so the selection never teleports".
  const alpha = { x: 68, width: 60 };
  const beta = { x: 160, width: 52 };
  check("at no progress it is the tab it leaves, at the whole of it the tab it reaches", [pillBetween(alpha, beta, 0), pillBetween(alpha, beta, 1)], [alpha, beta]);
  check("halfway it is halfway, and as wide as halfway between the two", pillBetween(alpha, beta, 0.5), { x: 114, width: 56 });
  check("and a drag past either end holds it at that end", [pillBetween(alpha, beta, -0.4), pillBetween(alpha, beta, 1.7)], [alpha, beta]);
  check(
    "a tab half out of the strip shows half its pill, and one wholly out shows none",
    [clipSpan({ x: 230, width: 60 }, 60, 250), clipSpan({ x: 260, width: 60 }, 60, 250)],
    [{ x: 230, width: 20 }, { x: 260, width: 0 }],
  );
  const drawn = pillPieces({ x: 100, width: 80 }, 32, 64);
  check(
    "it is drawn from transforms alone: caps at either end that only move, and a middle that stretches between their centres",
    [drawn.left, drawn.right, drawn.middle, drawn.scale],
    [100, 148, 116, 0.75],
  );
  check("so a pill as narrow as its caps has no middle to stretch", pillPieces({ x: 0, width: 32 }, 32, 64).scale, 0);
  check(
    "the strip scrolls only as far as it must to show the tab whole",
    [scrollToShow(0, 200, 400, { x: 50, width: 80 }), scrollToShow(0, 200, 400, { x: 180, width: 80 }), scrollToShow(100, 200, 400, { x: 40, width: 80 }), scrollToShow(0, 200, 30, { x: 180, width: 80 })],
    [0, 60, 40, 30],
  );
  check("the scroll's curve is the sheets', from 0 to 1", [easeAt(0), easeAt(1), /cubic-bezier\(0\.32, 0\.72, 0, 1\)/.test(SHEET_EASE)], [0, 1, true]);
  const samples = Array.from({ length: 21 }, (_, at) => easeAt(at / 20));
  check("and it only moves forward, fast at first as the pages do", [samples.every((v, at) => at === 0 || v >= (samples[at - 1] ?? 0)), easeAt(0.25) > 0.5], [true, true]);

}

process.stdout.write("\nthe list's other two gestures: the drawer and the refresh\n");
{
  const { FLING, PULL_HOLD_PX, listGesture, pullOffset, pullRefreshes, sheetRelease } = await import("../src/ui/sheetMotion.js");
  const at = (over: Partial<{ cancelable: boolean; firstPage: boolean; atTop: boolean; refreshing: boolean; turning: boolean }> = {}) => ({
    cancelable: true,
    firstPage: false,
    atTop: true,
    refreshing: false,
    turning: false,
    ...over,
  });

  // Q3.657: "after a swipe on the first folder the side menu opens".
  check(
    "rightward on the first page pulls the drawer, and anywhere else it pages",
    [listGesture(40, 2, at({ firstPage: true })), listGesture(-40, 2, at({ firstPage: true })), listGesture(40, 2, at())],
    ["drawer", "page", "page"],
  );
  // Q3.658: a pull down from the top refreshes.
  check(
    "downward from the top pulls, and scrolled down it is the list's own scroll",
    [listGesture(2, 40, at()), listGesture(2, 40, at({ atTop: false })), listGesture(2, -40, at())],
    ["pull", "none", "none"],
  );
  check(
    "a diagonal is nobody's, an engine already panning is not argued with, and a gap already open takes no second pull",
    [listGesture(30, 30, at({ firstPage: true })), listGesture(40, 2, at({ cancelable: false, firstPage: true })), listGesture(2, 40, at({ refreshing: true }))],
    ["none", "none", "none"],
  );
  check("opening the drawer is the sheets' release, sideways: a flick or a distance", [sheetRelease(40, FLING, 350), sheetRelease(96, 0, 350), sheetRelease(95, 0, 350)], ["dismiss", "dismiss", "stay"]);

  check("a pull moves the list one for one at first", pullOffset(1) > 0.99, true);
  check("then less and less, never past twice the hold", [pullOffset(112), pullOffset(1e6) < PULL_HOLD_PX * 2, pullOffset(-5)], [PULL_HOLD_PX, true, 0]);
  check("let go at the hold it refreshes, and one short of it the gap closes", [pullRefreshes(PULL_HOLD_PX), pullRefreshes(PULL_HOLD_PX - 1)], [true, false]);

}

process.stdout.write("\nthe scrim is a grip too\n");
{
  const drag = stripComments(srcFile("ui/sheetDrag.ts"));
  check(
    "one gesture record serves both grips, so a second finger anywhere is a pinch",
    [/useTouchGesture<T>\(touchOps\(false\), held\)/.test(drag), /useTouchGesture<HTMLElement>\(touchOps\(true\), scrim\)/.test(drag), /bind: pointerBind<HTMLElement>\(true\)/.test(drag)],
    [true, true, true],
  );
  // The routed sheet's scrim is its panel's parent: without these, every drag on the panel was a second drag on the scrim.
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
  const { BACK_UNDER_OPACITY, BACK_UNDER_SHIFT, DISMISS_PX, DOMINANCE, backClaim, sheetRelease, underAt } = await import(
    "../src/ui/sheetMotion.js"
  );
  const open = { cancelable: true, scrollsBack: false };
  // The owner, from a phone: a swipe from a conversation goes back to the list, and smoothly rather than by teleport (Q3.663).
  check("a rightward move mostly across the screen goes back", backClaim(40, 5, open), true);
  check("and the axis is DOMINANCE's, at its own boundary", [backClaim(DOMINANCE * 10 + 0.1, 10, open), backClaim(DOMINANCE * 10, 10, open)], [true, false]);
  check("leftward, up or down it never does", [backClaim(-40, 5, open), backClaim(5, 40, open), backClaim(5, -40, open)], [false, false, false]);
  check("an engine already panning is not argued with", backClaim(40, 0, { cancelable: false, scrollsBack: false }), false);
  check("and a code block that can still scroll back keeps the drag", backClaim(40, 0, { cancelable: true, scrollsBack: true }), false);
  check(
    "it goes back on the sheets' release, sideways: a flick, or DISMISS_PX, never while flung back",
    [sheetRelease(60, 1, 412), sheetRelease(60, 0.1, 412), sheetRelease(DISMISS_PX, 0, 412), sheetRelease(300, -1, 412)],
    ["dismiss", "stay", "dismiss", "stay"],
  );
  check(
    "the list starts as far left and as faint as the chevron's own pop draws it, and arrives whole",
    [underAt(0, 400), underAt(400, 400), underAt(200, 400), underAt(-50, 400), underAt(900, 400)],
    [
      { shift: -BACK_UNDER_SHIFT * 400, opacity: BACK_UNDER_OPACITY },
      { shift: -0, opacity: 1 },
      { shift: -BACK_UNDER_SHIFT * 200, opacity: BACK_UNDER_OPACITY + (1 - BACK_UNDER_OPACITY) / 2 },
      { shift: -BACK_UNDER_SHIFT * 400, opacity: BACK_UNDER_OPACITY },
      { shift: -0, opacity: 1 },
    ],
  );
  const css = stripComments(srcFile("index.css"));
  check(
    "and those two numbers are nav-under's, read off the stylesheet",
    [/@keyframes nav-under \{\s*to \{\s*transform: translateX\(-(\d+)%\);/.exec(css)?.[1], /@keyframes nav-under \{[^}]*opacity: ([\d.]+);/.exec(css)?.[1]],
    [String(Math.round(BACK_UNDER_SHIFT * 100)), String(BACK_UNDER_OPACITY)],
  );

}

process.stdout.write("\na flick that follows a flick\n");
{
  const { FLING, legProgress, listGesture, nextPage, offsetFrom, pageOffset, pageTurn, pageX, pagesFor, stripAt } = await import(
    "../src/ui/sheetMotion.js"
  );
  const W = 412;
  // The owner, from a phone: flicking through the folders quickly stalled, because a folder needed time to settle (Q3.667).
  check(
    "the pages are one strip: each is a page-width from the next, wherever the strip is measured from",
    [pageX(0, 2, 2, W), pageX(0, 2, 0, W), pageX(-100, 1, 2, W), offsetFrom(pageX(37, 2, 0, W), 0, 2, W)],
    [0, -2 * W, W - 100, 37],
  );
  check("where it is, in pages", [stripAt(0, 2, W), stripAt(-W / 2, 2, W), stripAt(W / 4, 1, W)], [2, 2.5, 0.75]);
  // The model of two quick flicks from All, measured in Chromium: caught at -330px, 140px in 72ms, then released.
  const first = pageTurn(-140, -1.9, W);
  const caught = offsetFrom(-330, 0, 0 + first, W);
  const second = pageOffset(caught - 140, W, true, true);
  const landed = 1 + pageTurn(second, -1.9, W);
  check(
    "two quick flicks from All: the second catches the first where it is drawn and carries the strip on to the second page",
    [first, caught, second, landed, pageX(0, landed, 0, W)],
    [1, 82, -58, 2, -2 * W],
  );
  check(
    "and the same second touch let go without a flick carries the first turn on to where it was going",
    1 + pageTurn(pageOffset(caught - 20, W, true, true), 0, W),
    1,
  );
  check("a flick caught at the last page goes no further", pageOffset(offsetFrom(-2400, 0, 6, W) - 200, W, true, false), 0);
  check(
    "a caught turn is the pager's sideways, and nothing else starts from it: no drawer on the first page, no pull at the top",
    [
      listGesture(40, 4, { cancelable: true, firstPage: true, atTop: true, refreshing: false, turning: true }),
      listGesture(4, 40, { cancelable: true, firstPage: false, atTop: true, refreshing: false, turning: true }),
      listGesture(40, 4, { cancelable: false, firstPage: false, atTop: true, refreshing: false, turning: true }),
    ],
    ["page", "none", "none"],
  );
  check(
    "while a turn settles its page and both neighbours are there, so the page beyond is ready for the flick that follows",
    [pagesFor(1, 1, 0, 7), pagesFor(2, 1, 0, 7), pagesFor(2, -1, 3, 7), pagesFor(6, 1, 5, 7), pagesFor(4, 0, 4, 7)],
    [[1, 2], [1, 2, 3], [1, 2], [6], []],
  );
  check(
    "the pill heads for the next page the way the strip is travelling, and stops at the ends",
    [nextPage(0.3, 0, 7), nextPage(1, 0.8, 7), nextPage(1.7, 2, 7), nextPage(1, 1.2, 7), nextPage(6.2, 5.9, 7), nextPage(0, 0.1, 7)],
    [1, 2, 1, 0, 6, 0],
  );
  check(
    "and its progress along a leg is the strip's, either way, held at both ends",
    [legProgress(1.5, 1, 2), legProgress(1.25, 1.5, 1), legProgress(3, 1, 2), legProgress(0.2, 1, 2), legProgress(2, 2, 2)],
    [0.5, 0.5, 1, 0, 1],
  );
  check("a caught flick is judged by the sheets' own rule, from the page it is heading for", [pageTurn(-40, -FLING, W), pageTurn(-40, -FLING + 0.01, W)], [1, 0]);

}
