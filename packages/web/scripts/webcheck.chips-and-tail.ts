import { readFileSync } from "node:fs";
import { check, report } from "./webcheck.env.js";
import { drawn } from "./webcheck.rows.js";
import { SUMMARY_CHARS, TITLE_CHARS, TITLE_OVERFLOW_MIN, buildTail, clipTitle, detailWorthDrawing, headlineWorthDrawing, mergeUpdates, opensToAnything, resolveTool, restatesInput, sameNode, stoppedSays, supersedes } from "./webcheck.modules.js";

process.stdout.write("\nthe age of a row, across two clocks\n");
{
  report(
    "while subtracting from our own clock would report a negative age",
    4_000 - 9_000 < 0,
    "daemon 10s ahead → -5s waiting",
  );

}

process.stdout.write("\nthe login transcript cursor\n");
{
  // A model of the daemon's `readFrom` (daemoncheck drives the real one); the client must assign the cursor, not advance by chunk length.
  const read = (buffer: string, dropped: number, since: number) => {
    const from = Math.max(since, dropped);
    return { chunk: buffer.slice(from - dropped), cursor: dropped + buffer.length, gap: since < dropped };
  };

  check("a fresh read returns everything", read("open https://x", 0, 0).chunk, "open https://x");
  check("and reports the cursor as the total produced", read("open https://x", 0, 0).cursor, 14);
  check("a second read from that cursor returns nothing new", read("open https://x", 0, 14).chunk, "");
  check("a cursor behind the discarded prefix is a gap", read("tail", 100, 40).gap, true);
  check("and reads from the start of what is left", read("tail", 100, 40).chunk, "tail");
  check("a cursor inside the window is not a gap", read("tail", 100, 102).gap, false);
  check("and reads only what follows it", read("tail", 100, 102).chunk, "il");
}

