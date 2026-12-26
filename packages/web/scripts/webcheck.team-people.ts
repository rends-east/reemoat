import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { listedAgents, runtimeOf, stateOf, whoWords } = await import("../src/team/people/agentRows.js");
const { droppedColumns, visibleColumns } = await import("../src/ui/kit/tableModel.js");
const { membersWords } = await import("../src/team/squads/Squads.js");

process.stdout.write("\nthe team section: agents, members, squads\n");
{
  const base = { archived: false, online: true, busy: false, load: "idle" as const };
  check("an agent is working, idle, offline or archived, in that precedence of offline over work", [stateOf({ ...base, busy: true }), stateOf(base), stateOf({ ...base, online: false, busy: true }), stateOf({ ...base, archived: true })], ["working", "idle", "offline", "archived"]);
  check("a load of working counts as working", stateOf({ ...base, load: "working" }), "working");
  const everyone = { mode: "public_to" as const, targets: [{ type: "workspace" as const }] };
  check("who may start it, in a few words, and nothing where the list says nothing", [whoWords(undefined), whoWords({ mode: "private" }), whoWords(everyone), whoWords({ mode: "public_to", targets: [{ type: "member", id: "a" }] }), whoWords({ mode: "public_to", targets: [{ type: "member", id: "a" }, { type: "member", id: "b" }] })], [null, "Only its owner", "Everyone", "Its owner and 1 other", "Its owner and 2 others"]);
  check("a runtime is named by its machine, else by its id, else not at all", [runtimeOf({ harness: "claude", machineId: "m" }, [{ id: "m", harnesses: [{ id: "claude", name: "Claude Code" }] }]), runtimeOf({ harness: "x", machineId: "m" }, []), runtimeOf({ harness: "", machineId: "m" }, [])], [{ id: "claude", name: "Claude Code" }, { id: "x", name: "x" }, null]);
  const one = { id: "a" }, two = { id: "b" };
  const rows = listedAgents("mine", "mine", [one, two] as never, [{ id: "z" }] as never, (agent) => agent.id === "b");
  check("Mine narrows the live ones, Archived lists every archived one, All the live ones", [rows.map((r) => r.id), listedAgents("archived", "all", [one] as never, [{ id: "z" }, { id: "y" }] as never, () => false).length, listedAgents("all", "all", [one, two] as never, [], () => false).length], [["b"], 2, 2]);
  check("Mine then Archived narrows the archived ones too", listedAgents("archived", "mine", [] as never, [{ id: "y" }, { id: "b" }] as never, (agent) => agent.id === "b").map((r) => r.id), ["b"]);
  const cols = [{ id: "a" }, { id: "b", width: "6rem", hideBelow: "md" as const }, { id: "c", width: "6rem" }, { id: "d", width: "6rem", hideBelow: "sm" as const }];
  const at = (width: number, phone: boolean): string[] => droppedColumns(cols, visibleColumns(cols, width, false), phone);
  check("the first cell is told which columns are not drawn: by width, by room, and on a phone every droppable one", [at(1000, false), at(600, false), at(300, true)], [[], ["b"], ["b", "d"]]);
  check("a squad counts its members", [membersWords(1), membersWords(3)], ["1 member", "3 members"]);
  const team = stripComments(srcFile("team/people/TeamPage.tsx"));
  check("the team page no longer draws the machines", [team.includes("Machines"), srcFile("team/people/Machines.tsx").includes("export function Machines()")], [false, false]);
  const agents = stripComments(srcFile("team/people/Agents.tsx"));
  check("agents are a wide Table whose rows carry the agent's own acts", [agents.includes("<PageBody wide>"), agents.includes("<Table"), agents.includes("ArchiveDialog"), agents.includes('"Assign work"')], [true, true, true, true]);
  const panel = stripComments(srcFile("team/shell/SidePanel.tsx"));
  check("the panel draws no empty attention or working lines", [panel.includes("Nobody is waiting"), panel.includes("Nobody is working")], [false, false]);
}
