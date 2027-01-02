import { check } from "./webcheck.env.js";
import { srcFile, stripComments } from "./webcheck.source.js";
const { idleText, usedBy, providerStanding, removable, parseSource, manifestUrl } = await import("../src/team/machine/settings.js");
const { demoRuntimes } = await import("../src/team/machine/demo.js");
const { demoPolicy } = await import("../src/team/machine/policy.js");
const { isCommand, runtimeName } = await import("../src/team/machine/model.js");
const { signOutSentence } = await import("../src/ui/agentCard.js");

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
