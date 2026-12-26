import { check } from "./webcheck.env.js";
import { type SystemInfo } from "./webcheck.modules.js";

process.stdout.write("\nwhich harness can be pointed at which system\n");
{
  const { hostable } = await import("../src/agents.js");

  const system = (over: Partial<SystemInfo> = {}): SystemInfo => ({
    id: "moonshot",
    displayName: "Moonshot",
    apiType: "anthropic",
    routable: true,
    nativeHarness: "kimi",
    loginVia: "kimi",
    models: [{ id: "kimi-k2-thinking", name: "Kimi K2 Thinking" }],
    keySet: true,
    keyUpdatedAt: 1,
    ...over,
  });

  // The routing answers the pinned adapters gave; `daemoncheck` uses the same fixtures, so client and daemon agree.
  const claude = { providerId: "main", supported: ["anthropic", "bedrock", "vertex"] };
  const codex = { providerId: "custom-gateway", supported: ["openai"] };

  check("a native pairing needs no routing at all", hostable("kimi", system(), null), null);
  check("a routable one is allowed", hostable("claude", system(), claude), null);
  // Refusals are read on a phone: no wire vocabulary, and no slash, since a published id is always `<cli>/<model>`.
  const noJargon = (why: string | null): boolean =>
    why !== null &&
    !/\banthropic\b|\bopenai\b|\bapiType\b|\bprovider(Id)?\b|\bsupported\b/i.test(why) &&
    !/\bmodelId\b|\bmodelName\b|\bnativeHarness\b|\bpublished\b|\btable\b|\bsource\b|\//i.test(why);
  check("the vocabulary rule catches the sentence that really shipped", noJargon("Codex accepts openai systems, and Moonshot is anthropic."), false);
  check("and an id where a name goes, which no arm above it would see", noJargon("Kimi Code cannot run kimi-code/k3."), false);
  check("and a refusal that never came is not a well-written refusal", noJargon(null), false);
  check(
    "a protocol mismatch names the harness and the system, in words",
    [hostable("codex", system(), codex), noJargon(hostable("codex", system(), codex))],
    ["Codex cannot run Moonshot models.", true],
  );
  check(
    "a harness that answers nothing says what it does instead",
    [
      hostable("kimi", system({ nativeHarness: "claude" }), null),
      noJargon(hostable("kimi", system({ nativeHarness: "claude" }), null)),
    ],
    ["Kimi Code only runs its own models.", true],
  );
  check(
    "a system nothing can be pointed at names the CLI that reaches it",
    hostable("claude", system({ routable: false }), claude),
    "Only Kimi Code can run Moonshot models.",
  );
  check(
    "and a daemon too old to say is read the same way",
    hostable("claude", system({ routable: undefined }), claude),
    "Only Kimi Code can run Moonshot models.",
  );
  check(
    "with no CLI either, it says so rather than naming nobody",
    hostable("claude", system({ routable: false, nativeHarness: null }), claude),
    "Moonshot cannot be reached from this machine.",
  );

  check(
    "a harness that cannot be told which model to run is refused",
    hostable("claude", system(), { ...claude, pinsModel: false }),
    "Claude Code cannot run Moonshot models.",
  );
  check(
    "and it is the same sentence the protocol arm draws, because the remedy is",
    // The same harness on both sides, so only the arm that produced the sentence differs.
    hostable("claude", system(), { ...claude, pinsModel: false }) ===
      hostable("claude", system({ apiType: "openai" }), claude),
    true,
  );
  check("while a daemon too old to say is read as yes", hostable("claude", system(), claude), null);
  check("and so is one that says yes", hostable("claude", system(), { ...claude, pinsModel: true }), null);

  // A daemon with a gateway names protocols on both sides. A harness pointed at its spawn answers nothing about routing,
  // so what it is sent is empty in every field an older app reads, and that app refuses the row it cannot start.
  const atTheSpawn = { providerId: "", supported: [], pinsModel: true, hosts: ["anthropic-messages", "openai-responses", "openai-chat"] };
  const named = system({ protocols: ["anthropic-messages"] });
  check("a harness pointed at its spawn can run a system whose protocol it carries", hostable("opencode", named, atTheSpawn), null);
  check(
    "and is refused one it does not, in the sentence a mismatch always had",
    hostable("opencode", named, { ...atTheSpawn, hosts: ["openai-chat"] }),
    "Opencode cannot run Moonshot models.",
  );
  check(
    "the protocols outrank the older label and the pin, since the daemon that sent them weighed both",
    [
      hostable("claude", system({ apiType: "openai", protocols: ["anthropic-messages"] }), { ...claude, hosts: ["anthropic-messages"] }),
      hostable("claude", named, { ...claude, pinsModel: false, hosts: ["anthropic-messages"] }),
      hostable("claude", named, { ...claude, hosts: [] }),
    ],
    [null, null, "Claude Code cannot run Moonshot models."],
  );
  check(
    "an app reading an older daemon's system, or an older daemon's harness, falls back to the label",
    [
      hostable("opencode", system(), atTheSpawn),
      hostable("claude", named, claude),
      hostable("codex", named, codex),
    ],
    ["Opencode cannot run Moonshot models.", null, "Codex cannot run Moonshot models."],
  );
  check("a system nothing can be pointed at is still refused first", hostable("opencode", system({ routable: false, protocols: [] }), atTheSpawn), "Only Kimi Code can run Moonshot models.");
}