process.stdout.write("\nthe tail is built backwards\n");
{
  let seq = 0;
  const txt = (text: string, role = "agent", thought = false): never =>
    ({ seq: (seq += 1), ts: seq * 1000, event: { type: "text", role, thought, text } }) as never;
  const call = (id: string): never =>
    ({
      seq: (seq += 1),
      ts: seq * 1000,
      event: { type: "tool_call", toolCallId: id, title: id, kind: "other", status: "pending", locations: [], rawInput: null, parentToolCallId: null },
    }) as never;

  {
    seq = 0;
    const tail = buildTail([txt("he"), txt("llo"), txt(" there")], []);
    check("consecutive chunks with the same role are one run", tail.rows.length, 1);
    check("joined in document order", (tail.rows[0] as { text: string }).text, "hello there");
    // Keyed by the last, a streaming message would remount on every token and shut any card opened inside it.
    check("and keyed by its first event, not its last", tail.rows[0]?.key, "t1");
  }

  {
    seq = 0;
    const tail = buildTail([txt("mine", "user"), txt("theirs", "agent")], []);
    check("a change of role starts a new run", tail.rows.map((r) => r.key), ["t1", "t2"]);
  }

  // A change of `messageId` starts a new run (ACP); a daemon that sends no ids must join as before.
  {
    const idTxt = (text: string, messageId: string | null | undefined): never =>
      ({ seq: (seq += 1), ts: seq * 1000, event: { type: "text", role: "agent", thought: false, text, messageId } }) as never;
    seq = 0;
    check(
      "chunks of one message are one run",
      buildTail([idTxt("he", "m1"), idTxt("llo", "m1")], []).rows.map((r) => r.key),
      ["t1"],
    );
    seq = 0;
    check(
      "and two messages are two, however they run together",
      buildTail([idTxt("**Stopped:** a.", "m1"), idTxt("**Stopped:** b.", "m2")], []).rows.map((r) => r.key),
      ["t1", "t2"],
    );
    seq = 0;
    check(
      "a daemon too old to say joins exactly as it always did",
      buildTail([idTxt("he", undefined), idTxt("llo", undefined)], []).rows.map((r) => r.key),
      ["t1"],
    );
    seq = 0;
    check(
      "and an absent id is the same silence as a null one",
      buildTail([idTxt("he", undefined), idTxt("llo", null)], []).rows.map((r) => r.key),
      ["t1"],
    );
    seq = 0;
    check(
      "an id the daemon assigned separates two messages like any other",
      buildTail([idTxt("a.", "~1"), idTxt("b.", "~2")], []).rows.map((r) => r.key),
      ["t1", "t2"],
    );

    // A stopped task's acknowledgement is a row of its own, as the daemon logs it now or as it was logged before (Q2.257).
    const said = (tail: ReturnType<typeof buildTail>): unknown[] =>
      tail.rows.map((r) => (r.kind === "text" ? r.text : r.kind === "stopped" ? `${r.key}:${stoppedSays(r.count)}` : r.kind));
    const stopped = "**Task stopped by user:** cd /x; python3 - <<'EOF'\nprint(1)\nEOF.";
    const logged = "1 task stopped";
    seq = 0;
    check("a stopped task's notice is a row that names no task", said(buildTail([idTxt(logged, "~1")], [])), ["t1:1 task stopped"]);
    seq = 0;
    check("a line logged with the whole command included", said(buildTail([idTxt(stopped, "~1")], [])), ["t1:1 task stopped"]);
    seq = 0;
    check(
      "stops with nothing drawn between them are one row that counts them, keyed on the oldest",
      said(buildTail([idTxt(logged, "~1"), idTxt(stopped, "~2"), idTxt(logged, "~3")], [])),
      ["t1:3 tasks stopped"],
    );
    seq = 0;
    check(
      "so a later stop moves no key",
      said(buildTail([idTxt(logged, "~1"), idTxt(logged, "~2"), idTxt(logged, "~3"), idTxt(logged, "~4")], [])),
      ["t1:4 tasks stopped"],
    );
    seq = 0;
    check(
      "a thought between two, which draws nothing, does not split them",
      said(
        buildTail(
          [
            idTxt(logged, "~1"),
            { seq: (seq += 1), ts: seq * 1000, event: { type: "text", role: "agent", thought: true, text: "hm", messageId: "m1" } } as never,
            idTxt(logged, "~2"),
          ],
          [],
        ),
      ),
      ["t1:2 tasks stopped"],
    );
    seq = 0;
    check(
      "and anything drawn between two does",
      said(buildTail([idTxt(logged, "~1"), idTxt("Stopped it.", "m1"), idTxt(logged, "~2")], [])),
      ["t1:1 task stopped", "Stopped it.", "t3:1 task stopped"],
    );
    seq = 0;
    check("the same sentence in a message the model wrote is drawn as sent", said(buildTail([idTxt(stopped, "m1")], [])), [stopped]);
    seq = 0;
    check("and so are the daemon's three words when the model wrote them", said(buildTail([idTxt(logged, "m1")], [])), [logged]);
    seq = 0;
    check("and any other notice of the adapter's", said(buildTail([idTxt("Compacting...", "~1")], [])), ["Compacting..."]);
    seq = 0;
    check(
      "and a person's message that opens with it",
      said(buildTail([{ seq: 1, ts: 1000, event: { type: "text", role: "user", thought: false, text: stopped, messageId: "~1" } } as never], [])),
      [stopped],
    );
    seq = 0;
    const one = buildTail([idTxt(logged, "~1")], []).rows[0];
    seq = 0;
    const two = buildTail([idTxt(logged, "~1"), idTxt(logged, "~2")], []).rows[0];
    check(
      "a row whose count moved is redrawn, and one whose count did not is not",
      [one !== undefined && two !== undefined && sameNode(one, two), one !== undefined && sameNode(one, { ...one })],
      [false, true],
    );
    const daemonSrc = readFileSync(new URL("../../../src/session.ts", import.meta.url), "utf8");
    const tailSrc = readFileSync(new URL("../src/ui/tail.ts", import.meta.url), "utf8");
    check(
      "the sentence matched and the words logged are the daemon's own, character for character",
      ['const TASK_STOPPED_PREFIX = "**Task stopped by user:** ";', 'const TASK_STOPPED_TEXT = "1 task stopped";'].map(
        (line) => daemonSrc.includes(line) && tailSrc.includes(line),
      ),
      [true, true],
    );
  }

  // Driven through `buildTail` rather than `mergeUpdates`: the construction site is what can drop a field.
  {
    seq = 0;
    const shot = { uploadId: "a_1", name: "image-a1.png", mime: "image/png", bytes: 4096 };
    const withImage = (id: string): never =>
      ({
        seq: (seq += 1),
        ts: seq * 1000,
        event: {
          type: "tool_call_update",
          toolCallId: id,
          title: null,
          status: "completed",
          locations: [],
          rawInput: null,
          content: null,
          images: [shot],
          parentToolCallId: null,
        },
      }) as never;
    const tail = buildTail([call("c1"), withImage("c1")], []);
    const node = tail.rows[0] as { kind: string; images: readonly unknown[] };
    check("a tool card is what comes out", node.kind, "tool");
    check("and it carries the image the tool returned", node.images, [shot]);
  }

  {
    seq = 0;
    const bare = (id: string): never =>
      ({
        seq: (seq += 1),
        ts: seq * 1000,
        event: { type: "tool_call_update", toolCallId: id, title: null, status: "completed", locations: [], rawInput: null, content: ["done"], parentToolCallId: null },
      }) as never;
    const tail = buildTail([call("c2"), bare("c2")], []);
    check("a daemon that sends none yields an empty list", (tail.rows[0] as { images: readonly unknown[] }).images, []);
  }

  {
    seq = 0;
    const tail = buildTail([txt("thinking", "agent", true), txt("saying", "agent", false)], []);
    check("a thought draws nothing at all", tail.rows.map((r) => r.key), ["t2"]);
    // Optional: the regression above empties `rows`, and a throw would take the sections below with it.
    check("and the speech beside it is untouched", (tail.rows[0] as { text?: string } | undefined)?.text, "saying");
  }

  {
    seq = 0;
    const tail = buildTail(
      [txt("before.", "agent", false), txt("reasoning", "agent", true), txt("after.", "agent", false)],
      [],
    );
    check("speech either side of a thought stays two runs", tail.rows.map((r) => r.key), ["t1", "t3"]);
    check(
      "rather than being run together",
      tail.rows.map((r) => (r as { text: string }).text),
      ["before.", "after."],
    );
  }

  {
    // Four chunks, because only the text shows a run joined backwards.
    seq = 0;
    check(
      "a four-chunk run joins in document order",
      (buildTail([txt("one "), txt("two "), txt("three "), txt("four")], []).rows[0] as { text: string }).text,
      "one two three four",
    );

    seq = 0;
    const split = buildTail(
      [txt("a1 "), txt("a2 "), txt("mm", "agent", true), txt("b1 "), txt("b2")],
      [],
    );
    check(
      "and so does each side of a thought that flushed it",
      split.rows.map((r) => (r as { text: string }).text),
      ["a1 a2 ", "b1 b2"],
    );
  }

  {
    seq = 0;
    const tail = buildTail([txt("t1", "agent", true), txt("t2", "agent", true), txt("a"), txt("b", "user")], []);
    check("a thought draws no row", tail.rows.map((r) => r.key), ["t3", "t4"]);
  }

  // The third argument is the lowest seq drawn: that of the newest `context_cleared`.
  {
    seq = 0;
    const tail = buildTail([txt("a"), txt("b"), txt("c")], [], 2);
    check("a run is built from everything at or above the cut", (tail.rows[0] as { text: string }).text, "bc");
    check("and what is below it is counted", tail.hidden, 1);
  }

  {
    seq = 0;
    const tail = buildTail([call("a"), call("b"), call("c")], [], 2);
    check("only what is at or above the cut is drawn", drawn(tail.rows), ["e2", "e3"]);

    // Three text events below the cut coalesce to one row, so only this fixture tells events from rows.
    seq = 0;
    check(
      "and `hidden` counts events, not rows",
      buildTail([txt("a"), txt("b"), txt("c"), call("d")], [], 4).hidden,
      3,
    );
  }

  {
    seq = 0;
    check("with no cut nothing is hidden at all", buildTail([call("a"), call("b")], []).hidden, 0);
  }

  {
    seq = 0;
    const events = [call("a"), call("b"), call("c")];
    const tail = buildTail(events, [{ from: 3, to: 4, reason: "evicted" } as never]);
    check(
      "a gap inside the window sorts just before the event it precedes",
      drawn(tail.rows),
      ["e1", "e2", "g3", "e3"],
    );
  }

  {
    seq = 0;
    const tail = buildTail(
      [call("a"), call("b"), call("c"), call("d")],
      [{ from: 2, to: 2, reason: "evicted" } as never],
      3,
    );
    check("and one below it is not drawn", drawn(tail.rows), ["e3", "e4"]);
  }
}

