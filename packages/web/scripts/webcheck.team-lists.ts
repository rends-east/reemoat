import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";
import type { Project } from "../src/team/types.js";

const { parts } = await import("../src/team/projects/folders.js");
const { shortWhen } = await import("../src/team/automation/words.js");
const { groupAutopilots } = await import("../src/team/automation/words.js");

process.stdout.write("\nprojects, automation and documents as lists\n");
{
  const folders = [
    { id: "b", parentId: null, name: "beta" },
    { id: "a", parentId: null, name: "Alpha" },
    { id: "in", parentId: "a", name: "Inside" },
  ] as never;
  const project = (id: string, name: string, folderId: string | null): Project => ({ id, name, folderId }) as Project;
  const projects = [project("1", "zulu", null), project("3", "deep", "in"), project("5", "kept", "a")];
  const drawn = parts(folders, projects);
  check("folders in tree order with their depth, then the projects in none", drawn.map((one) => [one.folder?.id ?? null, one.depth, one.projects.map((held) => held.id)]), [
    ["a", 0, ["5"]],
    ["in", 1, ["3"]],
    ["b", 0, []],
    [null, 0, ["1"]],
  ]);
  check("with no folder there is one part and nothing to head it", parts([], projects).map((one) => one.folder), [null]);
  check("with nothing at all there is no part", parts([], []).length, 0);

  const when = (triggerKinds: string[], schedules: { cron: string; timezone: string | null; enabled: boolean }[]): string => shortWhen({ triggerKinds, schedules } as never);
  check("what starts an autopilot, in a word or two", [
    when(["schedule"], [{ cron: "0 9 * * 1-5", timezone: null, enabled: true }]),
    when(["webhook"], []),
    when([], []),
    when(["schedule"], [{ cron: "0 9 * * 1-5", timezone: null, enabled: false }]),
  ], ["Weekdays at 09:00", "Webhook", "By hand", "On a schedule"]);
  const one = (id: string, status: string): never => ({ id, status, title: id, nextRunAt: null }) as never;
  check("active before paused, archived not listed", groupAutopilots([one("p", "paused"), one("x", "archived"), one("a", "active")]).map((group) => group.items.map((held) => held.id)), [["a"], ["p"]]);

  const page = stripComments(srcFile("team/projects/ProjectsPage.tsx"));
  check("the projects page draws no second heading and no form under the list", [page.includes('<Section title="Projects"'), page.includes("More options")], [false, false]);
  check("the new project dialog is the task sheet's", stripComments(srcFile("team/projects/NewProject.tsx")).includes("<Sheet"), true);
}
