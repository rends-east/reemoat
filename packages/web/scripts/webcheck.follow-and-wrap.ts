import { check, report } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

process.stdout.write("\nan answer's words arrive at an even pace\n");
{
  const { REVEAL_LAG_MS, REVEAL_TICK_MS, revealTo, revealWait } = await import("../src/ui/arriving.js");
  const burst = Array.from({ length: 60 }, (_, i) => `word${i}`).join(" ");
  const steps: number[] = [0];
  while (steps[steps.length - 1]! < burst.length && steps.length < 200) steps.push(revealTo(burst, steps[steps.length - 1]!, REVEAL_TICK_MS));
  const longest = Math.max(...steps.slice(1).map((to, i) => to - steps[i]!));
  report("a burst is let out over many steps, none of them most of it", longest < burst.length / 4, `${String(longest)} of ${String(burst.length)} characters at most, in ${String(steps.length - 1)} steps`);
  report("and is all there within a second and a half", steps.length * REVEAL_TICK_MS < 1_500, `${String(steps.length * REVEAL_TICK_MS)}ms for a lag of ${String(REVEAL_LAG_MS)}ms`);
  check("in whole words", steps.every((to) => to === 0 || to === burst.length || burst[to] === " "), true);
  check("one too long to wait for is cut, though never through a pair", [revealTo("x".repeat(400), 0, 48) < 400, revealTo("😀".repeat(200), 0, 48) % 2], [true, 0]);
  check(
    "a last line of bare marks is held until there is more of it",
    [revealTo("Done\n-", 0, 1e6), revealTo("Done\n- one", 0, 1e6), revealTo("Done\n\n```", 4, 1e6), revealTo("**", 0, 1e6)],
    [4, 10, 5, 0],
  );
  check("a message dear to parse is let out less often, and never seldom", [revealWait(2), revealWait(40), revealWait(4_000)], [48, 120, 300]);

  const markdown = stripComments(srcFile("ui/Markdown.tsx"));
  check(
    "a fence grows as it is written: what is coloured already, then the rest of it plain",
    [
      /if \(settled === text \|\| settling\.current !== null\) return;/.test(markdown),
      /text\.length > html\.source\.length && <code>\{text\.slice\(html\.source\.length\)\}<\/code>/.test(markdown),
    ],
    [true, true],
  );
}

process.stdout.write("\nwrapping moves nothing\n");
{

  const card = stripComments(srcFile("ui/AskCard.tsx"));
  check(
    "the card reports its height before paint, on mount and on every commit",
    [
      /useLayoutEffect\(\(\) => \{\s*const panel = panelRef\.current;\s*if \(panel === null \|\| typeof ResizeObserver/.test(card),
      /useLayoutEffect\(\(\) => \{\s*const panel = panelRef\.current;\s*if \(panel !== null\) heightOut\.current\?\.\(panel\.offsetHeight\);\s*\}\);/.test(card),
    ],
    [true, true],
  );
}

process.stdout.write("\na message sent while the agent talks lands once, and the foot never moves under it\n");
{

  {
    const { buildTail } = await import("../src/ui/tail.js");
    const at = (seq: number, event: object) => ({ seq, ts: seq, event }) as never;
    const said = (seq: number, text: string, messageId: string) => at(seq, { type: "text", role: "agent", thought: false, text, messageId });
    const accepted = [
      at(1, { type: "prompt", text: "start the long thing" }),
      said(2, "the answer begins ", "m1"),
      at(3, { type: "prompt", text: "and then tidy up" }),
      said(4, "and goes on", "m1"),
    ];
    const order = (rows: readonly { kind: string }[]): string[] =>
      rows.map((node) => {
        const one = node as { kind: string; text?: string; key?: string; stored?: { event: { type: string; text?: string } } };
        if (one.kind === "text") return `said ${one.text}`;
        if (one.kind === "event") return `${one.stored?.event.type} ${one.stored?.event.text ?? ""} (${one.key})`;
        return one.kind;
      });
    check(
      "and a daemon that marks nothing leaves it where it was sent, splitting the answer as before",
      order(buildTail(accepted, [], 0, new Map(), new Set()).rows),
      ["prompt start the long thing (e1)", "said the answer begins ", "prompt and then tidy up (e3)", "said and goes on"],
    );

  }

}
