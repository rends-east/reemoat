import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";

const { targetOf, mapping, commentOf, boardOf, bring, HEADING } = await import("../src/team/machine/bring.js");
const { idleText, usedBy, providerStanding, removable, parseSource, manifestUrl } = await import("../src/team/machine/settings.js");
const { demoRuntimes } = await import("../src/team/machine/demo.js");
const { demoPolicy } = await import("../src/team/machine/policy.js");
const { isCommand, runtimeName } = await import("../src/team/machine/model.js");
const { signOutSentence } = await import("../src/ui/agentCard.js");

process.stdout.write("\nthe team page: tasks brought from a machine's board\n");
{
  const board = boardOf("version: 1\ncolumns:\n  - { id: ideas, title: Ideas }\n  - { id: build, title: Build, run: {}, next: look }\n  - { id: look, title: Look, holder: you }\n  - { id: parked, title: Parked }\n  - { id: done, title: Done, final: true }\n");
  check("a board is read", board !== null, true);
  const at = (column: string) => targetOf({ status: "review", column }, board);
  check("a status by the column's meaning", ["ideas", "build", "look", "parked", "done"].map(at), ["backlog", "in_progress", "in_review", "todo", "done"]);
  check("without a board, by the task's own", ["ready", "running", "needs_you", "review", "done"].map((status) => targetOf({ status: status as never }, null)), ["backlog", "in_progress", "in_review", "in_review", "done"]);
  check("the dialog counts by column", mapping([{ status: "ready" }, { status: "ready" }] as never, null), [{ column: "ready", status: "backlog", count: 2 }]);
  const text = commentOf({ summary: "Did it.", summaryAt: Date.UTC(2026, 0, 5, 12) }, [{ at: Date.UTC(2026, 0, 6, 12), author: "you", text: "Thanks" }])!;
  check("summary and comments in one, dates in words", [text.startsWith(HEADING), text.includes("January 5, 2026"), text.includes("You, ")], [true, true, true]);
  check("nothing said, no comment", commentOf({ summary: null, summaryAt: null }, []), null);

  const made: { description: string; id: string; agentId: null; key: string }[] = [];
  const posted: string[] = [];
  const sent: unknown[] = [];
  let uploads = 0;
  const attached: string[][] = [];
  const server = {
    labels: async () => [],
    createLabel: async (_w: string, name: string) => ({ id: `l_${name}` }),
    uploadFile: async () => ({ id: `f_${(uploads += 1)}` }),
    attachFiles: async (_w: string, _t: string, ids: string[]) => (attached.push(ids), []),
    createTask: async (_w: string, input: { description: string }, key: string) => {
      sent.push([input, key]);
      const held = made.find((one) => one.key === key);
      if (held !== undefined) return { ...held, replayed: true as const };
      made.push({ description: input.description, id: `n${made.length}`, agentId: null, key });
      return made.at(-1)!;
    },
    patchTask: async () => made.at(-1)!,
    timeline: async () => ({ entries: posted.map((said) => ({ type: "comment", comment: { text: said } })) }),
    comment: async (_w: string, _t: string, input: { text: string }) => (posted.push(input.text), {}),
  };
  const tasks = [{ id: "t1", title: "One", brief: "b", status: "ready", summary: "s", summaryAt: 1, labels: ["docs"], files: [{ id: "x", name: "big", mime: null, bytes: 2 ** 30 }, { id: "y", name: "log", mime: null, bytes: 3 }] }];
  const run = () => bring({ server: server as never, machine: { comments: async () => [], file: async () => new Blob([]) }, machineId: "m", workspace: "w", projectId: null, tasks: tasks as never, board: null, words: (cause) => String(cause), progress: () => {} });
  const first = await run();
  check("it comes, and what could not is said", [first.came, first.there, first.failed.length, first.failed[0]?.why.includes("100 MB")], [1, 0, 1, true]);
  const [input, key] = sent[0] as [Record<string, unknown>, string];
  check("nobody is assigned, nothing starts, the key names it", [input["start"], input["agentId"], key, input["labelIds"]], [false, undefined, "board:m:t1", ["l_docs"]]);
  const again = await run();
  check("a second press makes nothing twice, and uploads nothing", [again.came, again.there, made.length, posted.length, uploads], [0, 1, 1, 1, 1]);
  check("files are attached to the task made", attached, [["f_1"]]);
  check("the description is the task's words alone", made[0]?.description, "b");
  check("nothing on the machine is written", /createTask\(|changeTask|moveTask|deleteTask|addTaskComment/.test(stripComments(srcFile("team/machine/ImportBoard.tsx"))), false);
}


process.stdout.write("\nthe team page: a machine's settings in words\n");
{
  check("idle time as a choice, or as itself", [idleText(0), idleText(60), idleText(90), idleText(2880)], ["Never", "1 hour", "90 minutes", "2 days"]);
  const system = { id: "s", displayName: "S", apiType: "openai", routable: true, protocols: ["openai"], nativeHarness: null, loginVia: null, models: [], keySet: false, keyUpdatedAt: null };
  const runtimes = [{ id: "a", name: "A" }, { id: "b", name: "B" }];
  const routing = (host: string) => ({ models: [], error: null, routing: { providerId: "p", supported: [host], hosts: [host] } });
  check("a provider is used by the runtimes that speak its protocol", usedBy(system as never, runtimes, { a: routing("openai"), b: routing("anthropic") }), ["A"]);
  check("its standing", [providerStanding(system), providerStanding({ ...system, keySet: true }), providerStanding({ ...system, signIn: null }), providerStanding({ ...system, signIn: { account: "me", at: 0 } })], ["No key", "Key saved", "Not signed in", "Signed in as me"]);
  check("a key covered by a runtime's own is not removed here", [removable({ ...system, keySet: true, loginVia: "claude" as never }), removable({ ...system, keySet: true, keyUpdatedAt: 1 })], [false, true]);
  const sha = "a".repeat(40);
  check("a plugin's source is a whole commit", [parseSource(`o/n@${sha}`), parseSource(`https://github.com/o/n/commit/${sha}`)], Array(2).fill({ kind: "github", repo: "o/n", commit: sha }));
  check("a tag or a short one is refused", [typeof parseSource("o/n@v1"), typeof parseSource("o/n@abc123"), typeof parseSource(`https://elsewhere.example/o/n@${sha}`)], ["string", "string", "string"]);
  check("its manifest is read at that commit", manifestUrl({ kind: "github", repo: "o/n", commit: sha }), `https://raw.githubusercontent.com/o/n/${sha}/plugin.json`);
}

process.stdout.write("\nthe team page: a machine's settings over the stand-in\n");
{
  const daemon = demoRuntimes();
  const ask = async (method: string, path: string, body?: unknown) => daemon(`/team/v1/machines/m_1/live${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })!.json() as Promise<any>;
  await ask("PUT", "/systems/anthropic", { token: "k" });
  const systems = (await ask("GET", "/systems")).systems as { id: string; keySet: boolean }[];
  check("a key is set and never answered", [systems.find((one) => one.id === "anthropic")?.keySet, JSON.stringify(systems).includes('"k"')], [true, false]);
  await ask("PATCH", "/settings", { runCommands: false });
  check("a switch is kept", (await ask("GET", "/settings")).settings.runCommands, false);
  const policy = demoPolicy();
  await policy.save("m_1", { isolated: true });
  check("the machine is handed the switches it is to enforce", (await policy.delivery("m_1")).policy?.isolated, true);
}

process.stdout.write("\nthe team page: a machine's settings are asked for when opened\n");
{
  const page = stripComments(srcFile("team/machine/MachinePage.tsx"));
  const eager = ["Providers", "Plugins", "Behaviour", "ThisMachine"].filter((one) => new RegExp(`^import (?!type)[^;]*/${one}"`, "m").test(page));
  check("no part is imported where the page is drawn", eager, []);
  check("a part draws nothing until opened", stripComments(srcFile("team/machine/Part.tsx")).includes("{open && "), true);
  const parts = ["Providers", "Plugins", "Behaviour", "ThisMachine"].map((one) => stripComments(srcFile(`team/machine/${one}.tsx`))).join("");
  check("nothing of the app's own store is pulled in", /from "(\.\.\/)+(ui\/settings\/|store"|machine")/.test(parts), false);
  const plugins = stripComments(srcFile("team/machine/Plugins.tsx"));
  check("an address is installed with the consent shown, or with none", plugins.includes("installPluginFromSource(wanted.source, shown ?? NOTHING"), true);
}

process.stdout.write("\nthe team page: agents a machine has not got\n");
{
  const daemon = demoRuntimes();
  const listed = (await daemon("/team/v1/machines/m_1/live/agents", { method: "GET" })!.json()) as { agents: { id: string }[]; others: { id: string }[] };
  check("the stand-in names those it has not, and none it has", [listed.others.length > 0, listed.others.some((one) => listed.agents.some((has) => has.id === one.id))], [true, false]);
  check("a command is copied, a sentence is not", [isCommand("npm i -g x"), isCommand('pip install "a[b]"'), isCommand("the vendor's installer, so that `x` is on PATH"), isCommand("set X and restart")], [true, true, false, false]);
  check("a runtime is named by its machine, a built-in one without any", [runtimeName("qwen", [{ harnesses: [{ id: "qwen", name: "Qwen Code" }] }]), runtimeName("claude", [])], ["Qwen Code", "Claude Code"]);
  check("signing out names it too", signOutSentence("qwen", 0, "Qwen Code").startsWith("Qwen Code "), true);
  const runtimes = stripComments(srcFile("team/machine/Runtimes.tsx"));
  check("nothing is drawn for an older daemon or an empty list", [runtimes.includes("others ?? []"), runtimes.includes("others.length > 0 && <Others")], [true, true]);
}
