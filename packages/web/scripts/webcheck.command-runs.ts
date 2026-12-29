import { readFileSync } from "node:fs";
import {
  commandRefusal,
  lastUtf8,
  MAX_RUN_COMMAND_BYTES,
  outputMessage,
  screenText,
  SENT_OUTPUT_BYTES,
  type CommandRefusal,
  withoutPrompt,
} from "@reemoat/protocol";
import type { RunView, StoredEvent } from "../src/wire.js";
import { check, report } from "./webcheck.env.js";
import { srcFile, srcFiles, stripComments } from "./webcheck.source.js";

// A command run from a code block (Q3.757, Q1.664): what may run, what its card draws, and the doors the run is reached by.

const {
  REFUSAL_SENTENCES,
  exitSays,
  freshBytes,
  latestRun,
  readRunFrame,
  runAttachPath,
  runPhase,
  runRecords,
  runnable,
  withViews,
} = await import("../src/runs.js");
const { TERMINAL_TOKENS, terminalTheme, withoutCursorRules } = await import("../src/ui/terminalLook.js");
const { TRANSCRIPT_SILENT, buildTail } = await import("../src/ui/tail.js");
const { isTypingInto } = await import("../src/keys.js");
const { TERMINAL_DEFAULT, TERMINAL_WIDE, terminalPane } = await import("../src/ui/terminalWidth.js");

process.stdout.write("\nwhat a run's card draws of its output\n");
{
  const ESC = "\u001b";
  check("plain lines are kept as they are", screenText("one\ntwo"), "one\ntwo");
  check("a CRLF reads as one line break", screenText("one\r\ntwo\r\n"), "one\ntwo\n");
  check("a carriage return writes over the line from its start", screenText("10%\r55%\r99%"), "99%");
  check("and leaves what it did not reach, as a terminal does", screenText("long line\rab"), "abng line");
  check("an erase-in-line clears what the overwrite did not", screenText(`long line\r${ESC}[Kab`), "ab");
  check("a whole-line erase clears it all", screenText(`abc${ESC}[2Kx`), "   x");
  check("a backspace steps back one", screenText("ab\bc"), "ac");
  check("and never past the line's start", screenText("\b\bx"), "x");
  check("colours are dropped", screenText(`${ESC}[1;31merror${ESC}[0m: no`), "error: no");
  check("a window title is dropped, ended by BEL", screenText(`${ESC}]0;title\u0007after`), "after");
  check("or by the string terminator", screenText(`${ESC}]8;;https://x${ESC}\\link${ESC}]8;;${ESC}\\`), "link");
  check("a charset designation is dropped", screenText(`${ESC}(Bok`), "ok");
  check("a sequence cut off at the end goes with it", screenText(`done${ESC}[3`), "done");
  check("other control characters are dropped, a tab is kept", screenText("a\u0007\tb\u007f"), "a\tb");
  check("the newest bytes are cut on a character boundary", lastUtf8("aé😀", 4), "😀");
  check("and nothing is cut short of the limit", lastUtf8("aé😀", 7), "aé😀");
  check("an emoji does not fit in three", lastUtf8("😀", 3), "");
}

