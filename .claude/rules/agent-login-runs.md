---
paths:
  - src/agentauth.ts
  - src/runtime/local.ts
  - packages/web/src/ui/settings/AgentsPanel.tsx
---

## A login run: easy to undo by accident

- Stop a login run by EOF then signalling the process group, not the process alone: `script` is only the parent of the CLI holding the pty.
- `AgentLoginRuns` re-checks `stopped` after `doStart`'s awaits; without it a login started during shutdown outlives the daemon.
- In `runtime/local.ts` keep the empty `stdin.on("error")` handler on spawned children: without it one EPIPE is an unhandled error that kills the whole daemon.
- The login effect in `AgentsPanel` depends on the agent's id and holds `onDone` in a ref: the object or the callback as deps restarts the login each render.
