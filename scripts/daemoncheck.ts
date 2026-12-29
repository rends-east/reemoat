#!/usr/bin/env node
import { finish } from "./daemoncheck.env.js";

// In one process and in this order. Each also runs alone: `pnpm daemoncheck tasks board`.
// Siblings, not a subdirectory: several assertions read `../src/…` relative to `import.meta.url`.
const PARTS = [
  "containment-and-session-routes", "agent-login-and-launch", "store-and-worktrees", "browsing-and-signing-out",
  "import-and-mounts", "stream-and-events", "git-pty-and-fs", "agent-output-and-uploads", "kimi-turns",
  "restart-and-resume", "permissions-and-turns", "after-the-turn-and-config", "mid-turn-messages", "peer-messages",
  "grok-extensions", "cursor-extensions", "posed-questions", "sent-files", "tasks", "board", "board-fleet",
  "board-agent", "board-files", "plugin-manifest-and-store", "plugin-surfaces", "plugin-install-and-rollback",
  "plugin-scopes-and-hooks", "plugin-routes", "systems-and-harnesses", "contributions-and-launch",
  "agent-routes-and-capabilities", "agent-install", "local-only", "command-runs", "team-link", "team-tools", "team-github",
  "team-endings", "team-launches", "team-plans", "other-agents", "self-update", "route-scopes",
];

const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !PARTS.includes(name));
if (unknown.length > 0) throw new Error(`daemoncheck: no part called ${unknown.join(", ")}; there are ${PARTS.join(", ")}`);

for (const name of PARTS) if (wanted.length === 0 || wanted.includes(name)) await import(`./daemoncheck.${name}.js`);

finish();