process.stdout.write("\nwhich block offers ▷, and why one is refused\n");
{
  const shell = { language: "bash", role: "agent" as const, finished: true, admin: true, available: true, text: "ls -la" };
  check("a finished agent message's shell fence runs, for the machine's admin", runnable(shell).kind, "ready");
  check(
    "every spelling the highlighter reads as a shell is one",
    ["sh", "bash", "zsh", "shell", "console", "BASH"].map((language) => runnable({ ...shell, language }).kind),
    ["ready", "ready", "ready", "ready", "ready", "ready"],
  );
  check(
    "and nothing else is: another language, no language, a person's words, a message still growing, a reader without admin, a machine with runs off",
    [
      runnable({ ...shell, language: "python" }).kind,
      runnable({ ...shell, language: null }).kind,
      runnable({ ...shell, role: "user" }).kind,
      runnable({ ...shell, role: null }).kind,
      runnable({ ...shell, finished: false }).kind,
      runnable({ ...shell, admin: false }).kind,
      runnable({ ...shell, available: false }).kind,
    ],
    ["hidden", "hidden", "hidden", "hidden", "hidden", "hidden", "hidden"],
  );
  check(
    "a block behind a prompt runs without it, and a mixed one as written",
    [
      withoutPrompt("! cd ~/x && tar -xzf a.tgz"),
      withoutPrompt("$ echo one\n\n$ echo two"),
      withoutPrompt("   $ echo indented"),
      withoutPrompt("$ ls\nfile.txt"),
      withoutPrompt("$ echo one\n! echo two"),
      withoutPrompt("echo !done"),
      withoutPrompt("$HOME/bin/x"),
    ],
    ["cd ~/x && tar -xzf a.tgz", "echo one\n\necho two", "   echo indented", "$ ls\nfile.txt", "$ echo one\n! echo two", "echo !done", "$HOME/bin/x"],
  );
  const reasons: [string, CommandRefusal][] = [
    ["   \n\t", "empty"],
    ["x".repeat(MAX_RUN_COMMAND_BYTES + 1), "too_long"],
    ["echo a\u0000b", "control"],
    ["echo \u001b[2J", "control"],
    ["echo \u0085", "control"],
    ["echo \u007f", "control"],
    ["rm -rf \u202e/tmp", "bidi"],
    ["echo \u2067x", "bidi"],
    ["echo \u200bx", "invisible"],
    ["echo \ufeffx", "invisible"],
    ["echo \u{e0041}", "invisible"],
  ];
  check(
    "the shared refusal names each hidden character's kind",
    reasons.map(([text]) => commandRefusal(text)),
    reasons.map(([, reason]) => reason),
  );
  check("a newline and a tab are a command's own", commandRefusal("cd x &&\n\tmake"), null);
  check("exactly the limit is not too long", commandRefusal("x".repeat(MAX_RUN_COMMAND_BYTES)), null);
  check(
    "and a refused block draws ▷ disabled, with its own sentence",
    reasons.map(([text, reason]) => {
      const verdict = runnable({ ...shell, text });
      return verdict.kind === "refused" && verdict.reason === reason && verdict.sentence === REFUSAL_SENTENCES[reason];
    }),
    reasons.map(() => true),
  );
  check(
    "every refusal has a sentence, and no two say the same",
    new Set(Object.values(REFUSAL_SENTENCES)).size,
    (["empty", "too_long", "control", "bidi", "invisible"] satisfies CommandRefusal[]).length,
  );
}

process.stdout.write("\nwhich run a card shows, and how it reads\n");
{
  const ev = (seq: number, event: unknown): StoredEvent => ({ seq, ts: seq, event }) as unknown as StoredEvent;
  const by = { subject: "u_1", deviceId: null };
  const log = [
    ev(3, { type: "text", role: "agent", thought: false, text: "```sh\nls\n```", messageId: "m1" }),
    ev(4, { type: "command_run", runId: "run_a", command: "ls", fromSeq: 3, by }),
    ev(5, { type: "command_exit", runId: "run_a", code: 0, signal: null, tail: "a\n" }),
    ev(6, { type: "command_run", runId: "run_b", command: "ls", fromSeq: 3, by }),
    ev(7, { type: "command_run", runId: "run_c", command: "pwd", fromSeq: 3, by }),
  ];
  const records = runRecords(log);
  check("the log's runs are read with their exits joined on", [...records.keys()], ["run_a", "run_b", "run_c"]);
  check("an exit lands on its own run", records.get("run_a")?.exit, { code: 0, signal: null, tail: "a\n" });
  check("the card shows the newest run of that text from that message", latestRun(records.values(), 3, "ls")?.runId, "run_b");
  check("never another message's", latestRun(records.values(), 9, "ls"), null);
  const view: RunView = { runId: "run_d", sessionId: "s", command: "ls", fromSeq: 3, startedAt: 1, exit: null, cols: 80, rows: 24 };
  const merged = withViews(records, [view]);
  check("a run the daemon answered for before its event shows at once, as the newest", latestRun(merged.values(), 3, "ls")?.runId, "run_d");
  check("and the log's own record wins over an answer about the same run", withViews(records, [{ ...view, runId: "run_a", exit: null }]).get("run_a")?.exit?.tail, "a\n");
  const b = records.get("run_b")!;
  check(
    "an unended run is running until the daemon is asked, then running or interrupted by its answer",
    [runPhase(b, null), runPhase(b, new Set(["run_b"])), runPhase(b, new Set())],
    ["live", "live", "interrupted"],
  );
  check("an ended one is ended whatever the daemon holds", runPhase(records.get("run_a")!, new Set()), "ended");
  check("exits read as a code, else the signal", [exitSays({ code: 0, signal: null }), exitSays({ code: null, signal: "SIGINT" })], ["exit 0", "ended by SIGINT"]);

  check(
    "the agent is handed the command, how it ended and the output, each in a fence of its own (Q2.289)",
    outputMessage("ls", { code: 2, signal: null }, "a\nb\n"),
    "I ran this from your message (exit 2):\n```sh\nls\n```\nOutput:\n```\na\nb\n```",
  );
  check(
    "whose fences outgrow any backtick run inside them",
    [outputMessage("echo ````", { code: 0, signal: null }, "``````").split("\n")[1], outputMessage("x", { code: 0, signal: null }, "``````").split("\n")[5]],
    ["`````sh", "```````"],
  );
  check("and nothing printed is said in words", outputMessage("true", { code: 0, signal: null }, "\n\n").split("\n").at(-1), "It printed nothing.");
  const long = outputMessage("yes", { code: null, signal: "SIGTERM" }, "y\n".repeat(20_000));
  const body = long.split("\n").slice(6, -1).join("\n");
  check("only the newest 8 KiB of it", new TextEncoder().encode(body).length <= SENT_OUTPUT_BYTES && body.length > 8_000, true);
  check("and a signal reads as one", long.startsWith("I ran this from your message (ended by SIGTERM):"), true);

  const tail = buildTail(
    [
      ev(10, { type: "text", role: "agent", thought: false, text: "run ", messageId: "m2" }),
      ev(11, { type: "command_run", runId: "run_e", command: "x", fromSeq: 10, by }),
      ev(12, { type: "text", role: "agent", thought: false, text: "this", messageId: "m2" }),
      ev(13, { type: "command_exit", runId: "run_e", code: 0, signal: null, tail: "" }),
    ] as never,
    [],
    0,
  );
  check("neither run event is a row", [TRANSCRIPT_SILENT.has("command_run"), TRANSCRIPT_SILENT.has("command_exit")], [true, true]);
  check(
    "nor splits the agent's message it lands inside, so its first seq stays the message's",
    tail.rows.map((node) => (node.kind === "text" ? `${String(node.seq)}:${node.text}` : node.kind)),
    ["10:run this"],
  );
}

