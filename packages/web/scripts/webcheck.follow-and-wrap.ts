import { check, report } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";
import { snapshot } from "./webcheck.ws.js";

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
  // A dash under a paragraph is a heading until the rest of it arrives, and a pipe a paragraph until its table does.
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
  const { deliversQueued } = await import("../src/wire.js");

  {
    const { buildTail, splitWaiting } = await import("../src/ui/tail.js");
    const { waitsBelow } = await import("../src/wire.js");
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
    const held = new Set([3]);
    const waiting = splitWaiting(buildTail(accepted, [], 0, new Map(), held).rows, held);
    check(
      "while it waits it is drawn under the answer, which it no longer splits in two",
      [order(waiting.drawn), order(waiting.waiting)],
      [["prompt start the long thing (e1)", "said the answer begins and goes on"], ["prompt and then tidy up (e3)"]],
    );
    const handedOver = [
      ...accepted,
      at(5, { type: "turn_end", stopReason: "end_turn", usage: null }),
      at(6, { type: "prompt_delivered", seqs: [3] }),
      said(7, "tidied", "m2"),
    ];
    const after = buildTail(handedOver, [], 0, new Map(), new Set()).rows;
    check(
      "once handed over it is drawn where its turn began, after the answer, under its own key",
      [order(after), order(splitWaiting(after, new Set()).waiting)],
      [["prompt start the long thing (e1)", "said the answer begins and goes on", "prompt and then tidy up (e3)", "said tidied"], []],
    );
    check(
      "and a daemon that marks nothing leaves it where it was sent, splitting the answer as before",
      order(buildTail(accepted, [], 0, new Map(), new Set()).rows),
      ["prompt start the long thing (e1)", "said the answer begins ", "prompt and then tidy up (e3)", "said and goes on"],
    );
    check(
      "which is the snapshot's to say, absent from an older daemon",
      [waitsBelow({ ...(snapshot as object), marksDelivery: true } as never), waitsBelow(snapshot as never)],
      [true, false],
    );

  }

  const between = { ...snapshot, status: "idle", turn: null, queuedPrompts: [{ id: "q_1", seq: 7, at: 0 }] } as never;
  // Measured: the pump fans a turnless snapshot out before it delivers; two socket frames a frame apart blinked the line out and back.
  check("a message about to be handed over is work", deliversQueued(between), true);
  check(
    "and not once something holds it, or the session is ending, or nothing waits",
    [
      deliversQueued({ ...(between as object), pendingPermissions: [{ permissionId: "p" }] } as never),
      deliversQueued({ ...(between as object), status: "stopping" } as never),
      deliversQueued({ ...(between as object), queuedPrompts: [] } as never),
    ],
    [false, false, false],
  );

}

process.stdout.write("\na conversation opens on the rows a screen shows, and the rest are drawn above it\n");
{
  const { buildTail, tailOf } = await import("../src/ui/tail.js");

  const events = Array.from({ length: 40 }, (_, at) => ({ seq: at + 1, ts: at, event: { type: "text", role: "agent", thought: false, text: `message ${String(at + 1)}.`, messageId: `m${String(at)}` } })) as never[];

  // Q3.772: opened again, a conversation is drawn from the rows it was closed with.
  const held = tailOf(events, [], 0, new Set());
  const same = tailOf(events, held.gaps, 0, new Set());
  check("the rows of one log are built once", [same === held, tailOf([...events], held.gaps, 0, new Set()) === held, tailOf(events, held.gaps, 7, new Set()) === held], [true, false, false]);
  check("and are what building them says", JSON.stringify(held.tail.rows), JSON.stringify(buildTail(events, []).rows));

}

