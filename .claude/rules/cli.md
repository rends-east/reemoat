---
paths:
  - packages/cli/src/*
  - scripts/clicheck.ts
---

# The external client: tasks by API key

`packages/cli` (`@reemoat/cli`, `pnpm reemoat`) is how somebody's own logic — a CI job, a cron,
a server — works with tasks. **There is no orchestrator agent**: the owner took it out, and the
orchestration is theirs, outside Reemoat (Q7.166). Q4.131 is the package, `docs/API.md`'s
*From a script* the reader's page.

## The path

An API key against the team server (`/team/v1`, `docs/TEAM-API.md`) and `GET /v1/me`; it reaches no
daemon itself and holds no key of its own.

- **The client never imports `src/` or `packages/web`**, and nothing but `bin.ts` prints.
- **`pnpm client` stays loopback** and talks to a daemon on this computer.
- **Exit codes are stable**, a script branches on them: 0 done, 1 refused, 2 usage, 5 unreachable, 6 a wait ran out.

## Easy to undo by accident

- Keep `redirect: "error"` on every `fetch` in `packages/cli` that sends the API key: following a redirect would hand the key to another address.