process.stdout.write("\nthe attach socket\n");
{
  check("its path names the run and the byte to resume from", runAttachPath("run_ab/../x", 12.7), "/runs/run_ab%2F..%2Fx/attach?since=12");
  check("never a negative offset", runAttachPath("r", -5), "/runs/r/attach?since=0");
  const bytes = new Uint8Array([1, 2, 3, 4]);
  check("a replay overlapping what is held is cut to the new bytes", [...freshBytes(6, 4, bytes).bytes], [3, 4]);
  check("one wholly held is dropped", [freshBytes(10, 4, bytes).bytes.length, freshBytes(10, 4, bytes).end], [0, 10]);
  check("and a hole is counted as lost, never invented", [freshBytes(2, 5, bytes).lost, freshBytes(2, 5, bytes).end], [3, 9]);
  check(
    "frames the client does not know are ignored, never fatal",
    [readRunFrame("{\"t\":\"mystery\"}"), readRunFrame("not json"), readRunFrame(new ArrayBuffer(2)), readRunFrame("{\"t\":\"out\",\"at\":\"x\",\"data\":\"\"}")],
    [null, null, null, null],
  );
  check("an exit with no code is read as one", readRunFrame("{\"t\":\"exit\",\"code\":null,\"signal\":\"SIGKILL\"}"), { t: "exit", code: null, signal: "SIGKILL" });
}

