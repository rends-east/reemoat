import { readFileSync } from "node:fs";
import { check } from "./webcheck.env.js";
import { stripComments } from "./webcheck.source.js";

process.stdout.write("\nthe order and the hidden set a machine remembers for its strip\n");
{

  const { startableHere } = await import("../src/agents.js");

  const info = (id: string, available: boolean, loggedIn: boolean | null): unknown => ({
    id,
    available,
    loggedIn,
    version: null,
    path: null,
  });
  const machine = [
    info("claude", true, true),
    info("codex", true, false),
    info("kimi", false, null),
    info("opencode", true, true),
  ] as never;
  const built = [
    { id: "ca_ok", name: "on claude", harness: "claude", system: "moonshot", model: "m", createdAt: 0 },
    { id: "ca_dead", name: "on kimi", harness: "kimi", system: "moonshot", model: "m", createdAt: 0 },
  ] as never;
  check(
    "a harness is startable only where it is installed, signed in and a whole answer by itself",
    [
      startableHere({ kind: "harness", id: "claude" }, machine, built),
      startableHere({ kind: "harness", id: "codex" }, machine, built),
      startableHere({ kind: "harness", id: "kimi" }, machine, built),
      startableHere({ kind: "harness", id: "opencode" }, machine, built),
      startableHere({ kind: "harness", id: "nobody" }, machine, built),
    ],
    [true, false, false, false, false],
  );
  check(
    "and a preset is weighed through its harness rather than only by existing",
    [
      startableHere({ kind: "custom", id: "ca_ok" }, machine, built),
      startableHere({ kind: "custom", id: "ca_dead" }, machine, built),
      startableHere({ kind: "custom", id: "ca_gone" }, machine, built),
    ],
    [true, false, false],
  );
  check(
    "and an assembled agent on a signed-out harness still starts",
    startableHere({ kind: "custom", id: "ca_so" }, machine, [
      { id: "ca_so", name: "on codex", harness: "codex", system: "openai", model: "m", createdAt: 0 },
    ] as never),
    true,
  );
  const refused = (id: string, routed: boolean): unknown => ({
    id,
    available: true,
    loggedIn: null,
    login: { supported: false, blocked: "no_flow", needsInput: false, canSignOut: false },
    lastStartRefusal: { at: 1, routed, message: "it said no" },
  });
  const plugged = [
    refused("byo:gemini", false),
    refused("byo:routed", true),
    { id: "byo:fine", available: true, loggedIn: null, login: { supported: false, blocked: "no_flow", needsInput: false, canSignOut: false } },
    { id: "claude", available: true, loggedIn: true },
    { ...(refused("codex", false) as object), loggedIn: true },
  ] as never;
  const onThem = [
    { id: "ca_bare", name: "on gemini", harness: "byo:gemini", system: "anthropic", model: "m", createdAt: 0 },
    { id: "ca_routed", name: "on routed", harness: "byo:routed", system: "anthropic", model: "m", createdAt: 0 },
  ] as never;
  check(
    "a harness that refused to start has no tile, however it was configured",
    [
      startableHere({ kind: "harness", id: "claude" }, plugged, onThem),
      startableHere({ kind: "harness", id: "codex" }, plugged, onThem),
    ],
    [true, false],
  );
  check(
    "and one a plugin added has none in any state",
    [
      startableHere({ kind: "harness", id: "byo:fine" }, plugged, onThem),
      startableHere({ kind: "harness", id: "byo:gemini" }, plugged, onThem),
    ],
    [false, false],
  );
  check(
    "while a preset is only condemned by a refusal that routing did not save",
    [
      startableHere({ kind: "custom", id: "ca_bare" }, plugged, onThem),
      startableHere({ kind: "custom", id: "ca_routed" }, plugged, onThem),
    ],
    [true, false],
  );

  check(
    "an unread listing is not a startable one",
    [
      startableHere({ kind: "harness", id: "claude" }, null, built),
      startableHere({ kind: "custom", id: "ca_ok" }, machine, null),
      startableHere({ kind: "custom", id: "ca_ok" }, null, built),
    ],
    [false, false, false],
  );

  {
    // One Check again per card: for this stance it asks the daemon to measure the start again rather than only re-reading.
    const card = stripComments(readFileSync(new URL("../src/ui/settings/AgentsPanel.tsx", import.meta.url), "utf8"));
    check(
      "and so does the card that says so",
      [
        /const refused = wholeAgent && stance === "start_refused";/.test(card),
        /if \(!refused\) \{\s*onChanged\(\);\s*return;\s*\}[\s\S]{0,400}recheckAgent\(agent\.id\)/.test(card),
        /<RecheckButton onClick=\{recheck\} busy=\{checking \|\| rechecking\} \/>/.test(card),
        (card.match(/recheckAgent\(/g) ?? []).length,
      ],
      [true, true, true, 1],
    );
  }
  check(
    "and the verb it calls is the daemon's own re-check route",
    /recheckAgent\([\s\S]{0,200}\/agent-auth\/\$\{encodeURIComponent\(agent\)\}\/recheck/.test(
      stripComments(readFileSync(new URL("../src/daemon.ts", import.meta.url), "utf8")),
    ),
    true,
  );
  {
    const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
    const layered = /@layer base \{\s*button \{\s*touch-action: manipulation;/.test(css);
    const bare = /\n button \{\n  touch-action/.test(css.replace(/\r/g, ""));
    check(
      "the button touch-action default is layered, so a utility can still win",
      [layered, bare],
      [true, false],
    );
  }
}

