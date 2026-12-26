import { readFileSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { stripComments } from "./webcheck.source.js";

process.stdout.write("\nwhich tile the new-session strip may draw as chosen\n");
{
  const { startsBare } = await import("../src/ui/agentCard.js");
  const { AGENT_IDS } = await import("../src/wire.js");

  check(
    "exactly one harness this product ships is not a starting point on its own",
    AGENT_IDS.filter((id: string) => !startsBare({ id })),
    ["opencode"],
  );
  check(
    "and every other one is",
    AGENT_IDS.filter((id: string) => startsBare({ id })).length,
    AGENT_IDS.length - 1,
  );
  // A plugin-added harness is never a starting point, since its model cannot be known (Q3.522); driven with the stale field to prove it is unread.
  check(
    "a harness a plugin added is never a starting point on its own",
    [
      startsBare({ id: "acme:gemini" } as { id: string }),
      startsBare({ id: "acme:gemini", standalone: true } as unknown as { id: string }),
      startsBare({ id: "acme:gemini", standalone: false } as unknown as { id: string }),
    ],
    [false, false, false],
  );
  check(
    "and a built-in still answers from this product's own list",
    [startsBare({ id: "opencode" }), startsBare({ id: "claude" })],
    [false, true],
  );
  check(
    "and it consults nothing a manifest could have said",
    /standalone/.test(
      stripComments(readFileSync(new URL("../src/ui/agentCard.ts", import.meta.url), "utf8")),
    ),
    false,
  );

  const { offersTile, agentStance: stanceOf } = await import("../src/ui/agentCard.js");
  check(
    "three states of six keep an agent out of the picker, and they are the ones that cannot start",
    (["not_installed", "start_refused", "no_login", "signed_in", "signed_out", "unchecked"] as const).map(
      (one) => [one, offersTile(one)],
    ),
    [
      ["not_installed", false],
      ["start_refused", false],
      ["no_login", true],
      ["signed_in", true],
      ["signed_out", false],
      ["unchecked", true],
    ],
  );
  // Read off source: a never arm leaves nothing at runtime to observe.
  check(
    "and it decides every state rather than defaulting to a tile",
    /export function offersTile\(stance: AgentStance\): boolean \{\s*switch \(stance\)/.test(
      readFileSync(new URL("../src/ui/agentCard.ts", import.meta.url), "utf8"),
    ),
    true,
  );
  check(
    "a harness a plugin added is an agent with nothing to sign in to, not one nobody could ask",
    [stanceOf(true, null, "no_flow"), stanceOf(true, null, undefined)],
    ["no_login", "unchecked"],
  );
  check("and it gets a tile", offersTile(stanceOf(true, null, "no_flow")), true);
  check(
    "and the two rules do not stand in for each other",
    [
      startsBare({ id: "opencode" }) && offersTile(stanceOf(true, null, "no_flow")),
      startsBare({ id: "claude" }) && offersTile(stanceOf(true, false)),
    ],
    [false, false],
  );

  {
    const { harnessSubline } = await import("../src/agents.js");
    const { MAX_HARNESS_NAME_CHARS } = await import("../src/ui/agentCard.js");
    const systems = [
      { id: "anthropic", displayName: "Anthropic", nativeHarness: "claude" },
      { id: "openai", displayName: "OpenAI", nativeHarness: "codex" },
      { id: "openrouter", displayName: "OpenRouter", nativeHarness: "opencode" },
      { id: "zen", displayName: "OpenCode Zen", nativeHarness: "opencode" },
    ] as never;
    check(
      "a harness's line is the system that serves it",
      ["claude", "codex", "kimi"].map((one) => harnessSubline(one, systems)),
      ["Anthropic", "OpenAI", ""],
    );
    check(
      "and a harness with two of them takes the daemon's own order, every time",
      [harnessSubline("opencode", systems), harnessSubline("opencode", systems)],
      ["OpenRouter", "OpenRouter"],
    );
    check("and nothing is invented for a harness no system claims", harnessSubline("claude", [] as never), "");
    check(
      "while a harness a plugin added says where it came from",
      harnessSubline("acme:gemini", systems, { pluginName: "Acme Tools" }),
      "from Acme Tools",
    );
    check(
      "and a vendor still wins over that, where there is one",
      harnessSubline("claude", systems, { pluginName: "Acme Tools" }),
      "Anthropic",
    );
    check(
      "and the plugin's name is bounded the same way a harness's is",
      harnessSubline("acme:gemini", [] as never, { pluginName: "P".repeat(200) }).length,
      "from ".length + MAX_HARNESS_NAME_CHARS,
    );
  }
  {
    const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
    const edge = css.slice(css.indexOf(".edge-fade {"), css.indexOf(".edge-fade.is-cut"));
    const cut = css.slice(css.indexOf(".edge-fade.is-cut"));
    check(
      "the edge fade has both endpoints and comes in faster than it goes",
      [
        edge.length > 0 && edge.includes("opacity: 0;"),
        cut.slice(0, 120).includes("opacity: 1;"),
        cut.slice(0, 120).includes("transition-duration: 100ms;"),
        edge.includes("transition: opacity 500ms"),
      ],
      [true, true, true, true],
    );
  }
  // Fades on opacity: the app-wide standard scrollbar properties override every webkit pseudo-element, and scrollbar colour does not interpolate.
  {
    const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
    const box = css.slice(css.indexOf(".fade-scrollbar {"), css.indexOf(".fade-thumb {"));
    const bar = css.slice(css.indexOf(".fade-thumb {"), css.indexOf("}", css.indexOf(".fade-thumb.is-scrolling")));
    check(
      "the browser's bar is hidden and the app's own fades on opacity alone",
      [
        /scrollbar-width: none/.test(box),
        /::-webkit-scrollbar \{\n  display: none;/.test(box),
        /transition: opacity \d+ms/.test(bar),
        /(width|height|scrollbar-width):/.test(bar),
        /transition-duration: 0\.01ms !important/.test(css),
      ],
      [true, true, true, false, true],
    );
    check(
      "and it has two values to fade between: nothing at rest, the edge while moving",
      [/^\s*opacity: 0;$/m.test(bar), /is-scrolling \{\n  opacity: 1;/.test(css)],
      [true, true],
    );
    const held = /transition: opacity (\d+)ms/.exec(bar)?.[1] ?? "";
    const shown = /transition-duration: (\d+)ms/.exec(bar)?.[1] ?? "";
    check(
      "and it appears faster than it goes",
      [held.length > 0, shown.length > 0, Number(shown) < Number(held)],
      [true, true, true],
    );
  }

}
