import { check } from "./webcheck.env.js";
import type { Project } from "../src/team/types.js";

const { shelve, flat, deleteWords, readShut, writeShut } = await import("../src/team/projects/folders.js");
const { mayStop } = await import("../src/team/roles.js");
const { applyEvent: apply } = await import("../src/team/apply.js");

process.stdout.write("\nthe team page: project folders, and who may stop a run\n");
{
  const folders = [
    { id: "b", parentId: null, name: "beta" },
    { id: "a", parentId: null, name: "Alpha" },
    { id: "in", parentId: "a", name: "Inside" },
  ];
  const project = (id: string, name: string, folderId: string | null): Project => ({ id, name, folderId }) as Project;
  const projects = [project("1", "zulu", null), project("2", "Yankee", null), project("3", "deep", "in"), project("4", "lost", "gone"), project("5", "kept", "a")];
  const shelf = shelve(folders, projects);
  check("folders and projects in name order", [shelf.folders.map((one) => one.folder.id), shelf.projects.map((one) => one.id)], [["a", "b"], ["4", "2", "1"]]);
  check("nested as deep as they are", shelf.folders[0]!.folders.map((one) => one.projects.map((held) => held.id)), [["3"]]);
  check("a folder is not moved inside itself", flat(folders, "a").map((one) => one.folder.id), ["b"]);
  check("delete says what moves up", deleteWords(folders, projects, folders[1]!), "1 folder and 1 project move up to the top of the list. No project is deleted.");
  check("and to where", deleteWords(folders, projects, folders[2]!), "1 project moves up to “Alpha”. No project is deleted.");
  const held = new Map<string, string>();
  const storage = { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value) };
  writeShut(storage, "w", ["a"]);
  check("closed folders are remembered by workspace", [readShut(storage, "w"), readShut(storage, "other"), readShut(null, "w")], [["a"], [], []]);
  const told = apply({ folders } as never, { seq: 1, kind: "folder.deleted", data: { id: "in" } });
  check("a folder gone leaves the list", told.patch.folders?.map((one) => one.id), ["b", "a"]);

  const run = { startedBy: "ann" };
  const agent = { owner: { id: "olga" } };
  check("who stops a run", [mayStop("member", "ann", run, agent), mayStop("member", "olga", run, agent), mayStop("admin", "x", run, agent), mayStop("member", "bob", run, agent), mayStop("guest", "ann", run, agent)], [true, true, true, false, false]);
}
