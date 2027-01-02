---
paths:
  - src/version.ts
  - packages/protocol/src/team.ts
  - packages/control-plane/src/store.ts
  - packages/control-plane/src/schema.sql
  - packages/web/src/wire.ts
---

## What may skew from what

Three things ship on three schedules, and nothing coordinates them:

| Ships | When | Says what it is |
|---|---|---|
| identity and team servers, with the pages they serve | weekly, from a tag | `VERSION` in `app.ts`, on `GET /v1/instance` |
| a daemon | whenever its owner runs `deploy.sh` | `DAEMON_VERSION` on the team link and `GET /health` |
| **an agent CLI** | **whenever `deploy/agents.sh` runs, daily, unattended** | nothing; the daemon announces it |

**The daemons move on their owner's schedule, and that decides the rest**: **skew between a server
and a daemon runs in either direction with no bound**, a months-old server against this morning's
daemon being ordinary. Rule 2 is what survives it.

**The daemon still asks the control plane nothing** (Q1.9, Q1.10): everything below is
announced on a connection it opens anyway or read off a reply it already gets. `src/` holds
five `fetch` calls, each named in `plugins.md`, and the list is the property: `gatewaycheck`
holds it, and only the gateway's two are on a session's path (`model-gateway.md`).

**Updating a daemon is its owner's act**: no control plane tells one to update; `deploy/deploy.sh` on the host is the
mechanism and fleet rollout is a non-goal (Q7.42). One exception, which its owner can switch off: a daemon linked to a
team server follows that server's release by itself (`docs/TEAM.md`). The daemon *reports* what it is.

## The four rules

**1. A version is negotiated or it is a label. Never both.** `DAEMON_VERSION` is a label,
**branched on by nothing**, or every daemon is back in lockstep with the server.

**The `wire.ts` mirror is swept, field for field**, since a field missing there compiles on
both sides and is `undefined` at runtime. `webcheck` compares every interface in
`wire.ts` **whose daemon declaration is in a file the sweep reads**; a mirrored type from an
unlisted file hits the sweep's `continue` and is never compared, so a mirrored type from a new
daemon file means adding that file to the source list. It asserts **`daemon ⊆ client`, never
equality**: a field added after the first release is optional here, since an older daemon omits
it. Currently 76 with a floor of 64 that moves with the corpus. The reader anchors names (`Me`
must not match `MemoryEventStore`), resolves `extends`, refuses an `extends` it cannot find, and
keeps a negative control (a bare prefix such as `Session` matches nothing). Its depth counter
(nested objects) and paren counter (parameter lists) are separate properties, each driven on a
fixture where it alone holds.

**2. An unknown value fails toward "keep working".** `wire.ts` is a hand mirror allowed to be
behind, so every narrowing degrades rather than throws. `endedWithDaemon` asks "is this a
*final* reason?", so an unknown reason reads as one the session comes back from.

**3. The control plane's schema grows and never changes shape.** `applyControlPlaneSchema` is
schema + `checkSchemaVersion` + `migrate`, in that order, and **`migrate()` may only add**.
`CP_SCHEMA_VERSION` does not move for an addition (an older build never selects a new nullable
column), so yesterday's image still starts on today's database. Bumping it makes
`checkSchemaVersion` refuse, `main.ts` exit 2, and the unit crash-loop with sign-in
for everybody. **A rollback must not break everything else.** Drivers build their
databases through that function, never `exec(readFileSync(schema.sql))`.

## Which side ships first

**Whoever *answers* ships first; whoever *asks* ships second.** One rule, two orders:

| The change | Who answers | Ships first |
|---|---|---|
| A new daemon route (`/plugins`, …) | the daemon | **the daemons** |
| **A new route or field the page will ask a daemon for** | the daemon | **the daemons** |
| **A new field the page reads off the control plane** (`machine.key`, `legal.documents`, …) | the control plane | **control plane** |

A client asking for what a daemon does not answer yet degrades (rule 2) but offers a feature
answering *"update your machine"*. Tolerating skew is not electing it.

## What is still a flag day, and is not fixed here

- **A rotated signing key reaches a daemon only when it enrolls again**, so `retirekey` is refused while one has not, unless forced. Q1.659.
- **The token header is exact**: `alg` `EdDSA`, `typ` `reemoat+jwt`, compared first. Unknown
  claims are ignored; changing either header field breaks every daemon at once.
