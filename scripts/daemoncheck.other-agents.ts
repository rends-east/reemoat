import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { AGENT_IDS, forgetPathHits, resolveAgent } from "../src/acp/agents.js";
import { MORE_AGENTS, olderThan } from "../src/acp/more.js";
import { Contributions } from "../src/plugins/contributions.js";
import { parseManifest } from "../src/plugins/manifest.js";
import { PLUGIN_API_VERSION } from "../src/plugins/protocol.js";
import { LocalRuntime } from "../src/runtime/local.js";
import { Session } from "../src/session.js";
import type { SessionEvent } from "../src/events.js";
import { check, report } from "./daemoncheck.env.js";
import { tmp } from "./tmp.js";

process.stdout.write("\nthe other agent CLIs\n");
{
  const path = process.env["PATH"];
  const bin = tmp("other-agents-bin-");
  const work = tmp("other-agents-work-");
  const homes = tmp("other-agents-homes-");
  const log = join(tmp("other-agents-log-"), "log");
  process.env["PATH"] = [bin, dirname(process.execPath), "/usr/bin", "/bin"].join(delimiter);
  process.env["FAKE_LOG"] = log;
  forgetPathHits();

  const catalogue = new Contributions([]);
  check("a machine with none of them is offered the built-in six and no more", catalogue.harnessIds(), [...AGENT_IDS]);
  check("an id of the table is known all the same", [catalogue.harnessState("pi"), catalogue.harnessState("nothing")], ["enabled", "unknown"]);
  let missing = "";
  try {
    resolveAgent("pi", catalogue);
  } catch (error) {
    missing = (error as Error).message;
  }
  report("launching one without its command says what to install", missing.includes("npm i -g @earendil-works/pi-coding-agent"), missing);
  const manifest = parseManifest(
    JSON.stringify({ id: "acme", name: "Acme", version: "1.0.0", api: PLUGIN_API_VERSION, scopes: ["harness"], contributes: { harnesses: [{ id: "hermes", name: "H", command: "h" }] } }),
  );
  report("a plugin may not take an id of the table", !manifest.ok, manifest.ok ? "accepted" : manifest.message);
  check("there are twenty-six", MORE_AGENTS.length, 26);
  check("a version is compared by its numbers", [olderThan("1.10.0", "1.8.0"), olderThan("0.19.9", "0.20.0"), olderThan(null, "1.0.0")], [false, true, false]);

  // museapp has no program: its stand-in is a service.
  const tasks = new Map<string, { events: unknown[]; status: string; error?: string }>();
  const service = createServer((request, response) => {
    let body = "";
    request.on("data", (data) => (body += String(data)));
    request.on("end", () => {
      const url = new URL(request.url ?? "/", "http://service");
      const [, , kind, id = "", sub] = url.pathname.split("/");
      let answer: unknown = {};
      if (kind === "execute") {
        const asked = JSON.parse(body) as { prompt: string; session_id?: string };
        const story = /fake:(\w+)/.exec(asked.prompt)?.[1] ?? "whole";
        const name = `task-${tasks.size}`;
        const events = [{ type: "text", text: "looking. " }, { type: "tool_use", id: "t1", name: "bash" }, { type: "tool_result", id: "t1", output: "a.txt" }, { type: "text", text: `resumed=${asked.session_id ?? "none"} tools=0` }];
        tasks.set(name, {
          events: story === "refuse" || story === "empty" ? [] : story === "hang" || story === "cut" ? events.slice(0, 1) : events,
          status: story === "refuse" ? "failed" : story === "hang" ? "running" : story === "cut" ? "" : "completed",
          ...(story === "refuse" ? { error: "your plan does not include this model" } : {}),
        });
        if (story === "cut") tasks.get(name)!.status = "failed";
        answer = { task_id: name };
      } else if (kind === "tasks") {
        const task = tasks.get(id);
        if (sub === "events") answer = { events: task?.events.slice(Number(url.searchParams.get("since"))) ?? [] };
        else if (sub === "cancel") answer = { execution_stopped: true };
        else answer = { status: task?.status, error: task?.error, session_id: "cli-1" };
      }
      response.end(JSON.stringify(answer));
    });
  });
  await new Promise<void>((resolve) => service.listen(0, "127.0.0.1", resolve));
  process.env["REEMOAT_MUSEAPP_ENDPOINT"] = `http://127.0.0.1:${(service.address() as { port: number }).port}`;

  const fake = fileURLToPath(new URL("./fakecli.lines.ts", import.meta.url));
  for (const one of MORE_AGENTS) {
    if (one.endpointEnv !== undefined) continue;
    const script = join(bin, one.command);
    writeFileSync(script, `#!/bin/sh\nexec '${process.execPath}' --import '${import.meta.resolve("tsx")}' '${fake}' ${one.id} "$@"\n`);
    chmodSync(script, 0o755);
  }
  forgetPathHits();
  check("installed, every one is offered after the six, in the table's order", catalogue.harnessIds(), [...AGENT_IDS, ...MORE_AGENTS.map((one) => one.id)]);

  const runtime = new LocalRuntime({ doorHomes: homes, machine: catalogue });
  const listed = (await runtime.availability()).filter((row) => MORE_AGENTS.some((one) => one.id === row.id));
  check("the page is told their names and what was tried", listed.filter((row) => row.label === undefined || row.proven === undefined || !row.available).map((row) => row.id), []);
  report("no skip-asking flag reaches a CLI that speaks ACP", MORE_AGENTS.every((one) => one.door !== "acp" || !one.args.some((arg) => /yolo|trust-all|always-approve|skip-permissions|allow-all/.test(arg))), "args");

  const mcpServers = (capabilities: { http?: boolean }) => (capabilities.http === true ? [{ type: "http" as const, name: "reemoat", url: "http://127.0.0.1:1/mcp", headers: [] }] : []);
  const turn = async (session: Session, prompt: string, during?: () => Promise<void>): Promise<SessionEvent[]> => {
    const events: SessionEvent[] = [];
    let interrupted: Promise<void> | null = null;
    // openclaw writes nothing until it ends, so its turn is stopped by the clock.
    const timer = during === undefined ? null : setTimeout(() => (interrupted ??= during()), 3000);
    for await (const event of session.prompt(prompt)) {
      events.push(event);
      if (during !== undefined && event.type === "text" && !event.thought) interrupted ??= during();
    }
    if (timer !== null) clearTimeout(timer);
    await interrupted;
    return events;
  };
  const said = (events: SessionEvent[]): string => events.map((event) => (event.type === "text" && !event.thought ? event.text : "")).join("");
  const failure = (events: SessionEvent[]): string => events.map((event) => (event.type === "error" ? event.message : "")).join("");
  const ending = (events: SessionEvent[]): string | null => events.map((event) => (event.type === "turn_end" ? event.stopReason : null)).find((one) => one !== null) ?? null;

  /** openclaw's one document carries no tool call; the service names no usage. */
  const silent = new Set(["openclaw"]);
  const unmetered = new Set(["museapp"]);
  const only = process.env["OTHER_AGENTS_ONLY"]?.split(",");

  for (const one of MORE_AGENTS) {
    if (only !== undefined && !only.includes(one.id)) continue;
    const logs: string[] = [];
    let session: Session | null = null;
    try {
      const options = { agent: one.id, cwd: work, runtime, machine: catalogue, mcpServers };
      session = await Session.start(options);
      const whole = await turn(session, "do it");
      for (const event of whole) if (event.type === "agent_log") logs.push(event.line);
      const tools = one.mcp === "none" ? 0 : 1;
      const resumedNone = one.id === "openclaw" ? /resumed=[\w-]{36}/ : /resumed=none/;
      const usage = whole.some((event) => event.type === "turn_end" && (event.usage !== null || event.models !== undefined));
      report(
        `${one.id}: a whole turn`,
        ending(whole) === "end_turn" &&
          resumedNone.test(said(whole)) &&
          (unmetered.has(one.id) || one.id === "openclaw" || said(whole).includes(`tools=${tools}`)) &&
          (silent.has(one.id) || whole.some((event) => event.type === "tool_call")) &&
          (unmetered.has(one.id) || usage) &&
          logs.some((line) => line.includes("without reemoat's own tools")) === (one.mcp === "none"),
        JSON.stringify([ending(whole), said(whole), failure(whole), usage]).slice(0, 300),
      );

      const refused = await turn(session, "fake:refuse");
      report(`${one.id}: a refusal is an error in its words`, ending(refused) !== "end_turn" && failure(refused).includes("your plan does not include this model"), failure(refused).slice(0, 200));

      const kept = session.sessionId;
      await session.dispose();
      session = await Session.resume({ ...options, agentSessionId: kept });
      const again = await turn(session, "do it");
      const wanted = one.door === "acp" ? "resumed=cli-1" : one.id === "openclaw" ? "resumed=" : "resumed=cli-1";
      report(`${one.id}: resumed by the CLI's own id`, said(again).includes(wanted), said(again).slice(0, 120) || failure(again).slice(0, 200));

      const live = session;
      const stopped = await turn(session, "fake:hang", () => live.cancelTurn());
      report(`${one.id}: cancel`, ending(stopped) === "cancelled", `${String(ending(stopped))} ${failure(stopped).slice(0, 200)}`);

      // Last: a CLI that speaks ACP takes its session with it when it dies.
      const cut = await turn(session, "fake:cut");
      report(`${one.id}: a stream cut with exit 0 is not a success`, ending(cut) !== "end_turn", failure(cut).slice(0, 120).replace(/\n/g, " "));
    } catch (error) {
      report(`${one.id}: ran`, false, (error as Error).message.slice(0, 400));
    } finally {
      await session?.dispose();
    }
  }

  const pids = [...readFileSync(log, "utf8").matchAll(/^pid (\d+)$/gm)].map((match) => Number(match[1]));
  await new Promise((resolve) => setTimeout(resolve, 500));
  const alive = pids.filter((pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      // Gone, which is what is wanted.
      return false;
    }
  });
  check("no CLI outlives its cancelled turn", [pids.length > 0, alive.length], [true, 0]);

  service.close();
  delete process.env["REEMOAT_MUSEAPP_ENDPOINT"];
  delete process.env["FAKE_LOG"];
  process.env["PATH"] = path;
  forgetPathHits();
}
