---
paths:
  - packages/team/scripts/**
  - scripts/daemoncheck.team-link.ts
  - scripts/daemoncheck.team-tools.ts
  - scripts/daemoncheck.team-endings.ts
---

## How teamcheck runs

**`pnpm teamcheck [part...]`** runs `teamcheck.ts`; names are the keys of `PARTS`, and with none all run. An unknown name
is an error, and `2/4` is the second of four shares, as CI runs it: `scripts/parts.ts` divides by the seconds in `SLOW`
(Q4.137). A new part is a file, its import and its entry in `PARTS`.

**It talks to the server from outside**: HTTP, WebSocket and a stand-in agent CLI (`scripts/fakecli.ts`), against a real
PostgreSQL. `REEMOAT_TEAM_TEST_DATABASE_URL` names a server to make a fresh database in; otherwise a throwaway container
is started, so docker must be able to run one.

**Identity is real and in the process**: the control plane's app over an in-memory database. `w.person` and `w.machine`
write its tables.

**The first `world()` is shared by the parts that take it**, in order. Make your own people and workspaces and assume
nothing about what is there. A part that needs another clock, a key or a fake outside service calls `world(...)` itself
and closes it.

**Time is injected.** Pass `now` and `tickMs` to move due work; `lostAfterMs` is 2.5 s in tests. There are no environment
switches for the test hooks (`outside`, `messengers`; `backoffMs` shortens the wait before a messenger is dialled again).

**Wait with `until`, not a fixed sleep.** `TEAMCHECK_WARN=1` prints the server's warnings.

**A part that throws is reported and the rest still run.**
