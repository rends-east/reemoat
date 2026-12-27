import { demoRuntimes } from "./machine/demo";
import type { SessionDeps, SessionResponse, SessionSocket } from "./session/connection";
import type { RunView, SessionEvent, SessionSnapshot, StoredEvent } from "../wire";

/** The stand-in's one session on any of its machines: a short talk with a request waiting. */
export function demoSessions(): SessionDeps {
  const runtimes = demoRuntimes();
  const events: StoredEvent[] = [];
  let socket: SessionSocket | null = null;
  const add = (event: SessionEvent): void => {
    const stored = { seq: events.length + 1, ts: Date.now(), event };
    events.push(stored);
    socket?.onmessage?.({ data: JSON.stringify({ type: "events", events: [stored] }) });
  };
  const text = (words: string): SessionEvent => ({ type: "text", role: "agent", thought: false, text: words, messageId: `m${events.length}` });
  const runs = demoCommandRuns(add);
  add({ type: "prompt", text: "How do I build it by hand?" });
  add(text("Run this in the folder; it asks before it writes anything:\n\n```bash\npnpm install && pnpm build\n```"));
  add({ type: "turn_end", stopReason: "end_turn" } as SessionEvent);
  add({ type: "prompt", text: "Why does the check fail on a fresh clone?" });
  add(text("It reads a file the build has not written yet. I would like to run the build first."));
  const session = {
    id: "s_demo", agent: "claude", cwd: "/srv/reemoat", status: "blocked", title: "Failing check", agentSessionId: "a1", turn: 1, turnStartedAt: Date.now(), firstSeq: 1, lastSeq: 5, dropped: 0, exit: null,
    pendingPermissions: [{ permissionId: "p1", toolCallId: null, title: "Run the build", raisedAt: Date.now(), rawInput: { command: "pnpm build" }, content: null, options: [{ optionId: "y", name: "Allow", kind: "allow_once" }, { optionId: "n", name: "Deny", kind: "reject_once" }] }],
    pendingElicitations: [],
  } as unknown as SessionSnapshot;
  const lines = (n: number, word: string): string => Array.from({ length: n }, (_, at) => `${word} ${at + 1}: echo "step ${at + 1} of the long command that has to be read"`).join("\n");
  const variants: Record<string, SessionSnapshot["pendingPermissions"]> = {
    many: [{ permissionId: "p1", toolCallId: null, title: "Run the build", raisedAt: Date.now(), rawInput: { command: "pnpm build" }, content: null, options: [{ optionId: "a", name: "Allow once", kind: "allow_once" }, { optionId: "b", name: "Always allow commands that start with pnpm in this folder and its sub folders", kind: "allow_always" }, { optionId: "c", name: "Reject", kind: "reject_once" }] }],
    none: [{ permissionId: "p1", toolCallId: null, title: "Run the build", raisedAt: Date.now(), rawInput: { command: "pnpm build" }, content: null, options: [{ optionId: "a", name: "Reject once", kind: "reject_once" }, { optionId: "b", name: "Reject always", kind: "reject_always" }] }],
    long: [{ permissionId: "p1", toolCallId: null, title: "Edit and run", raisedAt: Date.now(), rawInput: { command: lines(30, "line") }, content: [{ type: "diff", path: "src/app.ts", oldText: lines(8, "old"), newText: lines(8, "new") }], options: [{ optionId: "a", name: "Allow once", kind: "allow_once" }, { optionId: "c", name: "Deny", kind: "reject_once" }] }],
  } as unknown as Record<string, SessionSnapshot["pendingPermissions"]>;
  const send = (frame: unknown): void => socket?.onmessage?.({ data: JSON.stringify(frame) });
  const change = (patch: Partial<SessionSnapshot>): void => {
    Object.assign(session, patch);
    send({ type: "snapshot", session });
  };
  const answer = (body: unknown): SessionResponse => ({ status: 200, ok: true, json: async () => body });

  return {
    auth: () => ({}),
    now: () => Date.now(),
    later: (run, ms) => {
      const timer = window.setTimeout(run, ms);
      return () => window.clearTimeout(timer);
    },
    socket: (path) => {
      if (path.includes("/runs/")) return runs.socket(path);
      const since = Number(new URL(path, "http://demo").searchParams.get("since"));
      const made: SessionSocket = { onmessage: null, onclose: null, close: () => {} };
      socket = made;
      const asked = Object.keys(variants).find((name) => window.location.hash.includes(`s_ask_${name}`));
      if (asked !== undefined) session.pendingPermissions = variants[asked]!;
      window.setTimeout(() => {
        send({ type: "hello", instanceId: "demo", session, firstSeq: 1, lastSeq: events.length, since, gap: false });
        send({ type: "events", events: events.filter((one) => one.seq > since) });
      });
      return made;
    },
    fetch: async (url, init) => {
      if (url === "/v1/tokens") return answer({ token: "demo", expiresAt: Date.now() + 3_600_000 });
      if (url.endsWith("/tickets")) return answer({ ticket: "demo" });
      const run = runs.fetch(url, init);
      if (run !== null) return answer(run);
      const runtime = runtimes(url, init);
      if (runtime !== null) return runtime;
      if (url.includes("/events")) return answer({ events: [], firstSeq: 1, lastSeq: events.length, dropped: 0, gap: false });
      if (url.includes("/permissions/")) {
        change({ pendingPermissions: [], status: "idle", turn: null });
        add(text("Done."));
      } else if (url.endsWith("/cancel")) {
        change({ pendingPermissions: [], status: "idle", turn: null });
      } else if (init.method === "POST" && url.endsWith("/prompt")) {
        const { text: words } = JSON.parse(init.body ?? "{}") as { text: string };
        add({ type: "prompt", text: words });
        add(text(`Heard: ${words}`));
      }
      session.lastSeq = events.length;
      return answer({ session });
    },
  };
}

