import { check, sleep } from "./webcheck.env.js";
import { srcFile, srcFiles, stripComments } from "./webcheck.source.js";

const { needleOf, runHref, splitAim, aimedAt } = await import("../src/team/session/aim.js");
const { runRefusal, runsOffWords } = await import("../src/team/session/runs.js");
const { SessionConnection } = await import("../src/team/session/connection.js");
const { ApiError } = await import("../src/http.js");
const { sessionId } = await import("../src/ids.js");

process.stdout.write("\nthe team page: the way from an agent's words to its session\n");
{
  check("a command is found again by its first written line", needleOf("\n  cd /srv && make\nmake test"), "cd /srv && make");
  const address = runHref("m1", "s1", "echo a/b?c#d && x");
  const last = address.slice(address.lastIndexOf("/") + 1);
  check("the address keeps the line in the session's own part, whatever it holds", splitAim(last), { sessionId: "s1", at: "echo a/b?c#d && x" });
  check("an address with no aim, and a cut-off one, open the session", [splitAim("s1"), splitAim("s1?at=%E2%8")], [{ sessionId: "s1", at: null }, { sessionId: "s1", at: null }]);
  const said = [{ key: "a", text: "```sh\n$ make\n```" }, { key: "b", text: "no" }, { key: "c", text: "again:\n```sh\nmake\n```" }];
  check("the newest message holding it is the one, a prompt before the command or not", [aimedAt(said, "make"), aimedAt(said.slice(0, 2), "make"), aimedAt(said, "ls")], ["c", "a", null]);
}

process.stdout.write("\nthe team page: a refused command is said in words\n");
{
  const refused = (code: string, message = "daemon's own"): string => runRefusal(new ApiError(409, code, message), "rm \u202ex").message;
  const codes = ["runs_off", "command_not_in_message", "message_still_streaming", "run_limit", "no_pty", "run_failed", "command_refused"];
  check("every refusal of a start has words of its own, never its code", [new Set(codes.map((code) => refused(code))).size, codes.filter((code) => refused(code).includes(code))], [codes.length, []]);
  check("a hidden character is named as the conversation names it", refused("command_refused").includes("reorders text"), true);
  check("a failed start carries why, an unknown refusal the daemon's words", [refused("run_failed", "no shell"), refused("shutting_down", "going")], ["The command could not be started: no shell", "going"]);
  check("a lost answer leaves it open", runRefusal(new TypeError("net"), "ls").message.includes("may or may not"), true);
  check(
    "the switch and a missing terminal are said; an older daemon says nothing",
    [runsOffWords({ available: false, reason: "off" }), runsOffWords({ available: false, reason: "locked_off" })?.includes("switched off"), runsOffWords({ available: false, reason: "no_pty" })?.includes("terminal"), runsOffWords({ available: false, reason: null }), runsOffWords({ available: true, reason: null })],
    ["Running commands is switched off on this machine.", true, true, null, null],
  );
}

