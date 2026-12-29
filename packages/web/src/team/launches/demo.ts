import type { LaunchApi, LaunchCommand, TaskLaunches } from "./api";

const make = (): TaskLaunches => ({
  launches: [
    { id: "l_dev", machineId: "m_studio", machineName: "studio", runId: "r_demo", source: "config", repo: "app", name: "dev", label: "Dev server", url: "http://localhost:5173", state: "running", detail: "", excerpt: "VITE ready in 412 ms\n  Local: http://localhost:5173/", controllable: true, canControl: true, pending: null },
    { id: "l_docs", machineId: "m_studio", machineName: "studio", runId: "r_demo", source: "detected", repo: "app", name: "docs", label: "Docs preview with a very long name that has to wrap somewhere", url: "https://example.com/preview", state: "exited", detail: "exited with code 0", excerpt: "", controllable: true, canControl: true, pending: null },
  ],
  declared: [{ machineId: "m_studio", machineName: "studio", runId: "r_demo", online: true, canControl: true, items: [{ repo: "app", name: "dev", label: "Dev server", start: "pnpm dev --host", stop: "pnpm dev:stop" }, { repo: "app", name: "storybook", label: "Storybook", start: "pnpm storybook --port 6006", stop: "pnpm storybook:stop" }] }],
  pending: [],
  failed: [],
});

/** The stand-in's launches for a task: one running, one finished, one that can be started; a log answers at once. */
export function demoLaunches(): LaunchApi {
  let held = make();
  // The first restart of the dev server is refused as one whose file changed.
  let changed = true;
  const done = (action: LaunchCommand["action"], name: string, output?: string): LaunchCommand => ({ id: `c_${Math.random().toString(36).slice(2, 8)}`, action, status: "succeeded", error: "", machineId: "m_studio", repo: "app", name, ...(output !== undefined && { output }) });
  return {
    read: async (_w, taskId) => (taskId === "t_demo03" ? structuredClone(held) : { launches: [], declared: [], pending: [], failed: [] }),
    start: async (_w, _t, which) => {
      held = { ...held, launches: [...held.launches.filter((each) => each.name !== which.name), { id: `l_${which.name}`, machineId: "m_studio", machineName: "studio", runId: which.runId, source: "config", repo: which.repo, name: which.name, label: which.name === "dev" ? "Dev server" : "Storybook", url: "http://localhost:6006", state: "running", detail: "", excerpt: "", controllable: true, canControl: true, pending: null }], declared: [] };
      return done("start", which.name);
    },
    ask: async (_w, _t, id, action) => {
      const one = held.launches.find((each) => each.id === id);
      if (action === "stop" && one !== undefined) one.state = "stopped";
      if (action === "restart" && one?.name === "dev" && changed) {
        changed = false;
        return { ...done(action, one.name), status: "failed", code: "launch_changed" };
      }
      if (action === "restart" && one !== undefined) one.state = "running";
      return done(action, one?.name ?? "", action === "logs" ? "VITE v6 ready in 412 ms\n  Local:   http://localhost:5173/\n  press h + enter to show help\n[hmr] updated /src/App.tsx\n" : undefined);
    },
    command: async (_w, id) => ({ ...done("logs", "dev"), id }),
  };
}
