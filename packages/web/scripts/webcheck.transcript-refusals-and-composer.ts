import { readFileSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { srcFile, stripComments, indexCss } from "./webcheck.source.js";
import { TRANSCRIPT_SILENT, buildTail, canCancelTurn, cancelInFlight, focusWorthKeeping, formatLocation, isTerminal, needsHuman, permissionDecisions, refused, showsInTranscript, showsWorking, stripFence, toolSummary, workingUnprompted } from "./webcheck.modules.js";

process.stdout.write("\nwhat the transcript refuses to draw\n");
{
  let seq = 0;
  const ev = (event: Record<string, unknown>): never =>
    ({ seq: (seq += 1), ts: seq * 1000, event }) as never;
  const prompt = (text: string): never => ev({ type: "prompt", text, attachments: [] });
  const status = (value: string): never => ev({ type: "status", status: value, exit: null });
  const workspace = (...warnings: { code: string; message: string }[]): never =>
    ev({
      type: "workspace",
      mode: "worktree",
      root: "/w",
      requestedCwd: "/p",
      branch: "b",
      baseCommit: "c",
      plainReason: null,
      warnings,
    });
  const turnEnd = (stopReason: string): never => ev({ type: "turn_end", stopReason, usage: null });
  const asked = (permissionId: string | null): never =>
    ev({
      type: "permission_request",
      permissionId,
      toolCallId: null,
      title: "run rm -rf",
      options: [],
      decision: null,
    });
  const answered = (permissionId: string): never =>
    ev({
      type: "permission_resolved",
      permissionId,
      toolCallId: null,
      title: "run rm -rf",
      outcome: "selected",
      optionId: "allow",
      by: "client",
    });

  const drawn = (event: Record<string, unknown>): boolean => showsInTranscript(event as never);

  check(
    "chrome that is always on screen draws no row",
    ["status", "workspace", "agent_config", "session_started", "agent_log", "other"].map((type) =>
      drawn({ type }),
    ),
    [false, false, false, false, false, false],
  );
  check(
    "and everything somebody came to read still does",
    [
      "prompt",
      "file_change",
      "permission_request",
      "permission_resolved",
      "plan",
      "context_cleared",
      "file_sent",
      "tasks_proposed",
      "board_proposed",
      "board_applied",
      "error",
    ].map((type) => drawn({ type })),
    [true, true, true, true, true, true, true, true, true, true, true],
  );
  check("an ordinary turn ending is not news", drawn({ type: "turn_end", stopReason: "end_turn" }), false);
  check(
    "but a turn that did not finish is",
    ["max_tokens", "refusal", "cancelled"].map((reason) => drawn({ type: "turn_end", stopReason: reason })),
    [true, true, true],
  );
  check(
    "one the daemon ended for silence leaves no line: the working line stopping is the whole of it",
    drawn({ type: "turn_end", stopReason: "abandoned" }),
    false,
  );
  check(
    "and a turn the agent rejected is not, because the error above it already said so",
    drawn({ type: "turn_end", stopReason: "agent_error" }),
    false,
  );
  check(
    "the three with their own node kinds are not silent",
    ["text", "tool_call", "tool_call_update"].map((type) => drawn({ type })),
    [true, true, true],
  );

  {
    seq = 0;
    const tail = buildTail([status("idle"), workspace(), prompt("hello"), turnEnd("end_turn")], []);
    check("only the prompt survives a turn's worth of chrome", tail.rows.map((r) => r.key), ["e3"]);
  }

  {
    seq = 0;
    const tail = buildTail([status("starting"), status("idle"), prompt("a"), prompt("b")], [], 3);
    check("a suppressed event draws no row above the cut either", tail.rows.map((r) => r.key), ["e3", "e4"]);
    check("while `hidden` goes on counting events rather than rows", tail.hidden, 2);
  }

  {
    seq = 0;
    const events = [
      workspace({ code: "dirty_source", message: "uncommitted work is not in this session" }),
    ];
    check("a workspace event draws no row", buildTail(events, []).rows.length, 0);
    check("because the type is suppressed by name", TRANSCRIPT_SILENT.has("workspace"), true);
  }

  {
    seq = 0;
    const settled = buildTail([asked("p1"), answered("p1")], []);
    check("a request whose answer follows is drawn once, by the answer", settled.rows.map((r) => r.key), ["e2"]);
  }

  {
    seq = 0;
    const lost = buildTail([asked("p1"), prompt("still there?")], []);
    check("a request nothing ever answered keeps its row", lost.rows.map((r) => r.key), ["e1", "e2"]);
  }

  {
    seq = 0;
    const two = buildTail([asked("p1"), asked("p2"), answered("p2")], []);
    check("the merge is by id and not by adjacency", two.rows.map((r) => r.key), ["e1", "e3"]);
  }

  {
    seq = 0;
    check("a request with no id is never merged away", buildTail([asked(null)], []).rows.length, 1);
  }

  {
    const withOptions = (permissionId: string): never =>
      ev({
        type: "permission_request",
        permissionId,
        toolCallId: null,
        title: "run rm -rf",
        options: [
          { optionId: "o-yes", name: "Allow", kind: "allow_once" },
          { optionId: "o-no", name: "Deny", kind: "reject_once" },
        ],
        decision: null,
      });
    const answeredWith = (permissionId: string, optionId: string | null): never =>
      ev({
        type: "permission_resolved",
        permissionId,
        toolCallId: null,
        title: "run rm -rf",
        outcome: optionId === null ? "cancelled" : "selected",
        optionId,
        by: "client",
      });

    seq = 0;
    const denied = permissionDecisions([withOptions("p1"), answeredWith("p1", "o-no")]);
    check("a denial is recorded as a refusal", denied.get("p1"), "reject_once");
    check("and reads as refused", refused(denied.get("p1")), true);

    seq = 0;
    const allowed = permissionDecisions([withOptions("p2"), answeredWith("p2", "o-yes")]);
    check("an approval is not", [allowed.get("p2"), refused(allowed.get("p2"))], ["allow_once", false]);

    seq = 0;
    const strange = permissionDecisions([withOptions("p3"), answeredWith("p3", "o-elsewhere")]);
    check("an option the request never offered is unknown", strange.has("p3"), false);
    check("and unknown is never treated as a refusal", refused(strange.get("p3")), false);

    seq = 0;
    check(
      "a cancelled request records no option",
      permissionDecisions([withOptions("p4"), answeredWith("p4", null)]).has("p4"),
      false,
    );

    seq = 0;
    check(
      "a resolution with no request in the window is unknown rather than approved",
      refused(permissionDecisions([answeredWith("p5", "o-no")]).get("p5")),
      false,
    );
  }
}

process.stdout.write("\nan event nobody draws does not break the message\n");
{
  let seq = 0;
  const at = (event: Record<string, unknown>): never =>
    ({ seq: (seq += 1), ts: seq * 1000, event }) as never;
  const say = (text: string): never => at({ type: "text", role: "agent", thought: false, text });
  const log = (line: string): never => at({ type: "agent_log", line });
  const other = (): never => at({ type: "other", sessionUpdate: "session_info_update", raw: null });
  const status = (value: string): never => at({ type: "status", status: value, exit: null });
  const turnEnd = (stopReason: string): never => at({ type: "turn_end", stopReason, usage: null });
  const call = (id: string): never =>
    at({
      type: "tool_call",
      toolCallId: id,
      title: id,
      kind: "other",
      status: "pending",
      locations: [],
      rawInput: null,
      parentToolCallId: null,
    });

  const texts = (events: readonly never[]): string[] =>
    buildTail(events, []).rows.map((row) => (row as { text?: string }).text ?? `[${row.kind}]`);

  {
    seq = 0;
    check(
      "an agent_log between two chunks does not split the sentence",
      texts([say("here is the pl"), log("[debug] tool resolved"), say("an:")]),
      ["here is the plan:"],
    );
    seq = 0;
    check("and it draws no row of its own", buildTail([say("a"), log("x"), say("b")], []).rows.length, 1);
  }

  {
    const update = (id: string, status: string | null, parent: string | null): never =>
      at({ type: "tool_call_update", toolCallId: id, title: null, status, locations: [], rawInput: null, content: null, parentToolCallId: parent, backgrounded: false });
    const child = (id: string, parent: string): never =>
      at({ type: "tool_call", toolCallId: id, title: id, kind: "fetch", status: "pending", locations: [], rawInput: null, parentToolCallId: parent });
    seq = 0;
    const head = call("agent");
    check(
      "a subagent's step finishing mid-message does not split the word",
      texts([head, say("формат: «а"), update("search", null, "agent"), update("search", "completed", "agent"), say("удит релиза")]).slice(1),
      ["формат: «аудит релиза"],
    );
    seq = 0;
    check(
      "nor does a subagent's step starting",
      texts([call("agent"), say("по"), child("search", "agent"), say("ддакивания")]).slice(1),
      ["поддакивания"],
    );
    seq = 0;
    check(
      "nor an update to the agent's own earlier call",
      texts([call("bash"), say("a"), update("bash", "completed", null), say("b")]).slice(1),
      ["ab"],
    );
    seq = 0;
    check(
      "but the agent's own new call still ends the message",
      texts([say("a"), call("bash"), say("b")]),
      ["a", "[tool]", "b"],
    );
  }

  {
    const plan = (): never => at({ type: "plan", entries: [] });
    seq = 0;
    check(
      "a drawn plan is a real boundary between two messages",
      texts([say("here is the pl"), plan(), say("an:")]),
      ["here is the pl", "[event]", "an:"],
    );
    seq = 0;
    check(
      "and a suppressed one does not silently join them",
      texts([say("a"), plan(), plan(), say("b")]),
      ["a", "[event]", "b"],
    );
  }

  {
    seq = 0;
    check(
      "nor does codex's session_info_update",
      texts([say("```ts\nconst a = 1;\n"), other(), say("```")]),
      ["```ts\nconst a = 1;\n```"],
    );
  }

  {
    seq = 0;
    check("a status line does not either", texts([say("one "), status("running"), say("two")]), ["one two"]);
  }

  {
    seq = 0;
    check(
      "the merged run is one row, keyed by its first event",
      buildTail([say("a"), log("x"), say("b")], []).rows.map((row) => row.key),
      ["t1"],
    );
  }

  {
    seq = 0;
    check(
      "a turn ending still separates two turns",
      texts([say("first turn."), turnEnd("end_turn"), say("second turn.")]),
      ["first turn.", "second turn."],
    );
    seq = 0;
    check(
      "and a tool call still separates what it sits between",
      texts([say("before "), call("c1"), say("after")]),
      ["before ", "[tool]", "after"],
    );
  }

  {
    seq = 0;
    check(
      "a burst of them is still one message",
      texts([say("a"), log("x"), other(), log("y"), say("b")]),
      ["ab"],
    );
  }
}

process.stdout.write("\nwhose focus is worth keeping\n");
{
  const el = (over: Record<string, unknown>): unknown => ({
    tagName: "BUTTON",
    getAttribute: () => null,
    ...over,
  });

  check("a row button that merely took a click is not worth keeping", focusWorthKeeping(el({})), false);
  check("nor is nothing at all", [focusWorthKeeping(null), focusWorthKeeping(undefined)], [false, false]);
  check(
    "a text field somebody is typing in is",
    ["INPUT", "TEXTAREA", "SELECT"].map((tagName) => focusWorthKeeping(el({ tagName }))),
    [true, true, true],
  );
  check("so is a contenteditable", focusWorthKeeping(el({ isContentEditable: true })), true);
  check(
    "an open menu is, and a closed one is not",
    [
      focusWorthKeeping(el({ getAttribute: (n: string) => (n === "aria-expanded" ? "true" : null) })),
      focusWorthKeeping(el({ getAttribute: (n: string) => (n === "aria-expanded" ? "false" : null) })),
    ],
    [true, false],
  );
}

process.stdout.write("\nwho is working, and what the box says\n");
{
  const session = (over: Record<string, unknown>): never =>
    ({
      status: "running",
      turn: 1,
      pendingPermissions: [],
      exit: null,
      agentSessionId: "a",
      resume: null,
      ...over,
    }) as never;

  check("a turn with nothing waiting on you is working", showsWorking(session({})), true);
  check("no turn is not", showsWorking(session({ turn: null })), false);

  const unprompted = (over: Record<string, unknown> = {}): never =>
    session({ turn: null, turnStartedAt: null, unpromptedSince: 5, ...over });
  check("work nobody prompted is working", [workingUnprompted(unprompted()), showsWorking(unprompted())], [true, true]);
  check(
    "a daemon too old to say, or one saying no, is not",
    [workingUnprompted(session({ turn: null })), workingUnprompted(unprompted({ unpromptedSince: null }))],
    [false, false],
  );
  check(
    "and it waits on you exactly as a turn does",
    showsWorking(unprompted({ status: "blocked", pendingPermissions: [{ permissionId: "p" }] })),
    false,
  );
  check(
    "and does not outlive the session",
    ["exited", "failed", "interrupted"].map((status) => showsWorking(unprompted({ status }))),
    [false, false, false],
  );
  check(
    "a pending permission is not working, it is waiting for you",
    showsWorking(session({ status: "blocked", pendingPermissions: [{ permissionId: "p" }] })),
    false,
  );
  check(
    "and a session that ended mid-turn does not blink for ever",
    ["exited", "failed", "interrupted"].map((status) => showsWorking(session({ status }))),
    [false, false, false],
  );

  check("there is a turn to stop while the agent works", canCancelTurn(session({})), true);
  check(
    "and while it waits on you, which is where showsWorking says no",
    [
      canCancelTurn(session({ status: "blocked", pendingPermissions: [{ permissionId: "p" }] })),
      showsWorking(session({ status: "blocked", pendingPermissions: [{ permissionId: "p" }] })),
    ],
    [true, false],
  );
  check("nothing to stop with no turn", canCancelTurn(session({ turn: null })), false);
  check(
    "but something to stop with no turn while the agent works or waits (Q2.232)",
    [
      canCancelTurn(unprompted()),
      canCancelTurn(session({ turn: null, status: "blocked", pendingElicitations: [{ elicitationId: "e" }] })),
    ],
    [true, true],
  );
  check(
    "and still nothing once the session is over or going",
    ["exited", "stopping"].map((status) => canCancelTurn(unprompted({ status }))),
    [false, false],
  );
  check(
    "and nothing to stop on a session that has ended",
    ["exited", "failed", "interrupted"].map((status) => canCancelTurn(session({ status }))),
    [false, false, false],
  );
  check("nor on one somebody is already stopping", canCancelTurn(session({ status: "stopping" })), false);
  check("which isTerminal does not say", isTerminal("stopping"), false);

  check("nobody has asked yet", cancelInFlight(session({})), false);
  check("somebody has", cancelInFlight(session({ cancelRequestedAt: 1 })), true);
  check("an older daemon that cannot say reads as no cancel", cancelInFlight(session({ cancelRequestedAt: undefined })), false);
  check(
    "and a stale marker with no turn is not a cancel in flight",
    cancelInFlight(session({ turn: null, cancelRequestedAt: 1 })),
    false,
  );
  check(
    "while a cancel of unprompted work is, until that work ends",
    [cancelInFlight(unprompted({ cancelRequestedAt: 1 })), cancelInFlight(unprompted({ cancelRequestedAt: 1, unpromptedSince: null }))],
    [true, false],
  );

  {
    const parked = session({ turn: 4, status: "blocked", pendingPermissions: [{ permissionId: "p" }] });
    check(
      "a blocked session is never also a working one, whatever this grid says",
      [needsHuman(parked), showsWorking(parked)],
      [true, false],
    );
  }

}

process.stdout.write("\nthe send slot swaps rather than jumps\n");
{

  const css = indexCss().replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (selector: string): string =>
    new RegExp(`\\n${selector.replace(/[.*]/g, "\\$&")} \\{([^}]*)\\}`).exec(css)?.[1] ?? "";
  const swapIn = rule(".swap-in");
  const swapOut = rule(".swap-out");
  const glyphIn = rule(".swap-in svg");
  check("the three swap rules were found", [swapIn !== "", swapOut !== "", glyphIn !== ""], [true, true, true]);
  check(
    "arriving eases out and leaving eases in, as rise does",
    [/ease-out/.test(swapIn) && /ease-out/.test(glyphIn), /ease-in\b/.test(swapOut) && !/ease-out/.test(swapOut)],
    [true, true],
  );
  check("the arriving layer only fades", /transform/.test(swapIn), false);
  const starting = /@starting-style \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  check(
    "and starts from nothing, its glyph from half size",
    [/\.swap-in \{\s*opacity: 0;\s*\}/.test(starting), /\.swap-in svg \{\s*transform: scale\(0\.5\);\s*\}/.test(starting)],
    [true, true],
  );
  check("the leaving one fades and shrinks", [/opacity: 0;/.test(swapOut), /transform: scale\(0\.6\);/.test(swapOut)], [
    true,
    true,
  ]);

}

process.stdout.write("\nwhat a collapsed row says, and what a fence hides\n");
{
  check("a fence wrapping the whole block is removed", stripFence("```console\nhi-there\n```"), "hi-there");
  check("a lone fence line is not a wrapper", stripFence("```"), "```");
  check(
    "and a fence in the middle is part of what the tool printed",
    stripFence("before\n```\ninner\n```"),
    "before\n```\ninner\n```",
  );
  check("text with no fence at all is untouched", stripFence("plain\noutput"), "plain\noutput");

  check(
    "a command is what a collapsed row says",
    toolSummary({ command: "ls -la" }, []),
    { summary: "ls -la", detail: "ls -la" },
  );
  check(
    "and with no arguments it falls back to the first location",
    toolSummary(null, [{ path: "/home/proj/notes.txt", line: 3 }]).summary,
    formatLocation({ path: "/home/proj/notes.txt", line: 3 }),
  );
  check("with neither, it says nothing rather than `{}`", toolSummary({}, []), {
    summary: null,
    detail: null,
  });
  const ROOT = "/Users/me/proj";
  check(
    "with no relativiser at all, nothing moves",
    toolSummary({ file_path: `${ROOT}/src/a.ts` }, []).summary,
    `${ROOT}/src/a.ts`,
  );

}

process.stdout.write("\na failed chip offers a retry only where one can succeed\n");
{
  const { uploadRetryable } = await import("../src/attach.js");
  const { ApiError } = await import("../src/http.js");
  const refusal = (status: number, code: string): InstanceType<typeof ApiError> => new ApiError(status, code, code);
  check(
    "a refusal about the file or the session's room is final",
    [
      uploadRetryable(refusal(409, "upload_limit")),
      uploadRetryable(refusal(413, "upload_quota_exceeded")),
      uploadRetryable(refusal(413, "upload_too_large")),
      uploadRetryable(refusal(400, "invalid_mime")),
    ],
    [false, false, false, false],
  );
  check(
    "while a dropped connection, a rate window and a busy daemon pass",
    [
      uploadRetryable(new TypeError("Failed to fetch")),
      uploadRetryable(refusal(429, "upload_rate_limited")),
      uploadRetryable(refusal(503, "upload_write_failed")),
      uploadRetryable(refusal(408, "timeout")),
    ],
    [true, true, true, true],
  );
}

process.stdout.write("\nan image the session no longer keeps says so\n");
{
  const preview = readFileSync(new URL("../src/ui/ImagePreview.tsx", import.meta.url), "utf8");
  check(
    "a 404 for the upload is its own outcome, not a failure",
    /error\.code === "upload_not_found" \? GONE : null/.test(preview),
    true,
  );
  check("and draws a line naming the file", /if \(gone\) return <p className="[^"]*">\{name\} is no longer kept\.<\/p>;/.test(preview), true);
}

process.stdout.write("\na picture opens whole over the app, and its name and Download are there (Q3.752)\n");
{
  const preview = stripComments(srcFile("ui/ImagePreview.tsx"));
  const viewer = stripComments(srcFile("ui/ImageViewer.tsx"));
  const bubble = stripComments(srcFile("ui/Bubble.tsx"));
  const magnifier = "cursor" + "-zoom";
  check(
    "the picture is a button that opens the viewer, named for the file",
    [/aria-label=\{`Open \$\{name\}`\}/.test(preview), /onClick=\{\(event\) => setOpened\(/.test(preview), /<ImageViewer\b/.test(preview)],
    [true, true, true],
  );
  check("and one that cannot be drawn gives the file's line back in its place", /if \(failed\) return fallback;/.test(preview), true);
  check(
    "the viewer is a sheet, so the app under it is inert, j and k stand down and Escape closes it",
    [/useDismissible\("sheet", onClose, shown\)/.test(viewer), /useLeaving\(open, SHEET_MS\)/.test(viewer)],
    [true, true],
  );
  check(
    "it is portaled to the body above every sheet but a toast, on its own dark ground",
    [/document\.body/.test(viewer), /\$\{LAYER\.overlay\}/.test(viewer), /\bbg-viewer\b/.test(viewer), /\bbg-scrim\b/.test(viewer)],
    [true, true, true, false],
  );
  check(
    "it names the file and offers Download and Close",
    [/\{name\}<\/p>/.test(viewer), /formatBytes\(bytes\)/.test(viewer), /label=\{`Download \$\{name\}`\}/.test(viewer), /label="Close"/.test(viewer)],
    [true, true, true, true],
  );
  check(
    "a press beside the picture closes it, and one on the picture or a button does not, nor one that ends a drag",
    [/if \(dragged\.current\) return;\s*if \(!\(event\.target as Element\)\.closest\("button, img"\)\) onClose\(\);/.test(viewer), /if \(!dragged\.current\) zoomAt\(/.test(viewer)],
    [true, true],
  );
  check(
    "neither the picture nor its thumbnail carries the file out, and a mouse drag pans it while a finger is left to the box",
    [/draggable=\{false\}/.test(viewer), /draggable=\{false\}/.test(preview), /event\.pointerType !== "mouse"/.test(viewer), /scroller\.scrollLeft = held\.left - dx;/.test(viewer)],
    [true, true, true, true],
  );
  check(
    "the magnifier says which way a press goes, and only where it goes somewhere; the bar offers no zoom of its own",
    [new RegExp(`zoom !== null \\? "${magnifier}-out" : zoomable \\? "${magnifier}-in" : ""`).test(viewer), /Actual size|Fit to screen|ZoomIn|ZoomOut/.test(viewer)],
    [true, false],
  );
  check(
    "focus goes back to the thumbnail only after a keyboard open, so a closing key after a click rings nothing",
    [
      /onClick=\{\(event\) => setOpened\(event\.detail === 0 \? "keys" : "pointer"\)\}/.test(preview),
      /keyed=\{opened === "keys"\}/.test(preview),
      /opener\.current = keyed \? thumb : null;/.test(viewer),
      /opener\.current\?\.focus\(\)/.test(viewer),
      /origin\.current\?\.focus\(\)/.test(viewer),
    ],
    [true, true, true, true, false],
  );
  check(
    "the picture grows out of its thumbnail and back into it, hidden meanwhile, and stands still for a reader who asked for that",
    [
      /placed\(at, from\)/.test(viewer),
      /transform: placed\(img\.getBoundingClientRect\(\), to\)/.test(viewer),
      /thumb\.style\.visibility = "hidden";/.test(viewer),
      /if \(!leaving \|\| img === null \|\| still\(\)\) return;/.test(viewer),
    ],
    [true, true, true, true],
  );
  check(
    "the exit ends on the ground's own fade, the element holding useLeaving's handler, so the picture never fades out of place",
    [
      /onAnimationEnd=\{onAnimationEnd\}\s*className=\{`\$\{leaving \? "animate-scrim-out" : "animate-scrim"\} absolute inset-0 bg-viewer`\}/.test(viewer),
      (viewer.match(/leaving \? "animate-scrim-out" : "animate-scrim"/g) ?? []).length,
      /className=\{`\$\{leaving \? "pointer-events-none" : ""\} fixed inset-0/.test(viewer),
    ],
    [true, 2, true],
  );
  check(
    "Download saves the bytes already drawn, and the viewer opens nothing in a tab",
    [/saveBlob\(cache\.get\(cacheKey\)\?\.blob \?\? \(await fetcher\(\)\), name\)/.test(preview), /<a\b|window\.open|<iframe|href=/.test(viewer)],
    [true, false],
  );
  check(
    "a person's picture stands above the bubble, and the bubble lists only the other files",
    [/const pictures = files === null \? \[\] : attachments\.filter\(\(ref\) => previewable\(ref\.mime, ref\.bytes\)\);/.test(bubble), /others\.map\(/.test(bubble), /attachments\.map\(/.test(bubble)],
    [true, true, false],
  );
  check(
    "a tile's picture grows from where it is drawn inside the tile, not from the whole square",
    /Math\.min\(box\.width \/ img\.naturalWidth, box\.height \/ img\.naturalHeight\)/.test(viewer),
    true,
  );
}

process.stdout.write("\npictures put in order before sending\n");
{
  const { reordered } = await import("../src/attach.js");

  const chip = (localId: string): never => ({ localId, state: "ready", uploadId: `u_${localId}` }) as never;
  const list = [chip("p1"), chip("pdf"), chip("p2"), chip("p3")];
  const ids = (rows: readonly { localId: string }[]): string[] => rows.map((item) => item.localId);

  check("the named chips take the places they held, the rest stay put", ids(reordered(list, ["p2", "p3", "p1"])), ["p2", "pdf", "p3", "p1"]);
  check("the same order is the same list, so nothing re-renders", reordered(list, ["p1", "p2", "p3"]) === list, true);
  check("an order naming a chip no longer held is refused whole", reordered(list, ["p2", "gone", "p1"]) === list, true);
  check("and one naming a chip twice", reordered(list, ["p2", "p2", "p1"]) === list, true);
  check("a chip the order does not name keeps its place", ids(reordered([...list, chip("late")], ["p3", "p1", "p2"])), ["p3", "pdf", "p1", "p2", "late"]);

}

process.stdout.write("\nwhat a nameless file gets called\n");
{
  const { pastedName } = await import("../src/attach.js");
  const at = Date.UTC(2026, 7, 4, 9, 15, 30);

  check("a real name is kept", pastedName("shot.png", "image/png", at), "shot.png");
  check("even an odd one", pastedName("Screen Shot 2026.png", "image/png", at), "Screen Shot 2026.png");
  check("whitespace around it is not a name", pastedName("   ", "image/png", at), "pasted-20260804-091530.png");

  check("a nameless png", pastedName("", "image/png", at), "pasted-20260804-091530.png");
  check("a jpeg gets the extension people expect", pastedName("", "image/jpeg", at), "pasted-20260804-091530.jpg");
  check("a subtype with a suffix is not one", pastedName("", "image/svg+xml", at), "pasted-20260804-091530.svg");
  check("an unlisted type takes its subtype", pastedName("", "application/pdf", at), "pasted-20260804-091530.pdf");
  check("a parameter on the type is ignored", pastedName("", "text/csv; charset=utf-8", at), "pasted-20260804-091530.csv");
  check("no type at all still gets a name", pastedName("", "", at), "pasted-20260804-091530.bin");
  check("and neither does a malformed one", pastedName("", "not-a-mime", at), "pasted-20260804-091530.bin");

  const generated = pastedName("", "image/png", at);
  check("what it generates is a single safe segment", /^[A-Za-z0-9._-]+$/.test(generated), true);
}

process.stdout.write("\nwhat may be drawn inline\n");
{
  const { previewable, MAX_PREVIEW_BYTES } = await import("../src/preview.js");

  check("a png draws", previewable("image/png", 1024), true);
  check("a jpeg draws", previewable("image/jpeg", 1024), true);
  check("a gif draws", previewable("image/gif", 1024), true);
  check("a webp draws", previewable("image/webp", 1024), true);
  check("an svg never draws", previewable("image/svg+xml", 1024), false);
  check("nor does a pdf", previewable("application/pdf", 1024), false);
  check("nor does text", previewable("text/plain", 1024), false);
  check("nor an unknown image type", previewable("image/avif", 1024), false);

  check("a parameter on the type is ignored", previewable("image/png; charset=binary", 1024), true);
  check("and case is", previewable("IMAGE/PNG", 1024), true);

  check("exactly at the cap still draws", previewable("image/png", MAX_PREVIEW_BYTES), true);
  check("one byte over does not", previewable("image/png", MAX_PREVIEW_BYTES + 1), false);
  check("a zero size does not", previewable("image/png", 0), false);
  check("nor does a nonsense one", previewable("image/png", Number.NaN), false);
  check("and neither does a file with no type", previewable(null, 1024), false);
}

process.stdout.write("\na path inside the workspace, and one outside it\n");
{
  const { filenameFor, formatBytes, } = await import("../src/paths.js");

  check("the name is the last segment", filenameFor("a/b/c.png"), "c.png");
  check("a bare name is itself", filenameFor("c.png"), "c.png");
  check("a directory has none", filenameFor("a/"), null);
  check("and neither does nothing", filenameFor(""), null);

  check("bytes read as bytes", formatBytes(512), "512 B");
  check("and scale", formatBytes(2048), "2.0 KB");
  check("to something a chip can hold", formatBytes(100 * 1024 * 1024), "100 MB");
}