process.stdout.write("\none tool call is five events\n");
{
  // A single claude `echo`: a call plus four updates, with each field a person wants on a different one.
  const upd = (
    over: Partial<Parameters<typeof mergeUpdates>[0][number]>,
  ): Parameters<typeof mergeUpdates>[0][number] => ({
    ts: 0,
    status: null,
    title: null,
    rawInput: null,
    locations: [],
    content: null,
    ...over,
  });

  const merged = mergeUpdates([
    upd({ ts: 1, title: "echo hi-there", rawInput: { command: "echo hi-there" } }),
    upd({ ts: 2, title: "echo hi-there", rawInput: { command: "echo hi-there", description: "Echo" }, content: ["Echo hi-there"] }),
    upd({ ts: 3 }),
    upd({ ts: 4, status: "completed", content: ["```console\nhi-there\n```"] }),
  ]);

  const call = { title: "Terminal", kind: "execute" as const, status: "pending" as const, rawInput: {}, locations: [] };
  const drawn = resolveTool(call, merged);

  check("the update's title beats the call's", drawn.title, "echo hi-there");
  check("and a later update's arguments beat an empty call's", drawn.rawInput, {
    command: "echo hi-there",
    description: "Echo",
  });
  check("each content block that says something of its own is kept, in order", drawn.output, [
    "Echo hi-there",
    "```console\nhi-there\n```",
  ]);
  check("the newest status wins", drawn.status, "completed");
  check(
    "a call with no updates at all is drawn from itself",
    resolveTool({ ...call, title: "Terminal", rawInput: { command: "x" } }, null).title,
    "Terminal",
  );

  const refined = resolveTool(
    { ...call, title: "Web search", rawInput: { type: "webSearch", id: "exec-2810", query: "", action: null } },
    mergeUpdates([
      upd({ ts: 1, status: "completed", title: "Web search: red mullet", rawInput: { type: "webSearch", id: "exec-2810", query: "red mullet", action: null } }),
    ]),
  );
  check("a refined set of arguments beats the call's own placeholders", refined.rawInput, {
    type: "webSearch",
    id: "exec-2810",
    query: "red mullet",
    action: null,
  });
  check("so the arguments and the title agree", refined.title, "Web search: red mullet");

  const bodyOnly = resolveTool({ ...call, title: "Write" }, mergeUpdates([upd({ ts: 1, rawInput: { content: "hello" } })]));
  check("arguments that are only a body are kept rather than dropped as empty", bodyOnly.rawInput, { content: "hello" });

  const shortQuery = "red mullet fish Mullus barbatus description distribution feeding ...";
  check("a card that would open to the row's own text does not open", opensToAnything({
    detail: shortQuery,
    headline: shortQuery,
    outputBlocks: 0,
    locations: 0,
    children: 0,
    titleClipped: false,
    changes: 0,
  }), false);
  const longCommand = "x".repeat(SUMMARY_CHARS + 1);
  check("but one the row had to cut short does", opensToAnything({
    detail: longCommand,
    headline: longCommand,
    outputBlocks: 0,
    locations: 0,
    children: 0,
    titleClipped: false,
    changes: 0,
  }), true);
  check("and so does anything the row is not showing at all", [
    // A subagent's row carries a duration where the detail is the command.
    opensToAnything({ detail: "npm test", headline: "1.2s", outputBlocks: 0, locations: 0, children: 0, changes: 0, titleClipped: false }),
    opensToAnything({ detail: shortQuery, headline: shortQuery, outputBlocks: 1, locations: 0, children: 0, changes: 0, titleClipped: false }),
    opensToAnything({ detail: shortQuery, headline: shortQuery, outputBlocks: 0, locations: 1, children: 0, changes: 0, titleClipped: false }),
    opensToAnything({ detail: shortQuery, headline: shortQuery, outputBlocks: 0, locations: 0, children: 1, changes: 0, titleClipped: false }),
  ], [true, true, true, true]);
  check("a call that changed a file opens on that alone", opensToAnything({
    detail: null,
    headline: null,
    outputBlocks: 0,
    locations: 0,
    children: 0,
    titleClipped: false,
    changes: 1,
  }), true);
  check("a call with nothing at all stays shut", opensToAnything({
    detail: null,
    headline: null,
    outputBlocks: 0,
    locations: 0,
    children: 0,
    titleClipped: false,
    changes: 0,
  }), false);
  const queries =
    "Web search: red mullet fish Mullus barbatus description distribution feeding, Mullus barbatus FAO species fact sheet, red mullet Black Sea official source";
  check("a title too long for its row is clipped, and says so", [
    clipTitle(queries).clipped,
    clipTitle(queries).text.length,
    clipTitle("Bash").clipped,
    clipTitle("Bash").text,
  ], [true, TITLE_CHARS + 1, false, "Bash"]);
  check("a near miss is left whole rather than costing a line", [
    clipTitle("x".repeat(TITLE_CHARS + 1)).clipped,
    clipTitle("x".repeat(TITLE_CHARS + TITLE_OVERFLOW_MIN)).clipped,
    clipTitle("x".repeat(TITLE_CHARS + TITLE_OVERFLOW_MIN + 1)).clipped,
  ], [false, false, true]);

  const readTitle = "Read file '/Users/u/.codex/skills/.system/openai-docs/SKILL.md'";
  const readPath = "/Users/u/.codex/skills/.system/openai-docs/SKILL.md";
  const truncatedQuery = "red mullet fish Mullus barbatus description distribution feeding ...";
  check("an echo of the title is not drawn beside it", [
    headlineWorthDrawing(readTitle, readPath),
    headlineWorthDrawing(queries, truncatedQuery),
    headlineWorthDrawing("node /a/b/c.mjs", "node /a/b/c.mjs"),
    headlineWorthDrawing("Bash", null),
  ], [false, false, false, false]);
  check("and a headline that says something new is", [
    headlineWorthDrawing("Bash", "npm test"),
    headlineWorthDrawing("Edit", "/w/a.ts"),
    headlineWorthDrawing("Task", "1.2s"),
  ], [true, true, true]);
  check("and that alone makes the card open", opensToAnything({
    detail: null,
    headline: null,
    outputBlocks: 0,
    locations: 0,
    children: 0,
    changes: 0,
    titleClipped: true,
  }), true);

  check("the arguments are not drawn when the row has already said them", [
    detailWorthDrawing(shortQuery, shortQuery),
    detailWorthDrawing(longCommand, longCommand),
    detailWorthDrawing("npm test", "1.2s"),
    detailWorthDrawing(null, null),
  ], [false, true, true, false]);

  check(
    "an update that omits the parent does not erase one that named it",
    mergeUpdates([
      upd({ ts: 1, parentToolCallId: "toolu_parent" }),
      upd({ ts: 2, parentToolCallId: null }),
    ]).parentToolCallId,
    "toolu_parent",
  );

  // `supersedes` cannot see the compact restatement and `restatesInput` cannot run inside the fold, so both are needed.
  const streamed = mergeUpdates([
    upd({ ts: 1, content: ["{"] }),
    upd({ ts: 2, content: ['{"path": "a.py"'] }),
    upd({ ts: 3, content: ['{"path": "a.py", "content": "x"}'] }),
    upd({ ts: 4, title: "Writing a.py", rawInput: { path: "a.py", content: "x" }, content: ['{"path":"a.py","content":"x"}'] }),
    upd({ ts: 5, status: "completed", content: ["Wrote 1 byte to a.py"] }),
  ]);
  check("a streamed call draws its result and nothing else", streamed.content, ["Wrote 1 byte to a.py"]);
  check("and still knows what it was called with", streamed.rawInput, { path: "a.py", content: "x" });

  check("a block that extends the last supersedes it", supersedes('{"a": 1', "{"), true);
  check("one that merely repeats it does not", supersedes("{", "{"), false);
  check("nor does an unrelated one", supersedes("Wrote 1 byte", "{"), false);
  check("so an exact repeat is left standing", mergeUpdates([
    upd({ ts: 1, content: ["same"] }),
    upd({ ts: 2, content: ["same"] }),
  ]).content, ["same", "same"]);

  check("the arguments, compact, are not a result", restatesInput('{"a":1}', { a: 1 }), true);
  // The one the byte test misses, and the reason this parses rather than compares.
  check("nor are they pretty-printed", restatesInput('{"a": 1}', { a: 1 }), true);
  check("a different object is a result", restatesInput('{"a":2}', { a: 1 }), false);
  check("and so is anything that is not JSON", restatesInput("Wrote 1 byte to a.py", { a: 1 }), false);
  check("a call with no arguments restates nothing", restatesInput("{}", null), false);
}
