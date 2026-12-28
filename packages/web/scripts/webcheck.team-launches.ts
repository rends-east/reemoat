import { check } from "./webcheck.env.js";
import { srcFile } from "./webcheck.source.js";

const { anything, commandWords, onlyThere, openable, startable, stateWords } = await import("../src/team/launches/model.js");
const { launchChanged, onLaunchChanged } = await import("../src/team/launches/changes.js");

process.stdout.write("\nthe team page: launches of a task\n");
{
  const launch = { id: "a", machineId: "m", machineName: "mac", runId: "r", source: "config" as const, repo: "", name: "web", label: "Web", url: "http://localhost:41000", state: "running" as const, detail: "", excerpt: "", controllable: true, canControl: true, pending: null };
  check("a state is said in words with the machine's name", [stateWords(launch), stateWords({ state: "exited", machineName: "mac", detail: "exited with code 3" })], ["Running on mac", "Ended by itself on mac: exited with code 3"]);
  check("only a web address of a live one is offered to open", [openable(launch), openable({ url: "javascript:alert(1)", state: "running" }), openable({ url: "", state: "running" }), openable({ url: launch.url, state: "stopped" })], [launch.url, null, null, null]);
  check("an address of this computer alone is told apart", ["http://localhost:1", "http://127.0.0.1:1", "http://[::1]:1", "http://mac.local:1", "https://localhost.example.com"].map(onlyThere), [true, true, true, false, false]);
  const declared = { machineId: "m", machineName: "mac", runId: "r", online: true, canControl: true, items: [{ repo: "", name: "web", label: "Web", start: "npm start" }, { repo: "", name: "api", label: "api", start: "make" }] };
  const read = { launches: [launch], declared: [declared], pending: [], failed: [] };
  check("what runs already is not offered to be started again", startable(read).map((one) => one.name), ["api"]);
  check("a stopped one is, unless its own row restarts it", [false, true].map((may) => startable({ ...read, launches: [{ ...launch, state: "stopped", canControl: may, controllable: may }] }).map((one) => one.name)), [["web", "api"], ["api"]]);
  check("with nothing there is no section", anything({ launches: [], declared: [], pending: [], failed: [] }), false);
  const command = { id: "c", action: "stop" as const, status: "pending" as const, error: "", machineId: "m", repo: "", name: "web" };
  check("a command is said in words", [commandWords(command), commandWords({ ...command, status: "expired" }), commandWords({ ...command, status: "failed", error: "it is already stopped" })], ["Stopping web…", "The machine did not answer when asked to stop web.", "Could not stop web: it is already stopped"]);
  const told: string[] = [];
  const off = onLaunchChanged((task) => void told.push(task));
  launchChanged("t1");
  off();
  launchChanged("t2");
  check("the feed's word reaches whoever shows the task, until it leaves", told, ["t1"]);
  const section = srcFile("team/launches/LaunchesSection.tsx");
  check("the command and whose machine are shown before a start", [section.includes("{starting.start}"), section.includes("ownerWords(")], [true, true]);
  check("an opened address gets no hold on this page", [section.includes("href={url} external"), srcFile("../../ui/src/Button.tsx").includes('rel: "noreferrer noopener"')], [true, true]);
  check("the task page places the section and the feed tells it", [srcFile("team/task/TaskPage.tsx").includes("<TaskPanel") && srcFile("team/task/Panel.tsx").includes("<LaunchesSection"), srcFile("team/store.ts").includes("launchChanged(event.data.taskId)")], [true, true]);
}
