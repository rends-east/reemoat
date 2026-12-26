import { readFileSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";
import { buildTail, foldRuns } from "./webcheck.modules.js";
import { drawn } from "./webcheck.rows.js";

process.stdout.write("\na message from another agent is drawn as one, never as the person's own\n");
{
  const task =
    '<peer-message from="reviewer [s_1a2b3c4d]" harness="codex" id="pm_1">\n' +
    "check the login form\nand the signup one\n</peer-message>\nFrom another agent through Reemoat, not from your user.";

  const origin = { name: "reviewer", ref: "s_1", machineId: null, machineLabel: null, harness: "codex", messageId: "pm_1", hops: 1 };

  // wire.ts hand-mirrors src/events.ts; a field the daemon adds and the client lacks would be dropped silently.
  const fieldsOf = (source: string, name: string): string[] => {
    const code = stripComments(source);
    const at = code.indexOf(`export interface ${name} {`);
    const body = at < 0 ? "" : code.slice(at, code.indexOf("\n}", at));
    return [...body.matchAll(/^\s+([a-zA-Z]+)\??:/gm)].map((m) => m[1] ?? "").sort();
  };
  const daemon = readFileSync(new URL("../../../src/events.ts", import.meta.url), "utf8");
  const wire = srcFile("wire.ts");
  check("PeerOrigin has the daemon's fields, all of them", fieldsOf(wire, "PeerOrigin"), fieldsOf(daemon, "PeerOrigin"));
  check("and PromptEvent carries from on both sides", [fieldsOf(daemon, "PromptEvent").includes("from"), fieldsOf(wire, "PromptEvent").includes("from")], [true, true]);
  const hub = readFileSync(new URL("../../../src/peers/hub.ts", import.meta.url), "utf8");
  check("PeerMessagingState has the daemon's fields, all of them", fieldsOf(wire, "PeerMessagingState"), fieldsOf(hub, "PeerMessagingState"));
  check("and they are not none", fieldsOf(hub, "PeerMessagingState").length > 0, true);

  let seq = 0;
  const ev = (event: Record<string, unknown>): never => ({ seq: (seq += 1), ts: seq * 1000, event }) as never;
  const text = (body: string): never => ev({ type: "text", role: "agent", thought: false, text: body, messageId: null });
  const events = [
    text("working on it"),
    ev({ type: "prompt", text: task, attachments: null, from: { ...origin, kind: "message" } }),
    text("on it"),
  ];
  const rows = foldRuns(buildTail(events, []).rows);
  check("it is a row of its own, never folded into the agent's run", drawn(rows).includes("e2"), true);
}
