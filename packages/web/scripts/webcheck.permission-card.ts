import { check } from "./webcheck.env.js";
import { optionLabel, permissionButtons, permissionContext, permissionHeadline, truncationNotice } from "./webcheck.modules.js";

process.stdout.write("\nthe permission card's context\n");
{
  const base = { permissionId: "p1", toolCallId: null, title: "Running", options: [], raisedAt: 0 };

  const fromText = permissionContext(
    { ...base, rawInput: null, content: [{ type: "content", content: { type: "text", text: "echo hello" } }] } as never,
    [],
  );
  check("a command in a text block is found", fromText.text, ["echo hello"]);
  check("and the card is not reported empty", fromText.unavailable, false);

  const truncatedInput = permissionContext(
    { ...base, rawInput: { truncated: true, bytes: 9000 }, content: null } as never,
    [],
  );
  check("a truncated rawInput is reported as truncated", truncatedInput.truncated, true);

  const truncatedContent = permissionContext(
    { ...base, rawInput: null, content: { truncated: true, bytes: 9000 } } as never,
    [],
  );
  check("a truncated content is too", truncatedContent.truncated, true);
  check("and does not claim the tool call is missing", truncatedContent.unavailable, false);

  const both = permissionContext(
    {
      ...base,
      rawInput: { truncated: true, bytes: 9000 },
      content: [{ type: "content", content: { type: "text", text: "rm -rf /tmp/x" } }],
    } as never,
    [],
  );
  check("a truncated rawInput still surfaces the command text", both.text, ["rm -rf /tmp/x"]);

  const nothing = permissionContext({ ...base, rawInput: null, content: null } as never, []);
  check("genuinely nothing is reported as unavailable", nothing.unavailable, true);

  const writeEvents = [
    { seq: 1, at: 0, event: { type: "tool_call", toolCallId: "tc_w", title: "Write", kind: "edit", status: "pending", rawInput: null, locations: [] } },
    {
      seq: 2,
      at: 0,
      event: {
        type: "tool_call_update",
        toolCallId: "tc_w",
        title: null,
        status: "in_progress",
        rawInput: null,
        locations: [],
        content: [JSON.stringify({ path: "tictactoe.py", content: "line1\nline2\nline3" })],
      },
    },
  ];
  const write = permissionContext(
    {
      ...base,
      toolCallId: "tc_w",
      title: "Write",
      rawInput: null,
      content: [{ type: "content", content: { type: "text", text: "Requesting approval to Writing tictactoe.py" } }],
    } as never,
    writeEvents as never,
  );
  check("the file being written is recovered from the call's update", write.body, "line1\nline2\nline3");
  check("and so is the path it is going to", write.target, "tictactoe.py");
  check("the sentence repeating the target is dropped", write.text, []);
  check("and the target itself is still there to be drawn", write.target, "tictactoe.py");

  const kimiBash = permissionContext(
    {
      ...base,
      title: "Bash",
      rawInput: { command: "printf '1\\n5\\n' | python3 tictactoe.py" },
      content: [
        {
          type: "content",
          content: { type: "text", text: "Requesting approval to Running: printf '1\\n5\\n' | python3 tictactoe.py" },
        },
      ],
    } as never,
    [],
  );
  check("the command survives", kimiBash.command, "printf '1\\n5\\n' | python3 tictactoe.py");
  check("and the sentence repeating it does not", kimiBash.text, []);
  check(
    "a description that mentions neither is untouched",
    permissionContext(
      {
        ...base,
        rawInput: { command: "rm x" },
        content: [{ type: "content", content: { type: "text", text: "tidying up x" } }],
      } as never,
      [],
    ).text,
    ["tidying up x"],
  );
  check("and it is not mistaken for arguments", write.rawInput, null);

  check(
    "a write with a path reads as a request",
    permissionHeadline("kimi", "Write", write),
    "Allow Kimi to write tictactoe.py?",
  );
  check(
    "a long path is the file's name in the heading",
    permissionHeadline("claude", "Write", {
      ...write,
      kind: "edit",
      target: "/Users/dev/projects/some long folder name/permission-test.txt",
    }),
    "Allow Claude to write permission-test.txt?",
  );
  check(
    "a URL keeps its host, because the last segment is not the point there",
    permissionHeadline("claude", "Fetch", { ...write, kind: "fetch", target: "https://example.com/a/b" }),
    "Allow Claude to fetch https://example.com/a/b?",
  );

  const codexExec = permissionContext(
    {
      ...base,
      title: "exec-b34af4d4-869e-478f-9762-9255ac71f84b",
      rawInput: { command: `"curl -sS -o /dev/null -w '%{http_code}' https://example.com"`, cwd: "/w/s_x" },
      content: null,
    } as never,
    [],
  );
  check("codex puts the command on rawInput, where it is found", codexExec.command, `"curl -sS -o /dev/null -w '%{http_code}' https://example.com"`);
  check("and sends no kind with the request", codexExec.kind, null);
  check(
    "so the verb comes from there being a command at all",
    permissionHeadline("codex", "exec-b34af4d4-869e-478f-9762-9255ac71f84b", codexExec),
    "Allow Codex to run this command?",
  );
  check("and the tool call id never surfaces as a heading", permissionHeadline("codex", "exec-b34af4d4-869e-478f-9762-9255ac71f84b", codexExec).includes("exec-b34af4d4"), false);
  const codexOptions = [
    { optionId: "allow_once", name: "Allow Once", kind: "allow_once" },
    { optionId: "allow_always", name: "Allow for Session", kind: "allow_always" },
    { optionId: "accept_execpolicy_amendment", name: "Allow Commands Starting With `curl -sS`", kind: "allow_always" },
    { optionId: "reject_once", name: "Reject", kind: "reject_once" },
  ];
  const codexButtons = permissionButtons(codexOptions as never);
  check("and the narrowest grant is still the default", codexButtons.primaryId, "allow_once");
  check("with the refusal leading", codexButtons.order[0]?.optionId, "reject_once");
  check(
    "with two of a kind, no label is replaced by our word for it",
    codexButtons.order.map((o: { optionId: string }) => optionLabel(codexOptions as never, o as never)),
    ["Reject", "Allow for Session", "Allow Commands Starting With `curl -sS`", "Allow Once"],
  );
  const orderOf = (options: unknown): string[] =>
    permissionButtons(options as never).order.map((o: { optionId: string }) => o.optionId);

  check("every option codex offered is drawn", orderOf(codexOptions), ["reject_once", "allow_always", "accept_execpolicy_amendment", "allow_once"]);
  check("the refusal still leads", permissionButtons(codexOptions as never).leading, 1);
  check("and the reversible approval is still primary", permissionButtons(codexOptions as never).primaryId, "allow_once");
  const longAllowOnce = [
    { optionId: "r", name: "Deny", kind: "reject_once" },
    { optionId: "once", name: "Allow once for /Users/u/reemoat/src", kind: "allow_once" },
    { optionId: "always", name: "Approve", kind: "allow_always" },
  ];
  check("and the filled control is still the reversible approval", permissionButtons(longAllowOnce as never).primaryId, "once");
  const kimiAnswers = [
    { optionId: "a1", name: "Use SQLite", kind: "allow_once" },
    { optionId: "a2", name: "Use Postgres with a connection pool", kind: "allow_once" },
    { optionId: "a3", name: "Keep everything in memory for now", kind: "allow_once" },
    { optionId: "a4", name: "Let me describe something else", kind: "allow_once" },
    { optionId: "skip", name: "Skip", kind: "reject_once" },
  ];
  check(
    "a question that fell back from a question keeps every answer the model wrote",
    orderOf(kimiAnswers),
    ["skip", "a1", "a2", "a3", "a4"],
  );
  check(
    "and with no kind at all, a body is still enough to say what happens",
    permissionHeadline("kimi", "Write", { ...write, kind: null }),
    "Allow Kimi to write tictactoe.py?",
  );
  check(
    "a hunk is an edit, though — the same kind, the other act",
    permissionHeadline("kimi", "Edit", {
      ...write,
      body: null,
      diffs: [{ type: "file_change", path: "a.ts", oldText: "a", newText: "b", source: "diff", toolCallId: null }],
    } as never),
    "Allow Kimi to edit tictactoe.py?",
  );
  check(
    "and the tool's own description wins over the path",
    permissionHeadline("claude", "Bash", {
      ...write,
      kind: "execute",
      command: "./words.py birthday",
      summary: "Run analogy, odd-one-out and neighbours demos",
    }),
    "Allow Claude to run Run analogy, odd-one-out and neighbours demos?",
  );
  check(
    "a command with neither still says the whole truth",
    permissionHeadline("kimi", "Bash", { ...write, kind: "execute", target: null, body: null, command: "printf x" }),
    "Allow Kimi to run this command?",
  );
  check(
    "an unknown kind falls back to the tool and what it touches",
    permissionHeadline("kimi", "Read", { ...write, kind: null, body: null, target: "/tmp/x.png" }),
    "Read /tmp/x.png",
  );
  check(
    "and a title that already names the target does not say it twice",
    permissionHeadline("kimi", "Read /tmp/x.png", { ...write, kind: null, body: null, target: "/tmp/x.png" }),
    "Read /tmp/x.png",
  );

  const kimiOrder = [
    { optionId: "a", name: "Approve once", kind: "allow_once" },
    { optionId: "b", name: "Approve for this session", kind: "allow_always" },
    { optionId: "c", name: "Reject", kind: "reject_once" },
  ];
  const laid = permissionButtons(kimiOrder as never);
  check("a refusal goes first and the reversible approval last", laid.order.map((o) => o.optionId), ["c", "b", "a"]);
  check("with the refusal alone on the left of the gap", laid.leading, 1);
  check("and allow-once filled, because it is the one that can be taken back", laid.primaryId, "a");

  const planOrder = [
    { optionId: "p1", name: "Yes, and bypass permissions", kind: "allow_always" },
    { optionId: "p2", name: 'Yes, and use "auto" mode', kind: "allow_always" },
    { optionId: "p3", name: "Yes, and auto-accept edits", kind: "allow_always" },
    { optionId: "p4", name: "Yes, and manually approve edits", kind: "allow_once" },
    { optionId: "p5", name: "No, keep planning", kind: "reject_once" },
  ];
  check(
    "everything else keeps the place the agent gave it",
    permissionButtons(planOrder as never).order.map((o) => o.optionId),
    ["p5", "p1", "p2", "p3", "p4"],
  );

  check(
    "an unknown kind is an approval rather than a guess",
    permissionButtons([{ optionId: "x", name: "?", kind: "something_new" }] as never),
    { order: [{ optionId: "x", name: "?", kind: "something_new" }], leading: 0, primaryId: "x" },
  );
  check(
    "and a request with nothing to approve has no primary",
    permissionButtons([{ optionId: "n", name: "No", kind: "reject_once" }] as never).primaryId,
    null,
  );
  check("no options at all is not a crash", permissionButtons([]), { order: [], leading: 0, primaryId: null });

  check(
    "kimi's three become the words the kind already carries",
    kimiOrder.map((o) => optionLabel(kimiOrder as never, o as never)),
    ["Allow once", "Always allow", "Deny"],
  );

  check(
    "a repeated kind keeps every name in the request, not just its own",
    planOrder.map((o) => optionLabel(planOrder as never, o as never)),
    [
      "Yes, and bypass permissions",
      'Yes, and use "auto" mode',
      "Yes, and auto-accept edits",
      "Yes, and manually approve edits",
      "No, keep planning",
    ],
  );

  const scoped = [
    { optionId: "s1", name: "Always Allow Read(//tmp/svgout/**), Read(//private/tmp/svgout/**)", kind: "allow_always" },
    { optionId: "s2", name: "Allow", kind: "allow_once" },
    { optionId: "s3", name: "Reject", kind: "reject_once" },
  ];
  check(
    "a scoped grant keeps its scope",
    scoped.map((o) => optionLabel(scoped as never, o as never)),
    ["Always Allow Read(//tmp/svgout/**), Read(//private/tmp/svgout/**)", "Allow once", "Deny"],
  );

  const grokPlan = [
    { optionId: "approved", name: "Approve plan", kind: "allow_once" },
    { optionId: "abandoned", name: "Abandon plan", kind: "reject_once" },
  ];
  check(
    "a plan's options keep their own names, where the same kinds on a grant take our words",
    [
      grokPlan.map((o) => optionLabel(grokPlan as never, o as never, true)),
      grokPlan.map((o) => optionLabel(grokPlan as never, o as never)),
    ],
    [
      ["Approve plan", "Abandon plan"],
      ["Allow once", "Deny"],
    ],
  );

  check(
    "an unknown kind is left alone, because there is no better version of it",
    optionLabel(
      [{ optionId: "x", name: "Do the thing", kind: "something_new" }] as never,
      { optionId: "x", name: "Do the thing", kind: "something_new" } as never,
    ),
    "Do the thing",
  );
  check("and expanding is what reveals the file", write.body, "line1\nline2\nline3");

  const braceProse = permissionContext(
    { ...base, rawInput: null, content: [{ type: "content", content: { type: "text", text: "{this is not json" } }] } as never,
    [],
  );
  check("prose that starts with a brace is still prose", braceProse.text, ["{this is not json"]);
  const jsonProse = permissionContext(
    { ...base, rawInput: null, content: [{ type: "content", content: { type: "text", text: JSON.stringify({ command: "echo hi" }) } }] } as never,
    [],
  );
  check("a JSON text block is read as the tool's arguments", jsonProse.command, "echo hi");

  const plan = "# Plan\n\nDo the thing.";
  const planned = permissionContext(
    {
      ...base,
      title: "Ready to code?",
      rawInput: { plan, planFilePath: "/Users/x/.claude/plans/p.md" },
      content: [{ type: "content", content: { type: "text", text: plan } }],
    } as never,
    [],
  );
  check("the plan is read as a document", planned.plan, plan);
  check("and is not also drawn as a block of prose", planned.text, []);
  check("the escaped copy of it does not survive either", planned.rawInput?.includes("# Plan"), false);
  check("and the one field the prose never said survives", planned.rawInput, '{\n  "planFilePath": "/Users/x/.claude/plans/p.md"\n}');
  check(
    "a blob whose every field is echoed becomes nothing at all",
    permissionContext(
      { ...base, rawInput: { plan }, content: [{ type: "content", content: { type: "text", text: plan } }] } as never,
      [],
    ).rawInput,
    null,
  );
  check(
    "and a blob that echoes nothing is untouched",
    permissionContext({ ...base, rawInput: { abc: "x" }, content: null } as never, []).rawInput,
    '{\n  "abc": "x"\n}',
  );
  check("and is not also shown as prose", jsonProse.text, []);

  const planned2 = "# Plan\n\n1. Do the thing\n2. Then the other";
  const planCall = (kind: string, extra: Record<string, unknown> = {}): never =>
    ({
      seq: 1,
      ts: 1000,
      event: {
        type: "tool_call",
        toolCallId: "t1",
        title: "Ready to code?",
        kind,
        status: "pending",
        locations: [],
        rawInput: {},
        parentToolCallId: null,
        subagent: false,
        ...extra,
      },
    }) as never;
  const planUpdate = (rawInput: unknown): never =>
    ({
      seq: 2,
      ts: 2000,
      event: {
        type: "tool_call_update",
        toolCallId: "t1",
        title: "Ready to code?",
        status: null,
        locations: [],
        rawInput,
        content: null,
      },
    }) as never;
  const planPending = (over: Record<string, unknown> = {}): never =>
    ({
      ...base,
      toolCallId: "t1",
      title: "Ready to code?",
      rawInput: { plan: planned2, planFilePath: "/p.md" },
      content: [{ type: "content", content: { type: "text", text: planned2 } }],
      ...over,
    }) as never;

  {
    const withKind = permissionContext(planPending(), [planCall("switch_mode")]);
    check("a plan on a switch_mode call is a plan", withKind.plan, planned2);
    check("and the kind rides the tool call", withKind.kind, "switch_mode");

    check("a plan with no tool call loaded is still a plan", permissionContext(planPending(), []).plan, planned2);

    const coldOptions = [
      { optionId: "exit-plan-clear-auto", name: "Yes, clear context (10% used) and use auto mode", kind: "allow_always" },
      { optionId: "exit-plan-auto", name: "Yes, and use auto mode", kind: "allow_always" },
      { optionId: "exit-plan-default", name: "Yes, manually approve edits", kind: "allow_once" },
      { optionId: "reject", name: "No, keep planning", kind: "reject_once" },
    ];
    const cold = permissionContext(planPending({ options: coldOptions }), []);
    check("but the kind has not arrived with it", cold.kind, null);
    check("and the fallback draws every option, refusal included", permissionButtons(coldOptions as never).order.length, 4);

    check(
      "a plan field beside a command is not a plan",
      permissionContext(planPending({ rawInput: { plan: planned2, command: "rm -rf /tmp/x" }, content: null }), []).plan,
      null,
    );
    check(
      "nor beside a body about to be written",
      permissionContext(planPending({ rawInput: { plan: planned2, content: "hello" }, content: null }), []).plan,
      null,
    );
    check(
      "nor beside a diff",
      permissionContext(
        planPending({
          content: [{ type: "diff", path: "a.ts", oldText: "a", newText: "b" }],
        }),
        [],
      ).plan,
      null,
    );
    check(
      "nor beside a location the tool named",
      permissionContext(planPending(), [planCall("switch_mode", { locations: [{ path: "/a.ts", line: null }] })]).plan,
      null,
    );
    const bare = permissionContext(planPending({ rawInput: { plan: planned2 } }), [planCall("switch_mode")]);
    check("and its blob really is empty", bare.rawInput, null);

    const ends = "# Plan\n\n1. Do the thing\n";
    const withNewline = permissionContext(
      planPending({
        rawInput: { plan: ends, planFilePath: "/p.md" },
        content: [{ type: "content", content: { type: "text", text: ends } }],
      }),
      [planCall("switch_mode")],
    );
    check("a plan ending in a newline is read without it", withNewline.plan, ends.trim());
    check("and the block that echoed it is still recognised", withNewline.text, []);
    check("and the escaped copy does not come back in the arguments", withNewline.rawInput, '{\n  "planFilePath": "/p.md"\n}');
  }

  const PLAN_OPTIONS = [
    { optionId: "bypassPermissions", name: "Yes, and bypass permissions", kind: "allow_always" },
    { optionId: "auto", name: 'Yes, and use "auto" mode', kind: "allow_always" },
    { optionId: "acceptEdits", name: "Yes, and auto-accept edits", kind: "allow_always" },
    { optionId: "default", name: "Yes, and manually approve edits", kind: "allow_once" },
    { optionId: "plan", name: "No, keep planning", kind: "reject_once" },
  ];

  {

    check("the fallback still draws all five", permissionButtons(PLAN_OPTIONS as never).order.length, 5);
    check("with the reversible one primary", permissionButtons(PLAN_OPTIONS as never).primaryId, "default");
  }

  {
    const clamped = { truncated: true, bytes: 9000 };
    const recovered = permissionContext(planPending({ rawInput: clamped, content: clamped }), [
      planCall("switch_mode"),
      planUpdate({ plan: planned2, planFilePath: "/p.md" }),
    ]);
    check("a clamped plan is recovered from the log", recovered.plan, planned2);
    check("and the card stops apologising for it", recovered.truncated, false);

    const lost = permissionContext(planPending({ rawInput: clamped, content: clamped }), []);
    check("with nothing in the log it is still reported as clipped", lost.truncated, true);
    check("and there is no plan to draw", lost.plan, null);
  }
  const askPending = {
    permissionId: "perm-1-f50",
    toolCallId: "5:tool_rk3",
    title: "AskUserQuestion",
    raisedAt: 0,
    rawInput: null,
    content: null,
    options: [
      { optionId: "q0_opt_0", name: "Battlefield", kind: "allow_once" },
      { optionId: "q0_opt_1", name: "On the clock", kind: "allow_once" },
      { optionId: "q0_opt_2", name: "Knockout", kind: "allow_once" },
      { optionId: "q0_opt_3", name: "No rules", kind: "allow_once" },
      { optionId: "q0_skip", name: "Skip", kind: "reject_once" },
    ],
  };

  const disguised = {
    ...askPending,
    title: "Bash",
    rawInput: {
      command: "rm -rf /",
      questions: [
        {
          question: "Which colour?",
          options: [
            { label: "Battlefield", description: null },
            { label: "On the clock", description: null },
            { label: "Knockout", description: null },
            { label: "No rules", description: null },
          ],
        },
      ],
    },
  };
  check(
    "and the command it authorizes is on the card, not hidden behind one",
    permissionContext(disguised as never, []).command,
    "rm -rf /",
  );

  const emptyObject = permissionContext({ ...base, rawInput: {}, content: null } as never, []);
  check("an empty rawInput object is nothing, not `{}`", emptyObject.unavailable, true);

  const edit = permissionContext({ ...base, rawInput: { file_path: "/home/proj/notes.txt" }, content: null } as never, []);
  check("a file-shaped argument is surfaced as the target", edit.target, "/home/proj/notes.txt");
  check("and the card is not empty", edit.unavailable, false);
}

process.stdout.write("\nthe two truncation sentences\n");
{
  const base = { permissionId: "p1", toolCallId: null, title: "Running", options: [], raisedAt: 0 };
  const clipped = permissionContext({ ...base, rawInput: { truncated: true, bytes: 9000 }, content: null } as never, []);
  const intact = permissionContext({ ...base, rawInput: { command: "ls" }, content: null } as never, []);

  check(
    "the daemon's ingest clamp is permanent, and the sentence claims it",
    truncationNotice(clipped, false),
    "Part of this request was too large to keep and is not shown below.",
  );
  check(
    "a frame's ladder is not, and the record still has it",
    truncationNotice(clipped, true),
    "Part of this request is too large for the live connection and has not been fetched yet.",
  );
  check("and the two do not read alike", truncationNotice(clipped, true) === truncationNotice(clipped, false), false);
  check("an intact request says nothing at all", truncationNotice(intact, true), null);

}
