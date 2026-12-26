import { readFileSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { stripComments } from "./webcheck.source.js";
import { type BuiltRows, drawn } from "./webcheck.rows.js";
import {
  MAX_CHILDREN,
  agentTasks,
  buildTail,
  foldRuns,
  isDelegation,
  isTerminal,
  outstandingTasks,
  permissionDecisions,
  streamedSinceTool,
  placeNodes,
  runSummary,
  sameNode,
  stillRunning,
} from "./webcheck.modules.js";

process.stdout.write("\na subagent's work, under the tool call that started it\n");
{
  let seq = 0;
  const ev = (event: Record<string, unknown>): never =>
    ({ seq: (seq += 1), ts: seq * 1000, event }) as never;
  const toolCall = (id: string, title: string, parent: string | null = null): never =>
    ev({ type: "tool_call", toolCallId: id, title, kind: "other", status: "pending", locations: [], rawInput: null, parentToolCallId: parent });
  const done = (id: string, parent: string | null = null): never =>
    ev({ type: "tool_call_update", toolCallId: id, title: null, status: "completed", locations: [], rawInput: null, content: null, parentToolCallId: parent });
  const failed = (id: string, parent: string | null = null): never =>
    ev({ type: "tool_call_update", toolCallId: id, title: "boom", status: "failed", locations: [], rawInput: null, content: null, parentToolCallId: parent });

  {
    seq = 0;
    const tail = buildTail(
      [toolCall("task", "Explore the auth code"), toolCall("c1", "grep", "task"), toolCall("c2", "read", "task")],
      [],
    );
    check("a child is placed under its parent and not in the transcript", tail.rows.map((r) => r.key), ["e1"]);
    const task = tail.rows[0] as { children: { key: string }[]; steps: number; latest: string | null };
    check("children keep document order under their parent", task.children.map((c) => c.key), ["e2", "e3"]);
    check("steps counts them", task.steps, 2);
    check("and the newest is what a running header shows", task.latest, "read");
  }

  {
    seq = 0;
    const running = buildTail([toolCall("task", "Explore the auth code"), toolCall("c1", "grep", "task")], []);
    const waiting = outstandingTasks(running.rows);
    check("a spawn nobody has finished is what we are waiting for", waiting.map((t) => t.title), ["Explore the auth code"]);
    check("and it carries what it last did, for the opened list", [waiting[0]?.steps, waiting[0]?.latest], [1, "grep"]);

    seq = 0;
    const finished = buildTail(
      [toolCall("task", "Explore"), toolCall("c1", "grep", "task"), done("task")],
      [],
    );
    check("a spawn that reported finishing is not", outstandingTasks(finished.rows).length, 0);

    seq = 0;
    const backgrounded = buildTail(
      [
        toolCall("bash", "Bash"),
        ev({ type: "tool_call_update", toolCallId: "bash", title: null, status: null, locations: [], rawInput: null, content: null, parentToolCallId: null, backgrounded: true }),
        done("bash"),
      ],
      [],
    );
    check(
      "a call that detached is still marked after its completing update lands",
      (backgrounded.rows[0] as { backgrounded: boolean; status: string }).backgrounded,
      true,
    );
    check(
      "and the status it was sent is kept rather than rewritten",
      (backgrounded.rows[0] as { status: string }).status,
      "completed",
    );
    seq = 0;
    const ordinary = buildTail([toolCall("bash", "Bash"), done("bash")], []);
    check(
      "an ordinary completed call is not marked",
      (ordinary.rows[0] as { backgrounded: boolean }).backgrounded,
      false,
    );

    seq = 0;
    const nested = buildTail(
      [toolCall("outer", "Outer"), toolCall("inner", "Inner", "outer"), toolCall("leaf", "leaf", "inner")],
      [],
    );
    check("a delegation inside a delegation is one thing to wait for", outstandingTasks(nested.rows).length, 1);

    seq = 0;
    const plain = buildTail([toolCall("a", "grep")], []);
    check("an ordinary call is not a task", outstandingTasks(plain.rows).length, 0);

    const node = (over: Record<string, unknown>) =>
      ({ kind: "tool", status: "completed", subagent: false, steps: 0, ...over }) as never;
    check("still-running is pending or in_progress and nothing else", [
      stillRunning(node({ status: "pending" })),
      stillRunning(node({ status: "in_progress" })),
      stillRunning(node({ status: "completed" })),
      stillRunning(node({ status: "failed" })),
    ], [true, true, false, false]);
    check("a delegation is one the agent declared, or one that started work", [
      isDelegation(node({ subagent: true })),
      isDelegation(node({ steps: 3 })),
      isDelegation(node({})),
    ], [true, true, false]);

    seq = 0;
    const sub = (id: string, title: string, parent: string): never =>
      ev({ type: "tool_call", toolCallId: id, title, kind: "other", status: "pending", locations: [], rawInput: null, parentToolCallId: parent, subagent: true });
    const stale = buildTail(
      [toolCall("outer", "Outer"), sub("inner", "Inner", "outer"), toolCall("leaf", "grep", "outer"), done("outer")],
      [],
    );
    check(
      "a child still running under a parent that reported finishing is still a wait",
      outstandingTasks(stale.rows).map((t) => t.title),
      ["Inner"],
    );
  }

  {
    seq = 0;
    const started = (): never => ev({ type: "session_started" });
    const restarted = buildTail(
      [toolCall("task", "Explore"), toolCall("c1", "grep", "task"), started()],
      [],
    );
    check("a restart puts a floor under the transcript", restarted.taskFloor, 3);
    check(
      "and a spawn the previous agent left running is not still a wait",
      outstandingTasks(restarted.rows, restarted.taskFloor).length,
      0,
    );
    check("which is exactly what the ungated walk answers", outstandingTasks(restarted.rows).length, 1);

    seq = 0;
    const after = buildTail(
      [toolCall("old", "Old"), started(), toolCall("new", "New"), toolCall("c1", "grep", "new")],
      [],
    );
    check(
      "a spawn the new agent started is a wait again",
      outstandingTasks(after.rows, after.taskFloor).map((t) => t.title),
      ["New"],
    );

    const ended = (reason: string): never => ev({ type: "turn_end", stopReason: reason, usage: null });
    const spawn = (): never[] => [toolCall("task", "Explore"), toolCall("c1", "grep", "task")];
    seq = 0;
    const cancelled = buildTail([...spawn(), ended("cancelled")], []);
    check(
      "a cancelled turn abandons what it started",
      outstandingTasks(cancelled.rows, cancelled.taskFloor).length,
      0,
    );
    seq = 0;
    const finishedTurn = buildTail([...spawn(), ended("end_turn")], []);
    check("a turn that simply ended does not", finishedTurn.taskFloor, 0);
    check(
      "so its delegation, with a step still at work, is still outstanding, which is the point of the line",
      outstandingTasks(finishedTurn.rows, finishedTurn.taskFloor, finishedTurn.turnEdges).length,
      1,
    );
    seq = 0;
    const unknown = buildTail([...spawn(), ended("max_tokens")], []);
    check("and a reason this client has never heard of cuts", unknown.taskFloor > 0, true);
    seq = 0;
    const failed = buildTail([...spawn(), ended("agent_error")], []);
    check("a turn that ended in an error abandons what it started too", failed.taskFloor > 0, true);
    check(
      "so nothing is left waiting on work that stopped when the turn did",
      outstandingTasks(failed.rows, failed.taskFloor).length,
      0,
    );
    seq = 0;
    const silent = buildTail([...spawn(), ended("abandoned")], []);
    check("a turn ended for silence draws no line and still cuts", silent.taskFloor > 0, true);
    check("and leaves nothing waiting either", outstandingTasks(silent.rows, silent.taskFloor).length, 0);
  }

  // Q3.699: a subagent is background work, running while it runs and finished once it has, wherever its own call says it ended.
  {
    const spawn = (id: string, title: string, input: unknown = null): never =>
      ev({ type: "tool_call", toolCallId: id, title, kind: "think", status: "pending", locations: [], rawInput: input, parentToolCallId: null, subagent: true });
    const step = (id: string, parent: string, over: Record<string, unknown> = {}): never =>
      ev({ type: "tool_call", toolCallId: id, title: id, kind: "execute", status: "pending", locations: [], rawInput: null, parentToolCallId: parent, ...over });
    const said = (id: string, over: Record<string, unknown>): never =>
      ev({ type: "tool_call_update", toolCallId: id, title: null, status: null, locations: [], rawInput: null, content: null, parentToolCallId: null, ...over });
    const turnEnd = (stopReason: string): never => ev({ type: "turn_end", stopReason, usage: null });
    const context = (tail: { turnEdges: never[] | readonly unknown[]; taskFloor: number }, over: Record<string, unknown> = {}): never =>
      ({ edges: tail.turnEdges, floor: tail.taskFloor, live: true, engaged: true, liveCalls: new Set<string>(), ...over }) as never;
    const states = (events: never[], over: Record<string, unknown> = {}): unknown[] => {
      const tail = buildTail(events, []);
      return agentTasks(tail.rows, context(tail, over)).map((task) => [task.title, task.state, task.detached]);
    };

    seq = 0;
    const foreground = [spawn("a", "Explore", { subagent_type: "Explore" }), step("s1", "a"), said("s1", { status: "completed" }), said("a", { status: "completed" })];
    const fg = buildTail(foreground, []);
    const fgTask = agentTasks(fg.rows, context(fg))[0];
    check("a subagent whose call ran until it finished is finished when that call says so", states(foreground), [["Explore", "completed", false]]);
    check("timed by its own call, and named by the kind its arguments give", [fgTask?.startedAt, fgTask?.endedAt, fgTask?.agentType], [1000, 4000, "Explore"]);

    // Q3.750, measured on enzo: a message sent mid-turn made claude drop the response it was streaming, with a subagent it had
    // announced and never run; the newer response ran its own, and nothing ever closed the first call.
    seq = 0;
    const dropped = [spawn("x", "Check"), spawn("y", "Check again"), said("y", { status: "completed" }), turnEnd("end_turn")];
    const droppedTail = buildTail(dropped, []);
    check(
      "a subagent announced and dropped is stopped once its turn ends, beside the one that ran",
      states(dropped),
      [
        ["Check", "stopped", false],
        ["Check again", "completed", false],
      ],
    );
    check(
      "ended when its turn did, and nothing is left to wait for",
      [agentTasks(droppedTail.rows, context(droppedTail))[0]?.endedAt, outstandingTasks(droppedTail.rows, droppedTail.taskFloor, droppedTail.turnEdges).length],
      [4000, 0],
    );
    seq = 0;
    check("before its turn ends it is running", states([spawn("x", "Check")]), [["Check", "running", false]]);
    seq = 0;
    check("and a step of its own begun after the turn's end is it seen working past it", states([spawn("x", "Check"), turnEnd("end_turn"), step("s1", "x")]), [["Check", "running", false]]);
    seq = 0;
    check(
      "as is one finished after it",
      states([spawn("x", "Check"), turnEnd("end_turn"), step("s1", "x"), said("s1", { status: "completed", parentToolCallId: "x" })]),
      [["Check", "running", false]],
    );

    // The daemon marks claude's launch, which completes in seconds while the agent works on (Q6.119).
    seq = 0;
    const launched = [spawn("b", "Research"), said("b", { backgrounded: true }), said("b", { status: "completed" })];
    check("one whose call answered that it runs on is running before its first step lands", states(launched), [["Research", "running", true]]);
    const working = [...launched, step("s1", "b"), said("s1", { status: "completed" })];
    check("and while its steps arrive under a call that has completed", states(working), [["Research", "running", true]]);
    const workingTail = buildTail(working, []);
    check(
      "so the foot waits for it, which the old walk could not see",
      outstandingTasks(workingTail.rows, workingTail.taskFloor, workingTail.turnEdges).length,
      1,
    );
    const turnDone = [...working, turnEnd("end_turn")];
    check("a turn ending after its newest step ends it: claude holds that turn open until it has", states(turnDone), [["Research", "completed", true]]);
    const doneTail = buildTail(turnDone, []);
    check(
      "and it ended when its last step did, not when the turn did",
      agentTasks(doneTail.rows, context(doneTail))[0]?.endedAt,
      5000,
    );
    check("a cancel ending it says it was stopped, not that it finished", states([...working, turnEnd("cancelled")]), [["Research", "stopped", true]]);
    check(
      "but a step after the cancel is the agent seen working past it",
      states([...working, turnEnd("cancelled"), step("s2", "b")]),
      [["Research", "running", true]],
    );
    check("and a session that can no longer report runs nothing", states(working, { live: false }), [["Research", "stopped", true]]);
    // Measured on claude 2.1.288: a turn ended with the subagent waiting on a shell of its own, which woke it outside any turn.
    check(
      "past every turn, it runs while the session is at work, and is over once neither the session nor a step of its own is",
      [states(working), states(working, { engaged: false })],
      [[["Research", "running", true]], [["Research", "completed", true]]],
    );
    check(
      "but a step of its own still running keeps it running with the session idle",
      states([...working, step("s3", "b")], { engaged: false }),
      [["Research", "running", true]],
    );
    const shell = [...working, step("bg", "b"), said("bg", { backgrounded: true }), said("bg", { status: "completed" })];
    check(
      "and so does a step that detached, for as long as the daemon reports its task live",
      [states(shell, { engaged: false, liveCalls: new Set(["bg"]) }), states(shell, { engaged: false })],
      [[["Research", "running", true]], [["Research", "completed", true]]],
    );

    // The hand-back is the run's own end, ahead of the turn's (Q6.119).
    seq = 0;
    const handedBack = [
      spawn("c", "Audit"),
      said("c", { backgrounded: true }),
      said("c", { status: "completed" }),
      step("s1", "c"),
      step("back", "c", { endsDelegation: true }),
      said("back", { status: "completed" }),
    ];
    const handTail = buildTail(handedBack, []);
    check("its closing step ends it at that step, with the turn still running", states(handedBack), [["Audit", "completed", true]]);
    check("timed to the closing step's end", agentTasks(handTail.rows, context(handTail))[0]?.endedAt, 6000);
    check("while a closing step still in flight ends nothing yet", states(handedBack.slice(0, 5)), [["Audit", "running", true]]);

    // An older daemon marks nothing; a step that began after the call reported its end is the same fact, seen.
    seq = 0;
    const unmarked = [spawn("d", "Survey"), said("d", { status: "completed" }), step("s1", "d")];
    check("a step begun after its call completed reads as detached with no marker at all", states(unmarked), [["Survey", "running", true]]);

  }

  {
    const { mayStillReport } = await import("../src/wire.js");
    const snap = (status: string): never => ({ status, turn: null }) as never;
    check("a turn that ended can still be reported on", mayStillReport(snap("idle")), true);
    check("so can one still running", mayStillReport(snap("running")), true);
    check("and a blocked one, deliberately", mayStillReport(snap("blocked")), true);
    check(
      "an ended session is not waiting for anything",
      ["exited", "failed", "interrupted"].map((status) => mayStillReport(snap(status))),
      [false, false, false],
    );
    check("nor is one being stopped", mayStillReport(snap("stopping")), false);
    check("which isTerminal does not say, which is why it is its own clause", isTerminal("stopping"), false);
  }

  // Q3.644: what the working line counts, and what counting it costs.
  {

    seq = 0;
    const text = (body: string, over: Record<string, unknown> = {}): never =>
      ev({ type: "text", role: "agent", thought: false, text: body, messageId: null, ...over });
    const opening = [ev({ type: "prompt", text: "go", attachments: null }), text("abcd"), text("efgh", { thought: true })];
    check(
      "the agent's words count and so do its thoughts, which are logged though never drawn",
      streamedSinceTool([...opening, text("zzzz", { role: "user" })]),
      8,
    );
    const called = [...opening, toolCall("t1", "Terminal")];
    check("a tool call starts it again", streamedSinceTool(called), 0);
    check("so a tool's own progress adds nothing", streamedSinceTool([...called, done("t1")]), 0);
    const answered = [...called, done("t1"), text("12345678")];
    check("and what the agent says after it is counted from there", streamedSinceTool(answered), 8);
    const ended = [...answered, ev({ type: "turn_end", stopReason: "end_turn", usage: null })];
    check("a turn's end starts it again", streamedSinceTool(ended), 0);
    check(
      "so work nobody prompted is counted from the end of the turn before it",
      streamedSinceTool([...ended, text("abcd")]),
      4,
    );
    check(
      "and so is a cleared conversation",
      streamedSinceTool([...answered, ev({ type: "context_cleared", agentSessionId: "b", previousAgentSessionId: "a" }), text("ab")]),
      2,
    );
    check("an empty window counts nothing", streamedSinceTool([]), 0);

    // A window opened mid-run must not be remembered short once the history under it arrives.
    seq = 100;
    const late = [text("abcd"), text("efgh")];
    check("a window that starts mid-run counts what it holds", streamedSinceTool(late), 8);
    seq = 90;
    const history = [toolCall("t2", "Read"), text("wxyz")];
    check("and the full count once history pages in beneath it", streamedSinceTool([...history, ...late]), 12);

    // The cost claim, counted rather than timed: a new event reads the one before it and itself, and nothing else.
    seq = 0;
    const long = [toolCall("t3", "Terminal"), ...Array.from({ length: 5_000 }, () => text("abcd"))];
    check("five thousand chunks count once", streamedSinceTool(long), 20_000);
    let reads = 0;
    const watched = new Proxy([...long, text("efgh")], {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) reads += 1;
        return Reflect.get(target, key, receiver);
      },
    });
    check("and the next token costs a step, not a walk", [streamedSinceTool(watched), reads <= 3], [20_004, true]);
  }

  {

    const taskCssEarly = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");

    const panelCss = taskCssEarly;
    // The sheet's exit runs on the one sheet clock; sheetMotion.ts's SHEET_MS is pinned to it in webcheck.sheets.ts.
    const sheetOutMs = /--animate-sheet-out:\s*sheet-out\s+var\(--sheet-ms\)[^;]*\bboth\b/.test(panelCss)
      ? Number(/--sheet-ms:\s*(\d+)ms;/.exec(panelCss)?.[1] ?? Number.NaN)
      : Number.NaN;
    const riseOutMs = Number(/--animate-rise-out:\s*rise-out\s+(\d+)ms[^;]*\bboth\b/.exec(panelCss)?.[1] ?? Number.NaN);
    check("and the card's exit is the shorter, since it travels six pixels", riseOutMs < sheetOutMs, true);

    const paneHandleSrc = stripComments(readFileSync(new URL("../src/ui/PaneHandle.tsx", import.meta.url), "utf8"));
    check(
      "and what it spends is clamped against the room there actually is",
      [
        /--task-fit:\s*min\(var\(--task-w\), calc\(var\(--task-room\) - [\d.]+rem\)\)/.test(taskCssEarly),
        /@media \(min-width: 64rem\) \{\s*:root \{\s*--task-room: calc\(100vw - var\(--rail-w\)\)/.test(taskCssEarly),
        /getPropertyValue\(pane\.prop\)/.test(paneHandleSrc),
      ],
      [true, true, true],
    );
    const taskCss = taskCssEarly;
    check("neither declared width is in a unit that depends on the reader's font size", /--task-w:\s*[\d.]+r?em/.test(taskCss), false);

    check(
      "the separator holds the DOM's answer rather than resolving it once per streamed token",
      [(paneHandleSrc.match(/getComputedStyle\(/g) ?? []).length, /cached\.current \?\?= resolve\(\)/.test(paneHandleSrc)],
      [1, true],
    );
    check(
      "and each of the three things that can change that answer drops it",
      [
        (paneHandleSrc.match(/cached\.current = null/g) ?? []).length,
        /\}, \[announced\]\);/.test(paneHandleSrc),
        /window\.addEventListener\("resize", forget\)/.test(paneHandleSrc),
        /setPointerCapture\(event\.pointerId\);\s*cached\.current = null;/.test(paneHandleSrc),
      ],
      [3, true, true, true],
    );
    const pointerAttrs = [...paneHandleSrc.matchAll(/\bon(?:Pointer\w+|LostPointerCapture)=/g)].map((m) => m[0].slice(0, -1)).sort();
    check(
      "the separator answers exactly these five pointer events",
      pointerAttrs,
      ["onLostPointerCapture", "onPointerCancel", "onPointerDown", "onPointerMove", "onPointerUp"],
    );
    const terminal = pointerAttrs.filter((name) => name !== "onPointerDown" && name !== "onPointerMove");
    check(
      "and every one of them that ends a drag asks first whether the pointer is the one that started it",
      [
        terminal.length,
        (paneHandleSrc.match(/if \(owns\(event\)\)/g) ?? []).length,
        /const owns = \(event: React\.PointerEvent<HTMLDivElement>\): boolean => from\.current\?\.id === event\.pointerId/.test(paneHandleSrc),
        /from\.current = \{ id: event\.pointerId,/.test(paneHandleSrc),
        /origin === null \|\| origin\.id !== event\.pointerId/.test(paneHandleSrc),
      ],
      [3, 3, true, true, true],
    );
    check(
      "and a lost capture ends the gesture without committing it",
      /const onLostPointerCapture = \(event: React\.PointerEvent<HTMLDivElement>\): void => \{\s*if \(owns\(event\)\) finish\(false\);/.test(paneHandleSrc),
      true,
    );
    const handleRaw = readFileSync(new URL("../src/ui/PaneHandle.tsx", import.meta.url), "utf8");
    const GESTURE_WORDS = ["setPointerCapture", "releasePointerCapture", "pointerdown", "pointerup", "pointercancel", "aria-valuenow"];
    check(
      "the sweep's own predicate finds every one of these words in the file that does implement the gesture",
      GESTURE_WORDS.filter((word) => handleRaw.includes(word)),
      ["setPointerCapture", "releasePointerCapture", "pointerdown", "pointerup", "pointercancel", "aria-valuenow"],
    );
    // PaneHandle.tsx's own comments are asserted raw: the uncorrected clause must point forward to its correction.
    const leakAt = handleRaw.indexOf("nothing to leak when this unmounts");
    const fixAt = handleRaw.indexOf("Unmounting mid-drag is not a `pointercancel`");
    check(
      "the uncorrected clause carries a mark forward to the correction it is wrong about",
      [
        leakAt >= 0,
        fixAt > leakAt,
        /read the unmount effect below/.test(handleRaw.slice(leakAt, fixAt)),
        paneHandleSrc.includes("nothing to leak when this unmounts"),
        paneHandleSrc.includes("Unmounting mid-drag is not a `pointercancel`"),
        paneHandleSrc.includes("read the unmount effect below"),
      ],
      [true, true, true, false, false, false],
    );

  }

  {
    seq = 0;
    const events = [toolCall("task", "Explore"), toolCall("c1", "grep", "task"), toolCall("c2", "read", "task")];
    const tail = buildTail(events, [], 2);
    check("a parent below the cut leaves its children where they were", drawn(tail.rows), ["e2", "e3"]);
    check("and says how many events are below it", tail.hidden, 1);
  }

  {
    seq = 0;
    const tail = buildTail(
      [toolCall("a", "outer"), toolCall("b", "inner", "a"), toolCall("c", "deepest", "b")],
      [],
    );
    const outer = tail.rows[0] as { children: { key: string; children: { key: string }[] }[] };
    check("a grandchild is flattened into its grandparent, never a third indent", outer.children.map((c) => c.key), ["e2", "e3"]);
    check("and the middle child keeps none of its own", outer.children[0]?.children.length, 0);
  }

  {
    seq = 0;
    const events = [toolCall("task", "Explore")];
    for (let i = 0; i < MAX_CHILDREN + 12; i += 1) events.push(toolCall(`c${i}`, `step ${i}`, "task"));
    const tail = buildTail(events, []);
    const task = tail.rows[0] as {
      children: { title: string }[];
      steps: number;
      omitted: number;
      latest: string | null;
    };
    check(
      "only the newest forty steps are kept",
      [task.children[0]?.title, task.children.at(-1)?.title],
      ["step 12", "step 51"],
    );
    check("the count still says how many there were", task.steps, MAX_CHILDREN + 12);
    check("and how many are not shown", task.omitted, 12);
    check("the header still names the step it is on", task.latest, "step 51");
  }

  {
    seq = 0;
    const tail = buildTail([toolCall("task", "Explore"), toolCall("c1", "grep", "task"), done("c1", "task")], []);
    const task = tail.rows[0] as { children: { key: string }[]; steps: number };
    check("a completed step folds into its own card, not a second row", task.children.map((c) => c.key), ["e2"]);
    check("and an update is not counted as another step", task.steps, 1);
  }

  {
    seq = 0;
    const spawn = (id: string, title: string): never =>
      ev({ type: "tool_call", toolCallId: id, title, kind: "think", status: "pending", locations: [], rawInput: null, parentToolCallId: null, subagent: true });
    const tail = buildTail([spawn("task", "Play rock paper scissors"), done("task")], []);
    const task = tail.rows[0] as { subagent: boolean; steps: number };
    check("a declared spawn is one even with no step to show for it", task.subagent, true);
    check("and it still counts no steps it did not have", task.steps, 0);
    check(
      "a call nobody declared is not one",
      (buildTail([toolCall("a", "grep")], []).rows[0] as { subagent: boolean }).subagent,
      false,
    );
  }

  {
    seq = 0;
    const flat = buildTail([toolCall("a", "grep"), toolCall("b", "read"), toolCall("c", "bash")], []);
    check("with no parent link anywhere, the tail is exactly what it was", drawn(flat.rows), ["e1", "e2", "e3"]);
    check(
      "and nothing claims a child",
      flat.rows.flatMap((r) => (r.kind === "group" ? r.children : [r])).every((r) => (r as { children?: unknown[] }).children?.length === 0),
      true,
    );
  }

  {
    const bare = (id: string, parent: string | null, at: number): never =>
      ({
        kind: "tool", key: `e${at}`, seq: at, toolCallId: id, parentId: parent,
        title: id, toolKind: "other", status: "pending", rawInput: null, locations: [],
        output: null, images: [], changes: [], children: [], steps: 0, omitted: 0, latest: null, elapsedMs: null,
      }) as never;

    check(
      "in document order a child nests",
      placeNodes([bare("p", null, 1), bare("k", "p", 2)]).map((n) => n.key),
      ["e1"],
    );
    check(
      "and out of it the child stays where it is, rather than being sorted into place",
      placeNodes([bare("k", "p", 2), bare("p", null, 1)]).map((n) => n.key),
      ["e2", "e1"],
    );
  }

  // These can only fail by hanging: a cycle regression stops `pnpm webcheck` rather than printing FAIL.
  {
    seq = 0;
    const cycle = buildTail([toolCall("a", "alpha", "b"), toolCall("b", "beta", "a")], []);
    check("two calls that parent each other still terminate", cycle.rows.length, 1);

    seq = 0;
    const reused = buildTail(
      [
        toolCall("r", "root"),
        toolCall("a", "a", "r"),
        toolCall("b", "b", "a"),
        toolCall("a", "a again", "b"),
        toolCall("c", "c", "a"),
      ],
      [],
    );
    check("and so does a repeated toolCallId", reused.rows.length > 0, true);

    seq = 0;
    check(
      "a call naming itself as its parent is top level, not a child of itself",
      buildTail([toolCall("solo", "solo", "solo")], []).rows.map((r) => r.key),
      ["e1"],
    );
  }

  {
    seq = 0;
    const folded = buildTail(
      [toolCall("task", "Explore"), toolCall("c1", "grep", "task"), failed("c1", "task")],
      [],
    );
    const parent = folded.rows[0] as { children: { key: string }[] };
    check(
      "a failed step draws inside its own card, never as a second row",
      [folded.rows.map((r) => r.key), parent.children.map((c) => c.key)],
      [["e1"], ["e2"]],
    );

    seq = 0;
    const orphan = buildTail(
      [toolCall("task", "Explore"), toolCall("c1", "grep", "task"), failed("c1", "task")],
      [],
      3,
    );
    check(
      "a failure whose own call fell below the cut survives on its own",
      orphan.rows.map((r) => [r.key, (r as { title?: string | null }).title]),
      [["uc1:3", "boom"]],
    );
  }

  {
    seq = 0;
    const finished = buildTail(
      [toolCall("t", "grep"), done("t"), ev({ type: "text", role: "agent", thought: false, text: "x" })],
      [],
    );
    check(
      "a finished call reports call-to-completion",
      (finished.rows[0] as { elapsedMs: number | null }).elapsedMs,
      1000,
    );

    seq = 0;
    const trailing = buildTail(
      [
        toolCall("t", "grep"),
        done("t"),
        ev({ type: "tool_call_update", toolCallId: "t", title: null, status: null, locations: [], rawInput: null, content: null, parentToolCallId: null }),
      ],
      [],
    );
    check(
      "and a later update that says nothing does not inflate it",
      (trailing.rows[0] as { elapsedMs: number | null }).elapsedMs,
      1000,
    );

    seq = 0;
    check(
      "a call still running reports nothing rather than a ticking number",
      (buildTail([toolCall("t", "grep")], []).rows[0] as { elapsedMs: number | null }).elapsedMs,
      null,
    );
  }

  {
    seq = 0;
    const reused = buildTail(
      [
        toolCall("dup", "first"),
        toolCall("dup", "second"),
        ev({ type: "tool_call_update", toolCallId: "dup", title: "what the update said", status: "completed", locations: [], rawInput: null, content: ["one"], parentToolCallId: null }),
      ],
      [],
    );
    check(
      "an update is claimed once, by the call it followed",
      reused.rows
        .flatMap((r) => (r.kind === "group" ? r.children : [r]))
        .map((r) => (r as { title?: string }).title),
      ["first", "what the update said"],
    );
  }

  {
    const txt = (text: string): never =>
      ev({ type: "text", role: "agent", thought: false, text });

    // Tool call first, so the appended chunk does not renumber it; the other order asserts nothing about the comparator.
    seq = 0;
    const before = buildTail([toolCall("t", "grep"), txt("hel")], []);
    seq = 0;
    const same = buildTail([toolCall("t", "grep"), txt("hel")], []);
    check(
      "two builds over the same events compare equal, node for node",
      before.rows.every((node, i) => sameNode(node, same.rows[i]!)),
      true,
    );
    check("even though none of them is the same object", before.rows[0] === same.rows[0], false);

    seq = 0;
    const grown = buildTail([toolCall("t", "grep"), txt("hel"), txt("lo")], []);
    check("a run that gained a chunk is not equal", sameNode(before.rows[1]!, grown.rows[1]!), false);
    check("while the untouched row beside it is", sameNode(before.rows[0]!, grown.rows[0]!), true);

    seq = 0;
    const completed = buildTail(
      [
        toolCall("t", "grep"),
        txt("hel"),
        ev({ type: "tool_call_update", toolCallId: "t", title: null, status: "completed", locations: [], rawInput: null, content: ["out"], parentToolCallId: null }),
      ],
      [],
    );
    check("a card whose status or output moved is not equal", sameNode(before.rows[0]!, completed.rows[0]!), false);

    seq = 0;
    const oneStep = buildTail([toolCall("task", "Explore"), toolCall("c1", "grep", "task")], []);
    seq = 0;
    const twoSteps = buildTail(
      [toolCall("task", "Explore"), toolCall("c1", "grep", "task"), toolCall("c2", "read", "task")],
      [],
    );
    check("a subagent that gained a step is not equal", sameNode(oneStep.rows[0]!, twoSteps.rows[0]!), false);

    seq = 0;
    const askEvents = () => [
      toolCall("tq", "Asking for your input"),
      { seq: (seq += 1), ts: seq, event: { type: "tool_call_update", toolCallId: "tq", title: null, status: null, locations: [], rawInput: { questions: [{ question: "Which one?", options: [{ label: "This one" }, { label: "The other" }] }] }, content: null, images: null, parentToolCallId: null } },
      { seq: (seq += 1), ts: seq, event: { type: "elicitation_request", elicitationId: "eq", toolCallId: "tq", message: "Please answer the following questions." } },
      { seq: (seq += 1), ts: seq, event: { type: "elicitation_resolved", elicitationId: "eq", toolCallId: "tq", message: "Please answer the following questions.", action: "accept", by: "client", answers: [{ key: "question_0", label: "Pick", value: "This one" }] } },
    ];
    // The same array twice: `sameNode` compares `stored` by identity, so fresh fixtures would differ for that reason alone.
    seq = 0;
    const askFixture = askEvents();
    const askedOnce = buildTail(askFixture as never, []);
    const askedTwice = buildTail(askFixture as never, []);
    const askedRow = (t: { rows: unknown[] }): never =>
      t.rows.find((r) => (r as { kind: string; stored?: { event: { type: string } } }).kind === "event" && (r as { stored: { event: { type: string } } }).stored.event.type === "elicitation_resolved") as never;
    check(
      "the question behind a settled answer is recovered at all",
      (askedRow(askedOnce) as unknown as { asked: { question: string }[] | null }).asked?.map((a) => a.question),
      ["Which one?"],
    );
    check("and two builds of it compare equal", sameNode(askedRow(askedOnce), askedRow(askedTwice)), true);
    check("though the arrays are not the same object", (askedRow(askedOnce) as unknown as { asked: unknown }).asked === (askedRow(askedTwice) as unknown as { asked: unknown }).asked, false);
  }
}

process.stdout.write("\na run of tool calls, folded into one row\n");
{
  let seq = 0;
  const ev = (event: Record<string, unknown>): never =>
    ({ seq: (seq += 1), ts: seq * 1000, event }) as never;
  const toolCall = (
    id: string,
    title: string,
    kind = "other",
    status = "completed",
    rawInput: unknown = null,
  ): never =>
    ev({ type: "tool_call", toolCallId: id, title, kind, status, locations: [], rawInput, parentToolCallId: null });
  const say = (text: string): never => ev({ type: "text", role: "agent", thought: false, text });
  const changed = (
    path: string,
    oldText: string | null,
    newText: string,
    toolCallId: string | null = null,
    source = "diff",
  ): never => ev({ type: "file_change", path, oldText, newText, source, toolCallId });
  const keys = (rows: BuiltRows): string[] => rows.map((r) => r.key);
  type Group = Extract<BuiltRows[number], { kind: "group" }>;
  const group = (rows: BuiltRows, at = 0): Group => rows[at] as Group;

  {
    seq = 0;
    const tail = buildTail([say("before"), toolCall("a", "grep"), toolCall("b", "ls"), say("after")], []);
    check("a run of two is one row between the two messages", keys(tail.rows), ["t1", "r2", "t4"]);
    check("holding both calls, with their own keys", drawn(tail.rows), ["t1", "e2", "e3", "t4"]);
  }

  {
    seq = 0;
    const tail = buildTail([say("before "), toolCall("a", "grep"), say("after")], []);
    check("a single call is left as it was", keys(tail.rows), ["t1", "e2", "t3"]);
  }

  {
    // Approvals fold in and refusals never do; the verdict comes from permissionDecisions, since every reject_* option also yields outcome "selected".
    const request = (id: string, call: string, kinds: Record<string, string>): never =>
      ev({
        type: "permission_request",
        permissionId: id,
        toolCallId: call,
        title: "Bash",
        options: Object.entries(kinds).map(([optionId, kind]) => ({ optionId, name: optionId, kind })),
        decision: null,
      });
    const answer = (id: string, call: string, optionId: string): never =>
      ev({ type: "permission_resolved", permissionId: id, toolCallId: call, title: "Bash", outcome: "selected", optionId, by: "client" });

    seq = 0;
    const allowed = buildTail(
      [
        toolCall("a", "grep"),
        request("p1", "b", { allow_once: "allow_once", reject_once: "reject_once" }),
        answer("p1", "b", "allow_once"),
        toolCall("b", "bash"),
      ],
      [],
      0,
      permissionDecisions([
        request("p1", "b", { allow_once: "allow_once", reject_once: "reject_once" }),
        answer("p1", "b", "allow_once"),
      ] as never),
    );
    check("an approval folds into the run it authorised", keys(allowed.rows), ["r1"]);
    check("counted on the collapsed row rather than hidden", group(allowed.rows).approved, 1);
    check("and its children keep their order", drawn(allowed.rows), ["e1", "e3", "e4"]);

    seq = 0;
    const denied = buildTail(
      [
        toolCall("a", "grep"),
        request("p1", "b", { allow_once: "allow_once", reject_once: "reject_once" }),
        answer("p1", "b", "reject_once"),
        toolCall("b", "bash"),
        toolCall("c", "bash"),
      ],
      [],
      0,
      permissionDecisions([
        request("p1", "b", { allow_once: "allow_once", reject_once: "reject_once" }),
        answer("p1", "b", "reject_once"),
      ] as never),
    );
    check("a refusal is never folded away", keys(denied.rows), ["e1", "e3", "r4"]);

    seq = 0;
    const unmatched = buildTail(
      [toolCall("a", "grep"), answer("p1", "b", "some_option_the_request_never_offered"), toolCall("b", "bash")],
      [],
      0,
      new Map(),
    );
    check("an answer nothing can classify keeps its row", keys(unmatched.rows), ["e1", "e2", "e3"]);
    seq = 0;
    const noMap = buildTail(
      [
        toolCall("a", "grep"),
        request("p1", "b", { allow_once: "allow_once" }),
        answer("p1", "b", "allow_once"),
        toolCall("b", "bash"),
      ],
      [],
    );
    check("and with no verdicts passed at all, nothing folds", keys(noMap.rows), ["e1", "e3", "e4"]);

    seq = 0;
    const onlyAnswers = buildTail(
      [
        request("p1", "x", { allow_once: "allow_once" }),
        answer("p1", "x", "allow_once"),
        request("p2", "y", { allow_once: "allow_once" }),
        answer("p2", "y", "allow_once"),
      ],
      [],
      0,
      permissionDecisions([
        request("p1", "x", { allow_once: "allow_once" }),
        answer("p1", "x", "allow_once"),
        request("p2", "y", { allow_once: "allow_once" }),
        answer("p2", "y", "allow_once"),
      ] as never),
    );
    check("approvals with no work to fold into stay rows", keys(onlyAnswers.rows), ["e2", "e4"]);
  }

  {
    seq = 0;
    const plan = buildTail([toolCall("a", "grep"), ev({ type: "plan", entries: [] }), toolCall("b", "ls")], []);
    check("a plan breaks a run", keys(plan.rows), ["e1", "e2", "e3"]);

    seq = 0;
    const foldedPlans = buildTail(
      [toolCall("a", "grep"), ev({ type: "plan", entries: [] }), ev({ type: "plan", entries: [] }), toolCall("b", "ls")],
      [],
    );
    check("and the survivor of a collapsed pair still breaks it", keys(foldedPlans.rows), ["e1", "e3", "e4"]);
  }

  {
    const entries = (n: number) => [{ content: `step ${n}`, priority: "medium", status: "pending" }];
    const plan = (n: number): never => ev({ type: "plan", entries: entries(n) });
    const thought = (text: string): never => ev({ type: "text", role: "agent", thought: true, text });
    const silent = (): never => ev({ type: "other", sessionUpdate: "session_info_update", raw: null });
    const entriesOf = (rows: BuiltRows, at = 0): unknown =>
      (rows[at] as { stored?: { event?: { entries?: unknown } } }).stored?.event?.entries;

    seq = 0;
    const pair = buildTail([plan(1), plan(2)], []);
    check("two plan updates in a row are one card", keys(pair.rows), ["e2"]);
    check("and it is the newest one", entriesOf(pair.rows), entries(2));

    seq = 0;
    const nine = buildTail([plan(1), plan(2), plan(3), plan(4), plan(5), plan(6), plan(7), plan(8), plan(9)], []);
    check("the measured nine-for-three shape is one card", keys(nine.rows), ["e9"]);

    seq = 0;
    check("a transcript that opens with a plan still draws it", keys(buildTail([plan(1)], []).rows), ["e1"]);

    seq = 0;
    check(
      "work between two plans keeps both",
      keys(buildTail([plan(1), toolCall("a", "grep"), plan(2)], []).rows),
      ["e1", "e2", "e3"],
    );
    seq = 0;
    check("and so does a message", keys(buildTail([plan(1), say("done"), plan(2)], []).rows), ["e1", "t2", "e3"]);

    seq = 0;
    check("a thought does not save a stale checklist", keys(buildTail([plan(1), thought("hm"), plan(2)], []).rows), ["e3"]);
    seq = 0;
    check("nor does an event nobody draws", keys(buildTail([plan(1), silent(), silent(), plan(2)], []).rows), ["e4"]);

    seq = 0;
    const across = [plan(1), ev({ type: "context_cleared", reason: "clear" }), plan(2)] as never[];
    check("a plan below the cut is not drawn at all", keys(buildTail(across, [], 3).rows), ["e3"]);
    seq = 0;
    const gap = buildTail([toolCall("a", "grep"), toolCall("b", "ls"), toolCall("c", "bash")], [
      { from: 3, to: 4, reason: "evicted" } as never,
    ]);
    check("and so does a hole in the conversation", keys(gap.rows), ["r1", "g3", "e3"]);
  }

  {
    seq = 0;
    const tail = buildTail(
      [
        toolCall("task", "Explore"),
        ev({ type: "tool_call", toolCallId: "c1", title: "grep", kind: "other", status: "completed", locations: [], rawInput: null, parentToolCallId: "task" }),
        toolCall("b", "ls"),
      ],
      [],
    );
    check("a subagent stands on its own", keys(tail.rows), ["e1", "e3"]);
  }

  {
    seq = 0;
    const live = buildTail([toolCall("a", "grep", "other", "completed"), toolCall("b", "ls", "other", "in_progress")], []);
    check("a run with something still running is live", [group(live.rows).live, group(live.rows).failed], [true, 0]);
    seq = 0;
    const broke = buildTail([toolCall("a", "grep"), toolCall("b", "ls", "other", "failed")], []);
    check("and one that failed says how many", [group(broke.rows).live, group(broke.rows).failed], [false, 1]);
    seq = 0;
    const settled = buildTail([toolCall("a", "grep"), toolCall("b", "ls")], []);
    check("a finished run is neither", [group(settled.rows).live, group(settled.rows).failed], [false, 0]);

    // Q3.702: the call a wedged turn left pending stopped with it; a call after the end is still news.
    const ended = (reason: string, after: unknown[] = []) => {
      seq = 0;
      return buildTail(
        [
          toolCall("a", "grep", "other", "failed"),
          toolCall("b", "ls", "other", "pending"),
          toolCall("c", "bash", "other", "in_progress"),
          ev({ type: "turn_end", stopReason: reason, usage: null }),
          ...after,
        ] as never[],
        [],
      );
    };
    const cancelled = ended("cancelled");
    check("a run its turn outlived is not live", [group(cancelled.rows).live, group(cancelled.rows).failed], [false, 1]);
    check(
      "and each call it left unfinished says its turn ended, the failed one keeping its own word",
      group(cancelled.rows).children.map((node) => (node.kind === "tool" ? [node.status, node.turnEnded] : null)),
      [["failed", false], ["pending", true], ["in_progress", true]],
    );
    check("an ordinary end, silent in the transcript, ends it the same way", group(ended("end_turn").rows).live, false);
    const later = ended("cancelled", [toolCall("d", "cat", "other", "in_progress")]);
    check(
      "a call after the end is the only one still running",
      later.rows.flatMap((row) => (row.kind === "tool" ? [row.turnEnded] : row.kind === "group" ? row.children.map((c) => c.kind === "tool" && c.turnEnded) : [])),
      [false, true, true, false],
    );
  }

  {
    seq = 0;
    const two = buildTail([toolCall("a", "Bash", "execute"), toolCall("b", "Bash", "execute")], []);
    check("two commands", runSummary(group(two.rows).tally), "Ran 2 commands");

    seq = 0;
    const mixed = buildTail(
      [
        toolCall("a", "Bash", "execute"),
        toolCall("b", "Bash", "execute"),
        toolCall("w", "Write", "edit"),
        changed("/w/README.md", "old\nlines\nhere", "new\nlines\nhere\nand\nmore", "w"),
      ],
      [],
    );
    check(
      "a mixed run names the file and counts the commands",
      runSummary(group(mixed.rows).tally),
      "Ran 2 commands, edited README.md",
    );
    check("with the run's own changes on the tally", group(mixed.rows).tally.changes.length, 1);

    seq = 0;
    const created = buildTail(
      [toolCall("w", "Write", "edit"), changed("/w/bot.py", null, "a\nb\nc", "w"), toolCall("r", "Bash", "execute")],
      [],
    );
    check(
      "a file with no old side was created, not edited",
      runSummary(group(created.rows).tally),
      "Created bot.py, ran a command",
    );

    seq = 0;
    const many = buildTail(
      [
        toolCall("w", "Write", "edit"),
        changed("/w/a.ts", null, "a", "w"),
        changed("/w/b.ts", null, "b", "w"),
        toolCall("v", "Write", "edit"),
        changed("/w/c.ts", null, "c", "v"),
      ],
      [],
    );
    // Counted per file, not per call, or a `MultiEdit` reads as one change.
    check("three files created by two calls is three", runSummary(group(many.rows).tally), "Created 3 files");

    seq = 0;
    const reads = buildTail(
      [
        toolCall("a", "Read", "read", "completed", { file_path: "/w/one.ts" }),
        toolCall("b", "Read", "read", "completed", { file_path: "/w/two.ts" }),
        toolCall("c", "Read", "read", "completed", { file_path: "/w/three.ts" }),
      ],
      [],
    );
    check("three files read", runSummary(group(reads.rows).tally), "Read 3 files");
    seq = 0;
    const oneRead = buildTail(
      [
        toolCall("a", "Read", "read", "completed", { file_path: "/w/one.ts" }),
        toolCall("b", "Bash", "execute"),
      ],
      [],
    );
    check("but one file gets named", runSummary(group(oneRead.rows).tally), "Read one.ts, ran a command");

    seq = 0;
    const unknown = buildTail(
      [
        toolCall("a", "Bash", "execute"),
        toolCall("b", "Bash", "execute"),
        toolCall("t", "ToolSearch", "other", "completed", { query: "select:AskUserQuestion" }),
      ],
      [],
    );
    check("an unknown kind is named by its tool, never by its arguments", runSummary(group(unknown.rows).tally), "Ran 2 commands, used ToolSearch");
    seq = 0;
    const nameless = buildTail(
      [toolCall("a", "Bash", "execute"), toolCall("b", "x".repeat(60), "other")],
      [],
    );
    check("and one it cannot name can still count to one", runSummary(group(nameless.rows).tally), "Ran a command, used a tool");

    const long = "x".repeat(60);
    seq = 0;
    const oneLongSearch = buildTail(
      [toolCall("s", "Search", "search", "completed", { query: long }), toolCall("b", "Bash", "execute")],
      [],
    );
    check("one search it cannot name", runSummary(group(oneLongSearch.rows).tally), "Searched, ran a command");
    seq = 0;
    const oneLongFile = buildTail(
      [
        toolCall("w", "Write", "edit"),
        changed(`/w/${long}.ts`, null, "a", "w"),
        toolCall("b", "Bash", "execute"),
      ],
      [],
    );
    check("one created file it cannot name", runSummary(group(oneLongFile.rows).tally), "Created a file, ran a command");
    seq = 0;
    const oneLongRead = buildTail(
      [
        toolCall("r", "Read", "read", "completed", { file_path: `/w/${long}.ts` }),
        toolCall("b", "Bash", "execute"),
      ],
      [],
    );
    check("one read file it cannot name", runSummary(group(oneLongRead.rows).tally), "Read a file, ran a command");
  }

  {
    // kimi sends each edit twice (the diff, then fs_write with the whole file), so the match is on the path, never the content (Q6.12).
    seq = 0;
    const pair = buildTail(
      [
        toolCall("w", "Edit", "edit"),
        changed("/w/notes.txt", "two", "TWO CHANGED", "w", "diff"),
        changed("/w/notes.txt", "one\ntwo\nthree", "one\nTWO CHANGED\nthree", null, "fs_write"),
      ],
      [],
    );
    check("one edit reported twice is one row", keys(pair.rows), ["e1"]);
    check(
      "and the card is the one that holds it",
      (pair.rows[0] as Extract<BuiltRows[number], { kind: "tool" }>).changes.length,
      1,
    );

    seq = 0;
    const later = buildTail(
      [
        toolCall("w", "Edit", "edit"),
        changed("/w/notes.txt", "two", "TWO CHANGED", "w", "diff"),
        changed("/w/notes.txt", "a", "b", null, "fs_write"),
        changed("/w/notes.txt", "b", "c", null, "fs_write"),
      ],
      [],
    );
    check("a second write to the same file keeps its row", drawn(later.rows), ["e1", "c4"]);

    seq = 0;
    const twice = buildTail(
      [
        changed("/w/a.txt", "x", "y", null, "fs_write"),
        changed("/w/a.txt", "x", "y", null, "fs_write"),
      ],
      [],
    );
    check("and with no diff half at all, nothing is suppressed", drawn(twice.rows), ["c1", "c2"]);

    seq = 0;
    const orphan = buildTail([changed("/w/a.txt", null, "hello", "gone")], []);
    check("a change with no call on screen stands alone", keys(orphan.rows), ["c1"]);
  }

  {
    seq = 0;
    const first = buildTail([toolCall("a", "grep"), toolCall("b", "ls")], []);
    seq = 0;
    const again = buildTail([toolCall("a", "grep"), toolCall("b", "ls")], []);
    check("two builds of one run compare equal", sameNode(first.rows[0]!, again.rows[0]!), true);
    seq = 0;
    const grew = buildTail([toolCall("a", "grep"), toolCall("b", "ls"), toolCall("c", "bash")], []);
    check("a run that gained a call does not", sameNode(first.rows[0]!, grew.rows[0]!), false);
    seq = 0;
    const finished = buildTail([toolCall("a", "grep"), toolCall("b", "ls", "other", "in_progress")], []);
    check("nor does one whose last call is still running", sameNode(first.rows[0]!, finished.rows[0]!), false);

    seq = 0;
    const log = [changed("/w/a.txt", null, "hello", "gone")];
    check("two builds of one change compare equal", sameNode(buildTail(log, []).rows[0]!, buildTail(log, []).rows[0]!), true);
    seq = 0;
    const other = buildTail([changed("/w/a.txt", null, "goodbye", "gone")], []);
    check("and a different one does not", sameNode(buildTail(log, []).rows[0]!, other.rows[0]!), false);
  }

  {
    seq = 0;
    const unnamed = buildTail(
      [
        toolCall("exec-5538", "node fetch-codex-manual.mjs", "execute", "completed"),
        ev({ type: "permission_resolved", permissionId: "perm-1", toolCallId: "exec-5538", title: "exec-5538", outcome: "selected", optionId: "allow_once", by: "client" }),
      ],
      [],
    );
    check(
      "a permission titled with its own call id takes the call's name",
      (unnamed.rows.at(-1) as Extract<BuiltRows[number], { kind: "event" }>).heading,
      "node fetch-codex-manual.mjs",
    );

    seq = 0;
    const named = buildTail(
      [
        toolCall("t1", "Bash", "execute", "completed"),
        ev({ type: "permission_resolved", permissionId: "perm-2", toolCallId: "t1", title: "Bash", outcome: "selected", optionId: "allow_once", by: "client" }),
      ],
      [],
    );
    check(
      "and one the daemon named is left alone",
      (named.rows.at(-1) as Extract<BuiltRows[number], { kind: "event" }>).heading,
      null,
    );

    seq = 0;
    const bothUnnamed = buildTail(
      [
        toolCall("exec-9", "exec-9", "execute", "completed"),
        ev({ type: "permission_resolved", permissionId: "perm-3", toolCallId: "exec-9", title: "exec-9", outcome: "selected", optionId: "allow_once", by: "client" }),
      ],
      [],
    );
    check(
      "a call with no name of its own lends nothing",
      (bothUnnamed.rows.at(-1) as Extract<BuiltRows[number], { kind: "event" }>).heading,
      null,
    );
  }

  {
    check("nothing folds to nothing", foldRuns([]), []);
    check(
      "and a row that is not machinery is passed straight through",
      keys(foldRuns([{ kind: "gap", key: "g1", seq: 1, parentId: null, gap: { from: 1, to: 2, reason: "evicted" } } as never])),
      ["g1"],
    );
  }
}
