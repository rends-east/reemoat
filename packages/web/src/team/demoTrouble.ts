import type { Agent, Comment, HistoryEvent, Machine, Run } from "./types";

export const TROUBLE = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("trouble");

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const GB = 1024 ** 3;

export function seedTrouble({ agents, machines, runs, comments, history, at, taskId }: {
  agents: Agent[];
  machines: Machine[];
  runs: Run[];
  comments: Comment[];
  history: (HistoryEvent & { taskId: string })[];
  at: number;
  taskId: (n: number) => string;
}): void {
  const like = agents.find((one) => one.id === "g_builder");
  const studio = machines.find((one) => one.id === "m_studio");
  const fail = runs.find((one) => one.id === "r_fail3");
  const said = comments.find((one) => one.id === "c_s");
  if (like === undefined || studio === undefined || fail === undefined || said === undefined) return;

  const gone = at - 20 * MINUTE;
  studio.disk = { free: 1.2 * GB, total: 460 * GB, held: true };
  machines.push({ ...studio, id: "m_mac", name: "mac", online: false, offlineSince: gone, disk: { free: 42 * GB, total: 460 * GB, held: false } });

  const agent = (id: string, name: string, extra: Partial<Agent>): void => void agents.push({ ...like, id, name, description: "", avatar: undefined, busy: false, load: "idle", ...extra });
  agent("g_max", "Max", { machineId: "m_mac", online: false, busy: true, load: "working", offlineSince: gone, givesUpAt: gone + 3 * HOUR });
  agent("g_quota", "Quill", { held: { code: "provider_quota", until: at + 2 * HOUR }, waitLimit: true, load: "queued" });
  agent("g_signer", "Sol", { held: { code: "provider_auth", until: at + HOUR }, load: "queued" });
  agent("g_removed", "Pepper", { online: false, whyNot: "machine_removed", may: { edit: true, access: true, secrets: true, words: true, start: false } });
  machines.push({ ...studio, id: "m_kim", name: "kim-tower", mine: false, usable: false, ownerName: "Kim", disk: null, access: undefined });
  agent("g_closed", "Kite", { machineId: "m_kim", cwd: null, ownFolder: true, online: false, whyNot: "machine_closed", ready: { state: "no", reason: "machine_access_denied" }, may: { edit: true, access: true, secrets: true, words: true, start: false } });
  const courier = agents.find((one) => one.id === "g_courier");
  if (courier !== undefined) courier.whyNot = "not_admitted";

  const run = (id: string, n: number, agentId: string, status: Run["status"], ago: number, extra: Partial<Run> = {}): void => {
    const started = status === "queued" ? null : at - ago;
    runs.push({
      ...fail, id, taskId: taskId(n), agentId, machineId: agentId === "g_max" ? "m_mac" : "m_studio", status, error: null, text: null, usage: null, cause: "assign",
      queuedAt: at - ago, startedAt: started, finishedAt: status === "cancelled" ? at - ago + MINUTE : null, sessionId: started === null ? null : `s_demo${id}`, ...extra,
    });
  };
  run("r_away", 8, "g_max", "running", 26 * MINUTE);
  run("r_quota", 12, "g_quota", "queued", 12 * MINUTE);
  run("r_signer", 13, "g_signer", "queued", 8 * MINUTE);
  run("r_drop", 3, "g_removed", "cancelled", 30 * MINUTE, { error: { code: "machine_removed", message: "" } });

  const cut = (id: string, code: string, message: string, ago: number): void =>
    run(id, 11, "g_max", "failed", ago, { error: { code, message }, finishedAt: at - ago + MINUTE });
  const next = (id: string, of: string, ago: number): void => run(id, 11, "g_max", "succeeded", ago, { cause: "retry", retryOf: of, finishedAt: at - ago + MINUTE });
  cut("r_cut1", "daemon_shutdown", "the daemon was shutting down", 6 * HOUR);
  next("r_cut2", "r_cut1", 5.9 * HOUR);
  cut("r_cut3", "machine_lost", "the machine stopped holding this run", 5 * HOUR);
  next("r_cut4", "r_cut3", 4.9 * HOUR);
  cut("r_cut5", "provider_network", "fetch failed", 4 * HOUR);
  next("r_cut6", "r_cut5", 3.9 * HOUR);
  cut("r_cut7", "daemon_shutdown", "the daemon was shutting down", 3 * HOUR);

  comments.push(
    { ...said, id: "c_nostart", taskId: taskId(3), parentId: null, createdAt: at - 25 * MINUTE, system: { code: "not_started", detail: { code: null, message: null, reason: "invocation_not_allowed" } } },
    { ...said, id: "c_dropped", taskId: taskId(3), parentId: null, createdAt: at - 29 * MINUTE, system: { code: "run_dropped", runId: "r_drop", detail: { code: null, message: null, reason: "machine_removed" } } },
  );
  history.push({ type: "event", id: "h_skip", taskId: taskId(8), at: at - 27 * MINUTE, kind: "step_skipped", actor: { type: "person", id: "Mira" }, data: { status: "in_review", reason: "mover_cannot_start", agentId: "g_courier" } });
}
