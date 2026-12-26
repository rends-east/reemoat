import { demoRuntimes } from "./machine/demo";
import type { SessionDeps, SessionResponse, SessionSocket } from "./session/connection";
import type { SessionEvent, SessionSnapshot, StoredEvent } from "../wire";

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
  add({ type: "prompt", text: "Why does the check fail on a fresh clone?" });
  add(text("It reads a file the build has not written yet. I would like to run the build first."));
  const session = {
    id: "s_demo", agent: "claude", cwd: "/srv/reemoat", status: "blocked", title: "Failing check", agentSessionId: "a1", turn: 1, turnStartedAt: Date.now(), firstSeq: 1, lastSeq: 2, dropped: 0, exit: null,
    pendingPermissions: [{ permissionId: "p1", toolCallId: null, title: "Run the build", raisedAt: Date.now(), rawInput: { command: "pnpm build" }, content: null, options: [{ optionId: "y", name: "Allow", kind: "allow_once" }, { optionId: "n", name: "Deny", kind: "reject_once" }] }],
    pendingElicitations: [],
  } as unknown as SessionSnapshot;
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
      const since = Number(new URL(path, "http://demo").searchParams.get("since"));
      const made: SessionSocket = { onmessage: null, onclose: null, close: () => {} };
      socket = made;
      window.setTimeout(() => {
        send({ type: "hello", instanceId: "demo", session, firstSeq: 1, lastSeq: events.length, since, gap: false });
        send({ type: "events", events: events.filter((one) => one.seq > since) });
      });
      return made;
    },
    fetch: async (url, init) => {
      if (url === "/v1/tokens") return answer({ token: "demo", expiresAt: Date.now() + 3_600_000 });
      if (url.endsWith("/tickets")) return answer({ ticket: "demo" });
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
