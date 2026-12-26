---
paths:
  - packages/web/src/agents.ts
  - src/store/schema.sql
---

## What the strip is

The order and hiding a person gave a machine's agents: the daemon's `agent_strip` table behind
`GET`/`PUT /agent-strip`. No page here draws it.

## What is never validated

**`ref` is weighed against nothing, on either side of the wire** — not the `PUT` route,
not `SqliteAgentStripStore.list`, and there is no `readCustomAgent` equivalent. The
opposite of `custom_agents.harness`, which drops a row outside the union; here the row
*is* the memory, so a harness signed out for a week or a preset a rollback cannot
resolve keeps its position and the merge drops it at draw time.

**Bounded instead**: `MAX_STRIP_REF_CHARS` (96) and `MAX_STRIP_ENTRIES` (1000) on the
route. 96 because a plugin harness is `<pluginId>:<localId>` with each half bounded at
32, so the longest legal id is 65 (64 was one short and would leave the screen unable to
save); it is not derived from the manifest's bound. The one thing checked is `kind`,
this system's own vocabulary.

## The route is a replace, the store a transaction

- **`PUT /agent-strip` carries the whole list.** `SqliteAgentStripStore.replace`
  empties then refills **inside a transaction for atomicity** (unlike `prune()`'s,
  which buys one WAL commit) and re-raises, so a refused write reaches the caller.
- **The whole body is validated before the store is touched.** `daemoncheck` asserts
  the stored list is byte-identical after every refusal.
- **Duplicates are refused by the route**, not left to the primary key's
  `500 internal_error`.
- **No `SCHEMA_VERSION` bump**: a whole new table, so `schema.sql`'s
  `CREATE TABLE IF NOT EXISTS` is the migration and `migrate()` needs nothing; a bump would make
  `refuseNewerSchema` refuse a rollback for nothing.

## A harness that would not start has no tile

**`offersTile` (`ui/agentCard.ts`) keeps `not_installed`, `signed_out` and `start_refused` out.**
`start_refused` is a measurement — the daemon opened a session and the agent declined — because
`loggedIn` is permanently `null` for a harness with no status probe. Q2.221; the badge and the
ladder are `agent-login.md`'s. **`offersStripTile` (`agents.ts`) weighs the refusal
unconditionally**, since a tile is a bare start; the team page's machine screen counts its ready
runtimes with it (`team/machine/model.ts`). Q3.640.
