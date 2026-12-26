import type { SessionResponse } from "../session/connection";
import { demoSettings } from "./demoSettings";
import type { AgentAuthInfo, InstallChunk } from "../../wire";

const SLOTS: Record<string, string> = { claude: "ANTHROPIC_API_KEY", codex: "OPENAI_API_KEY", opencode: "OPENCODE_API_KEY" };
const NAMES: Record<string, string> = { claude: "Claude Code", codex: "Codex", opencode: "OpenCode" };
const INSTALL_MS = 4000;
const OTHERS = [
  { id: "copilot", name: "GitHub Copilot", install: "npm i -g @github/copilot", signIn: "run `copilot login`", proven: "handshake" },
  { id: "qwen", name: "Qwen Code", install: "npm i -g @qwen-code/qwen-code", signIn: "run `qwen` and use /auth, or set OPENAI_API_KEY", proven: "handshake" },
  { id: "traecli", name: "Trae CLI", install: "the vendor's installer, so that `traecli` is on PATH", signIn: "sign in from the `traecli` command itself", proven: "none" },
];

/** One machine's own board, for bringing its tasks. */
function demoBoardOf(path: string): SessionResponse | null {
  const answer = (body: unknown): SessionResponse => ({ status: 200, ok: true, json: async () => body, blob: async () => new Blob(["notes"]) });
  const task = (id: string, title: string, status: string, column: string, extra: object = {}): object => ({
    id, title, brief: `${title}. Written on the machine.`, status, column, labels: [], summary: null, summaryAt: null, files: [], ...extra,
  });
  if (path === "/tasks") {
    return answer({
      tasks: [
        task("task_1", "Tidy the release notes", "ready", "backlog", { labels: ["docs"] }),
        task("task_2", "Flaky upload test", "review", "review", { summary: "Fixed the race; please look.", summaryAt: Date.now() - 86_400_000, files: [{ id: "file_1", name: "log.txt", mime: "text/plain", bytes: 5 }] }),
        task("task_3", "Rename the settings page", "done", "done"),
      ],
      now: Date.now(),
      instanceId: "demo",
    });
  }
  if (/^\/tasks\/[^/]+\/comments$/.test(path)) return answer({ comments: [{ at: Date.now() - 80_000_000, author: "you", text: "Run it a hundred times." }], events: [] });
  if (/^\/tasks\/[^/]+\/files\//.test(path)) return answer({});
  return null;
}

/** The stand-in's daemons: a machine added here starts bare, the others have one runtime signed in and one not. */
export function demoRuntimes(): (url: string, init: { method: string; body?: string }) => SessionResponse | null {
  const machines = new Map<string, AgentAuthInfo[]>();
  const installs = new Map<string, { machine: string; agent: string; startedAt: number }>();
  const logins = new Map<string, { machine: string; agent: string; done: boolean }>();
  const startedAt = Date.now() - 3 * 3_600_000;
  const settings = demoSettings();

  const agentsOf = (machine: string): AgentAuthInfo[] => {
    let held = machines.get(machine);
    if (held === undefined) {
      const bare = machine.startsWith("m_demo");
      held = Object.keys(NAMES).map((id, at) => ({
        id: id as AgentAuthInfo["id"], displayName: NAMES[id]!, available: !bare && at < 2, hint: null, loggedIn: !bare && at === 0, installable: bare || at >= 2,
        login: { supported: true, needsInput: true, canSignOut: true }, credentials: [{ envName: SLOTS[id]!, set: false, updatedAt: null }],
      }));
      if (!bare) held.push({ id: "qwen" as AgentAuthInfo["id"], displayName: "Qwen Code", label: "Qwen Code", proven: "handshake", available: true, hint: null, loggedIn: null, installable: false, credentials: [] });
      // One past the built-in ones, which this build has only read about.
      if (!bare) held.push({ id: "pi" as AgentAuthInfo["id"], displayName: "Pi", label: "Pi", proven: "none", available: true, hint: null, loggedIn: null, installable: false, credentials: [] });
      machines.set(machine, held);
    }
    return held;
  };
  const change = (machine: string, id: string, patch: Partial<AgentAuthInfo>): void => {
    const found = agentsOf(machine).find((one) => one.id === id);
    if (found !== undefined) Object.assign(found, patch);
  };
  const chunk = (installId: string): InstallChunk => {
    const run = installs.get(installId)!;
    const done = Date.now() - run.startedAt >= INSTALL_MS;
    if (done) change(run.machine, run.agent, { available: true, installable: false });
    return {
      installId, agent: run.agent as InstallChunk["agent"], startedAt: run.startedAt, endedAt: done ? Date.now() : null, done, outcome: done ? "installed" : "running", exit: null,
      phase: done ? "done" : "download", detail: null, dropped: 0, cursor: 1, chunk: "", gap: false,
    };
  };
  const ok = (body: unknown): SessionResponse => ({ status: 200, ok: true, json: async () => body });

  return (url, init) => {
    const match = /\/machines\/([^/]+)\/live(\/[^?]*)/.exec(url);
    if (match === null) return null;
    const machine = decodeURIComponent(match[1]!);
    const path = match[2]!;
    const [, head = "", second = "", third = ""] = path.split("/");
    const other = demoBoardOf(path) ?? settings(machine, path, init);
    if (other !== null) return other;
    if (path === "/health") return ok({ version: "0.9.0", startedAt });
    if (path === "/agents") {
      const has = agentsOf(machine);
      return ok({ agents: has, others: OTHERS.filter((one) => !has.some((agent) => agent.id === one.id)) });
    }
    if (path === "/agents/capabilities") {
      const routed = (id: string): object | null => (id === "claude" ? { providerId: "custom", supported: ["anthropic"], hosts: ["anthropic"] } : id === "opencode" ? { providerId: "custom", supported: ["openai"], hosts: ["openai"] } : null);
      return ok({ agents: Object.fromEntries(agentsOf(machine).filter((one) => one.available).map((one) => [one.id, { models: [{ id: "default", name: "Default" }], routing: routed(one.id), cli: { version: "1.4.0", source: "path" }, error: null }])) });
    }
    if (head === "agent-install") {
      if (second === "runs") return installs.has(third) ? ok(chunk(third)) : null;
      if (second === "") {
        const live = [...installs].find(([, run]) => run.machine === machine && Date.now() - run.startedAt < INSTALL_MS);
        return ok({ supported: true, run: live === undefined ? null : chunk(live[0]) });
      }
      const installId = `i${installs.size + 1}`;
      installs.set(installId, { machine, agent: second, startedAt: Date.now() });
      return ok(chunk(installId));
    }
    if (head !== "agent-auth") return null;
    if (second === "") return ok({ os: "linux", loginSupported: true, agents: agentsOf(machine) });
    if (second === "login") {
      const run = logins.get(third);
      if (run === undefined) return null;
      if (path.endsWith("/input")) {
        run.done = true;
        change(run.machine, run.agent, { loggedIn: true });
      }
      const text = run.done ? "" : "Open https://example.com/device and enter the code DEMO-1234\n";
      return ok({ loginId: third, agent: run.agent, startedAt, done: run.done, exit: null, dropped: 0, cursor: 1, chunk: text, gap: false, cancelled: true });
    }
    if (third === "login") {
      const loginId = `l${logins.size + 1}`;
      logins.set(loginId, { machine, agent: second, done: false });
      return ok({ loginId, agent: second, startedAt, done: false, exit: null, dropped: 0, cursor: 0 });
    }
    if (third === "logout") change(machine, second, { loggedIn: false });
    else if (third === "" && init.method === "PUT") change(machine, second, { loggedIn: true, credentials: [{ envName: SLOTS[second]!, set: true, updatedAt: Date.now() }] });
    else if (init.method === "DELETE") change(machine, second, { credentials: [{ envName: SLOTS[second]!, set: false, updatedAt: null }] });
    return ok({});
  };
}