process.stdout.write("\nthe side terminal\n");
{
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
  const tokens = [...new Set(Object.values(TERMINAL_TOKENS))];
  check(
    "every colour the terminal takes is a palette token with a dark twin",
    tokens.filter((token) => (css.match(new RegExp(`--color-${token}:`, "g")) ?? []).length < 2),
    [],
  );
  const theme = terminalTheme((name) => ` value-of(${name}) `);
  check("and it is read off the stylesheet, trimmed, never written here", theme.red, "value-of(--color-danger)");
  const xterm = readFileSync(new URL("../node_modules/@xterm/xterm/css/xterm.css", import.meta.url), "utf8");
  const cursorDeclaration = /\bcursor\s*:/;
  report("xterm's own stylesheet changes the mouse", cursorDeclaration.test(xterm), "the positive control");
  check("and the one installed here does not (Q3.627)", cursorDeclaration.test(withoutCursorRules(xterm)), false);
  check("while keeping the rules the terminal needs", withoutCursorRules(xterm).includes(".xterm-helper-textarea"), true);
  check(
    "a focused terminal counts as typing, so no shortcut and no layer takes its keys",
    isTypingInto({ tagName: "TEXTAREA", className: "xterm-helper-textarea" }),
    true,
  );
  const declared = /--term-w:\s*(\d+)px/g;
  check(
    "its two declared widths are terminalWidth.ts's, narrow then wide",
    [...css.matchAll(declared)].map((match) => Number(match[1])),
    [TERMINAL_DEFAULT, TERMINAL_WIDE],
  );
  check("on a property of its own", terminalPane.prop, "--term-w");

  const panel = stripComments(srcFile("ui/TerminalPanel.tsx"));
  check("xterm is loaded only when the panel opens", /import\("\.\/xterm"\)/.test(panel), true);
  check(
    "and only that one module names it, so no other chunk carries it",
    srcFiles().filter((rel) => /["']@xterm\//.test(stripComments(srcFile(rel)))).sort(),
    ["ui/xterm.ts"],
  );
  check(
    "the terminal keeps its keys from the shell's own listener",
    /node\.addEventListener\("keydown", keep\)/.test(panel) && /const keep = \(event: KeyboardEvent\): void => event\.stopPropagation\(\);/.test(panel),
    true,
  );
  check("it is a menu layer, never a sheet that would make the conversation inert", /useDismissible\("menu", onClose, shown\)/.test(panel), true);
  const view = stripComments(srcFile("ui/SessionView.tsx"));
  check(
    "one right panel at a time: opening either closes the other",
    [
      /const openTasks = useCallback\(\(\) => \{[\s\S]{0,80}setTerminal\(null\);\s*setTasksOpen\(true\);/.test(view),
      /setTasksOpen\(false\);\s*setTerminal\(runId\);/.test(view),
      /tasksOpen \|\| docked \? TASK_PANEL_GUTTER : terminal !== null \? TERMINAL_PANEL_GUTTER : ""/.test(view),
    ],
    [true, true, true],
  );
  check(
    "only the card's terminal button opens it",
    srcFiles().filter((rel) => /\.openTerminal\(/.test(stripComments(srcFile(rel)))).sort(),
    ["ui/RunOutput.tsx"],
  );
}

process.stdout.write("\nwhere ▷ is drawn\n");
{
  const markdown = stripComments(srcFile("ui/Markdown.tsx"));
  check("the markdown components stay one module-level table", /^const COMPONENTS: /m.test(markdown), true);
  check(
    "and the block reads both contexts itself",
    [/useContext\(RunContext\)/.test(markdown), /useContext\(MessageContext\)/.test(markdown)],
    [true, true],
  );
  check("the decision is the pure one", /runnable\(\{\s*language,\s*role: "agent",/.test(markdown), true);
  check("and ▷ is named for a screen reader", /aria-label="Run command"/.test(markdown), true);
  const events = stripComments(srcFile("ui/EventList.tsx"));
  check(
    "only an agent's text row says which message a block is in",
    (events.match(/<MessageContext\.Provider/g) ?? []).length === 1 &&
      /if \(role === "user"\) return <UserBubble text=\{text\} \/>;\s*return \(\s*<MessageContext\.Provider value=\{message\}>/.test(events),
    true,
  );
  check(
    "and the memo compares whether it is finished, or a block would keep the answer it had while streaming",
    /a\.finished === b\.finished/.test(events),
    true,
  );
  check(
    "a run's output the daemon sent is one line, never the person's bubble, and it waits as a message does (Q2.289)",
    [
      /if \(event\.run !== undefined\) return <RunSentRow runId=\{event\.run\} waiting=\{waiting\} \/>;/.test(events),
      events.indexOf("event.run !== undefined") < events.indexOf("<UserBubble\n"),
      /useContext\(RunContext\)\?\.record\(runId\)/.test(events),
    ],
    [true, true, true],
  );
  const output = stripComments(srcFile("ui/RunOutput.tsx"));
  check("the card's terminal button is named as the owner drew it", /label="Open in terminal"/.test(output), true);
  check(
    "nothing in the app sends a run's output: the daemon does when it ends",
    srcFiles().filter((rel) => /Send to agent|sendOutput|outputMessage/.test(stripComments(srcFile(rel)))),
    [],
  );
  check("a failure is said with the transcript's X, never in a colour", /text-danger/.test(output), false);
  const machine = stripComments(srcFile("ui/settings/MachineSection.tsx"));
  const row = /<SwitchRow\s+title="Run commands from chat"[\s\S]*?\/>/.exec(machine)?.[0] ?? "";
  report("the machine's switch is found", row.length > 0, `${String(row.length)} chars`);
  check("with no line under it (the owner's rule)", /subline=/.test(row), false);
  check("drawn off and still under the environment's lock", [/on=\{settings\.runCommands && !locked\}/.test(row), /disabled=\{locked \|\|/.test(row)], [true, true]);
}