/** Commands of the stand-in: each prints, asks once and ends on what is typed, or on Stop. */
function demoCommandRuns(add: (event: SessionEvent) => void): { fetch: (url: string, init: { method: string; body?: string }) => unknown; socket: (path: string) => SessionSocket } {
  interface Held {
    view: RunView;
    output: string;
    sockets: Set<SessionSocket>;
  }
  const held = new Map<string, Held>();
  const frame = (to: SessionSocket, body: unknown): void => to.onmessage?.({ data: JSON.stringify(body) });
  const print = (one: Held, words: string): void => {
    const at = one.output.length;
    one.output += words;
    for (const socket of one.sockets) frame(socket, { t: "out", at, data: btoa(words) });
  };
  const end = (one: Held, code: number | null, signal: string | null): void => {
    if (one.view.exit !== null) return;
    one.view.exit = { code, signal, endedAt: Date.now() };
    for (const socket of one.sockets) frame(socket, { t: "exit", code, signal });
    add({ type: "command_exit", runId: one.view.runId, code, signal, tail: one.output } as SessionEvent);
  };
  return {
    fetch: (url, init) => {
      if (url.endsWith("/runs/available")) return { available: true, reason: null };
      if (url.endsWith("/runs") && init.method === "GET") return { runs: [...held.values()].map((one) => one.view) };
      if (url.endsWith("/runs")) {
        const { command, fromSeq } = JSON.parse(init.body ?? "{}") as { command: string; fromSeq: number };
        const view: RunView = { runId: `run_demo${held.size + 1}`, sessionId: "s_demo", command, fromSeq, startedAt: Date.now(), exit: null, cols: 80, rows: 24 };
        const one: Held = { view, output: "", sockets: new Set() };
        held.set(view.runId, one);
        add({ type: "command_run", runId: view.runId, command, fromSeq, by: { subject: "demo", deviceId: null } } as SessionEvent);
        window.setTimeout(() => print(one, "Lockfile is up to date\r\nWrite to dist/? [y/N] "), 300);
        return { run: view };
      }
      const stopped = /\/runs\/(run_demo\d+)$/.exec(url)?.[1];
      const one = stopped === undefined ? undefined : held.get(stopped);
      if (one === undefined || init.method !== "DELETE") return null;
      end(one, null, "SIGINT");
      return { run: one.view };
    },
    socket: (path) => {
      const one = held.get(/\/runs\/([^/]+)\/attach/.exec(path)?.[1] ?? "");
      const made: SessionSocket & { send(data: string): void } = {
        onmessage: null,
        onclose: null,
        close: () => one?.sockets.delete(made),
        send: (data) => {
          const sent = JSON.parse(data) as { t: string; data?: string };
          if (one === undefined || sent.t !== "in" || one.view.exit !== null) return;
          if (sent.data !== "\r") return print(one, sent.data ?? "");
          print(one, "\r\nbuilt in 2.1s\r\n");
          end(one, 0, null);
        },
      };
      window.setTimeout(() => {
        if (one === undefined) return made.onclose?.({ code: 4404 });
        one.sockets.add(made);
        frame(made, { t: "hello", run: one.view, start: 0 });
        if (one.output !== "") frame(made, { t: "out", at: 0, data: btoa(one.output) });
        if (one.view.exit !== null) frame(made, { t: "exit", ...one.view.exit });
      });
      return made;
    },
  };
}