process.stdout.write("\nthe team page: a command's run over Live\n");
{
  type Deps = import("../src/team/session/connection.js").SessionDeps;
  const calls: string[] = [];
  const sockets: { path: string; sent: string[]; shut: boolean; onmessage: ((event: { data: unknown }) => void) | null; onclose: ((event: { code: number }) => void) | null; send(data: string): void; close(): void }[] = [];
  let tickets = 0;
  let refuse: string | null = null;
  const reply = (code: number, body: unknown) => ({ status: code, ok: code < 300, json: async () => body });
  const deps: Deps = {
    auth: () => ({}),
    now: () => 0,
    later: () => () => {},
    socket: (path) => {
      const socket = { path, sent: [] as string[], shut: false, onmessage: null, onclose: null, send: (data: string) => void socket.sent.push(data), close: () => void (socket.shut = true) } as (typeof sockets)[number];
      sockets.push(socket);
      return socket;
    },
    fetch: async (url, init) => {
      const short = url.replace("/team/v1/machines/m1", "");
      calls.push(`${init.method} ${short}${init.body === undefined ? "" : ` ${init.body}`}`);
      if (url === "/v1/tokens") return reply(200, { token: "mt", expiresAt: 900_000, serverTime: 0 });
      if (url.endsWith("/tickets")) return reply(200, { ticket: `t${++tickets}` });
      if (url.endsWith("/runs/available")) return reply(200, { available: true, reason: null });
      if (refuse !== null && init.method === "POST" && url.endsWith("/runs")) return reply(429, { error: { code: refuse, message: "x" } });
      if (url.endsWith("/sessions/s1")) return reply(503, { error: { code: "machine_offline", message: "offline" } });
      return reply(200, { run: { runId: "run_1" }, runs: [] });
    },
  };
  const connection = SessionConnection.start("m1", "s1", deps);
  await sleep(5);
  calls.length = 0;
  await connection.askRuns();
  check("the machine is asked whether it runs commands", [calls, connection.get().runs], [["GET /live/runs/available"], { available: true, reason: null }]);

  const daemon = connection.runDaemon();
  calls.length = 0;
  await daemon.startRun(sessionId("s1"), { command: "ls", fromSeq: 3 });
  await daemon.listRuns(sessionId("s1"));
  await daemon.stopRun("run_1");
  check("start, list and stop are the daemon's own routes through Live", calls, ['POST /live/sessions/s1/runs {"command":"ls","fromSeq":3}', "GET /live/sessions/s1/runs", "DELETE /live/runs/run_1"]);
  refuse = "run_limit";
  const words = await daemon.startRun(sessionId("s1"), { command: "ls", fromSeq: 3 }).then(() => "", (error: Error) => error.message);
  check("a refused start arrives in words", words.startsWith("As many commands"), true);

  calls.length = 0;
  const got: string[] = [];
  const attach = daemon.attachRun("run_1", 0, {
    hello: () => got.push("hello"),
    output: (bytes) => got.push(new TextDecoder().decode(bytes)),
    exit: (code) => got.push(`exit ${String(code)}`),
    state: () => {},
  });
  await sleep(5);
  const first = sockets.at(-1)!;
  check("the ticket is for this run's socket alone", calls, ['POST /tickets {"machineToken":"mt","path":"/runs/run_1/attach"}']);
  check("and the socket is dialled with it, through Live", first.path, "/team/v1/machines/m1/live/runs/run_1/attach?since=0&ticket=t1");
  const send = (socket: (typeof sockets)[number], frame: unknown): void => socket.onmessage?.({ data: JSON.stringify(frame) });
  check("nothing typed is queued for a socket not yet live", attach.send({ t: "in", data: "y" }), false);
  send(first, { t: "hello", run: {}, start: 0 });
  send(first, { t: "out", at: 0, data: btoa("sure? ") });
  attach.send({ t: "in", data: "y\r" });
  check("what is typed goes to the command", first.sent, ['{"t":"in","data":"y\\r"}']);
  first.onclose?.({ code: 1006 });
  await sleep(600);
  check("a broken socket is dialled again from the bytes held, with a new ticket", sockets.at(-1)!.path, "/team/v1/machines/m1/live/runs/run_1/attach?since=6&ticket=t2");
  send(sockets.at(-1)!, { t: "hello", run: {}, start: 6 });
  send(sockets.at(-1)!, { t: "exit", code: 0, signal: null });
  check("output and exit reach the card, and the socket is let go", [got, sockets.at(-1)!.shut], [["hello", "sure? ", "hello", "exit 0"], true]);
  connection.close();
}

process.stdout.write("\nthe team page: where a command can be run from\n");
{
  const source = (rel: string): string => stripComments(srcFile(rel));
  const users = (pattern: RegExp): string[] => srcFiles().filter((rel) => rel.startsWith("team/") && pattern.test(source(rel))).sort();
  check("only the session page offers ▷", users(/<MessageContext\.Provider|<RunContext\.Provider/), ["team/session/SessionPage.tsx"]);
  check("a task's run, a comment and a chat only lead there", users(/<In(Runs)?Session /), ["team/chat/Conversation.tsx", "team/comments/Thread.tsx", "team/task/RunBlock.tsx"]);
  check("the link is offered to the machine's owner alone", /if \(!mayOpenSession\(state\.machines, machineId\)\) return null;/.test(source("team/session/RunLink.tsx")), true);
  check("and only in place of ▷, on a block that would run", /link !== null && access === null && runnable\(/.test(source("ui/Markdown.tsx")), true);
  check("the shared run hook reaches no store of the other page", /from "\.\.\/store(\.js)?"/.test(source("ui/runAccessCore.ts")), false);
  check("the session page's words are the agent's alone", /row\.kind === "text" && row\.role === "agent"/.test(source("team/session/SessionPage.tsx")), true);
}
