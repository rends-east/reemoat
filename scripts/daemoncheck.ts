#!/usr/bin/env node
import { finish } from "./daemoncheck.env.js";
import { partsOf } from "./parts.js";

// `pnpm daemoncheck [part... | 2/4]`: one part at a time, in this order. Each runs alone too, so none may lean on an earlier one.
// Siblings, not a subdirectory: several assertions read `../src/…` relative to `import.meta.url`.
const PARTS = [
  "containment-and-session-routes",
  "agent-login-and-launch",
  "store-and-worktrees",
  "browsing-and-signing-out",
  "import-and-mounts",
  "stream-and-events",
  "git-pty-and-fs",
  "agent-output-and-uploads",
  "kimi-turns",
  "restart-and-resume",
  "permissions-and-turns",
  "after-the-turn-and-config",
  "mid-turn-messages",
  "peer-messages",
  "grok-extensions",
  "cursor-extensions",
  "posed-questions",
  "sent-files",
  "tasks",
  "board",
  "board-fleet",
  "board-agent",
  "board-files",
  "plugin-manifest-and-store",
  "plugin-surfaces",
  "plugin-install-and-rollback",
  "plugin-scopes-and-hooks",
  "plugin-routes",
  "systems-and-harnesses",
  "contributions-and-launch",
  "agent-routes-and-capabilities",
  "agent-install",
  "local-only",
  "command-runs",
  "team-link",
  "team-tools",
  "team-github",
  "team-endings",
  "team-steady",
  "team-launches",
  "team-plans",
  "other-agents",
  "self-update",
  "route-scopes",
];

/** About how many seconds the slow ones take. */
const SLOW = {
  "other-agents": 39,
  "self-update": 38,
  "team-github": 35,
  "restart-and-resume": 30,
  "team-endings": 16,
  "team-launches": 15,
  "peer-messages": 13,
  "team-tools": 12,
  "permissions-and-turns": 12,
  "agent-login-and-launch": 11,
  "import-and-mounts": 11,
  "store-and-worktrees": 10,
  "team-link": 9,
  "team-steady": 8,
  "sent-files": 7,
  "plugin-install-and-rollback": 7,
  "mid-turn-messages": 7,
  "browsing-and-signing-out": 6,
  "board-fleet": 6,
  "after-the-turn-and-config": 6,
};

for (const part of partsOf(PARTS, process.argv.slice(2), SLOW)) await import(`./daemoncheck.${part}.js`);

finish();
