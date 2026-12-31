---
paths:
  - packages/team/src/**
---

## The team server's core

**Every write goes through `Feed.write`.** It is one transaction that holds the change and its feed rows, so a change that
skips it is never told to an open page. `defer` runs inside the transaction at its end; `after` runs once it is committed.
Anything that talks to a machine or the network goes in `after` or before the transaction, never inside it.

**Lock the workspace row first.** `enter` (a person), `enterActor` (a person or a run) and `lockWorkspaces` do
`SELECT ... FOR NO KEY UPDATE` in id order. A writer that locks something else first can deadlock with one that did not.
The lock is also what makes feed numbers gapless: `emit` takes them from `workspaces.feed_seq` under it.

**Ask who somebody is under that lock.** The route's `member(c)` only resolves the workspace. The role that counts is the
one `enter` returns inside the write, or `requireSight` inside a read snapshot.

**The feed keeps 7 days and is cut by number.** `sweepFeed` deletes a prefix of each workspace's rows, never a row in the
middle: a gap makes a page reconnect for ever. A reader below what is kept is closed with 4410 before `hello`.

**`sight.ts` is the only place that says what a person sees.** Reads, writes and the feed all go through it. A new feed
kind needs a `case` in `seenEvent`, or it is `hidden` for everybody: the default is closed. A row for one person is
emitted with `emitTo`, which puts `to` in its scope and hides it from all others, owners included.

**Not found and forbidden differ.** A non-member, and anything outside what the caller sees, gets `notFound()`: the same
answer as what does not exist. `403` is only for something the caller can see and may not change. A malformed id is also
not found.

**Routes registered below THE LINE in `app.ts` need a person or a run.** Anything registered above it authenticates
itself. A tool server's request is marked inside the process only (`insideOf`); nothing from the network can set it.

**A run's token may call only what `AGENT_MAY` lists** (`actor.ts`), with only the listed fields. A new route is closed to
agents until it is added there. `GROUP_MAY` narrows it for a messenger group's run and `NOT_ADVICE` for a check-in. An
agent sees what both its starter and its machine's owner see, at the lower of their roles (`actorSight`).

**Due work is timed by `feed.now()`**, not `Date.now()`, so a test can move the clock. A write that makes something due
calls `unit.due()`.

**Schema steps are append-only.** `db.ts` lists the files and applies each once, in the order listed, which is not the
numeric order (14 before 13). Never edit a released one and never reorder.

**Nothing in `src/` prints.** Say it through `onWarning`; `main.ts` writes it.

## Easy to undo by accident

- In `dropMachine` keep `COALESCE(key_hash, '')`: a NULL hash is a key never seen, so the next machine to greet would be taken for the removed one.
- Keep the `client.on("error")` listener in `transaction` (`db.ts`): the pool hears only idle clients, so a connection dropped between queries would end the process.
- `watched` in `gitconnections.ts` must not add a project's repository resources: any member adds them, so the stored token would read whatever a member names.
- Pass a stored repository URL through `bare` (`gitrepos.ts`) before a prompt or answer: one saved earlier may still carry a password.
- `askLive` in `identity.ts` answers `unreachable` for every failure, a 401 included: read as an empty list, a mismatched key would switch every account off.
- When removing a member from `access_targets` (`members.ts`), a list left empty must turn `private`: an empty list would admit everyone.
- Keep the `SAVEPOINT` in `autoArchive` (`notify.ts`): a plain try/catch leaves the transaction aborted, so the person's own action would fail with it.
- A new autopilot field that changes what is said or who hears it goes into `rewritten`, or an edit by another runs under the old triggers' creator's rights.
- A wake-up whose words another changes becomes theirs (`changeInstruction`), and `wakeBarred` refuses runs queued before it: else words run by another's rights.
