---
paths:
  - packages/team/src/runs.ts
  - packages/team/src/dispatch.ts
  - packages/team/src/routing.ts
  - packages/team/src/retry.ts
  - packages/team/src/drop.ts
  - packages/team/src/rehome.ts
  - packages/team/src/hold.ts
  - packages/team/src/hub.ts
  - packages/team/src/starts.ts
  - packages/team/src/limits.ts
  - src/team/runner.ts
  - src/team/folders/copy.ts
  - src/team/disk.ts
  - src/team/github.ts
---

## Runs, the queue and wakes

**The server owns the queue and a machine claims from it.** `claimRuns` hands out at most one run per task, chat,
document or firing and agent at a time, within the agent's `max_runs` and the workspace's `at_once`. A chat's runs go in
message order. Removing one of those conditions lets two turns share a conversation.

**Permission is asked again at the claim** (`barred`): the starter still has an account and may start the agent, and both
starter and machine owner still see the project or document. A run queued hours ago must not outlive a removed right.
Which accounts are live is asked of identity before the transaction, so no lock is held over the network.

**Every machine message names the run and its `attempt`.** `spoken` answers `stale` or `not_yours` otherwise. A requeue
raises `attempt`, so a late report from the earlier delivery cannot finish the new one.

**`settleRuns` decides what a machine lost.** With `holding` from a hello: a run the server thinks is out and the machine
does not name is requeued if it never started and was claimed under 10 minutes ago (`delivery_timeout` after that), and
failed `machine_lost` if it was running. With `null` (away past `lostAfterMs`, 3 hours, or removed) all are lost. The
sweep's clock starts at server start, so a restart does not fail every run at once.

**A machine that comes back with a run given up takes it back** (`takeBack`), before anything is handed out: only while
the retry still waits and nothing newer of that agent stands on the same work. Else the late report is refused as before.

**A run ended against its starter's will goes through `dropped`** (`drop.ts`): a line, a notice, the task out of
`in_progress`. A new door that ends runs uses it, or a person waits for work nobody does. A run a person stopped is quiet.

**A waiting run with several people's words is not lost with its starter** (`rehome.ts`): it goes on for the newest writer
who may still start the agent, with only the words of those who may. Nobody's words run by somebody else's right.

**A held agent hands out nothing** until `held_until`, then one run at a time (`hold.ts`). A sign-in that fails always
holds; a used-up plan only with the agent's `wait_limit`, and that wait uses no try.

**Only an `ORDINARY` start is dropped when its task closes or takes a change in** (`starts.ts`). A comment's or a wake-up's
run is neither, or its words would be answered by nobody.

**A run has full access** (Q2.297): claude in `bypassPermissions`, codex in `agent-full-access`, by the mode the agent
offers, on every open and resume; where it is not offered the run goes on. The agent builder's conversation never.

**Events and the finish stay on the daemon until acked.** A write the server refuses for its content would be sent
forever, so both sides strip NUL and lone surrogates.

**Chains of agents are bounded.** An agent-caused run has `chainAfter(run)`; over the workspace's `chain_limit` nothing
starts and a system line says so. A person acting on the task resets it. A new way for an agent to cause a run must pass
a chain along, or two agents can call each other without end. Retries keep the chain.

**Wakes about failed delegated work are counted** in `wakes`, three per task and failing agent, then a person is asked. A
run that was itself a wake does not wake again.

**Who a comment starts is `route()`** in `routing.ts`, first match wins. Its order is the behaviour; insert with care. An
agent's comment with no mention starts nobody, and an agent never starts itself.

**What the server is told of a turn is read from the event, not from what the store kept** (`saidOf`): a full disk must not
unsay a good turn. On a shutdown a run that had succeeded stays so.

**What a lost run left uncommitted is put back into the next copy whole or not at all** (`bringBack`), never over what the
person changed since; the ref goes only when that copy is handed over.

**Automatic retries are a table** (`TRIES` in `retry.ts`). A claim refused for daily limit does not go through `failed`,
since a retry would be refused the same way.

**A run's GitHub keys live in its own folder and in its masks** (`RunGithub`). Every key is added to the run's `Mask`
before it is written, so a mask for such a run exists before the first key; the folder's remotes are pointed at https for
that process alone, through `GIT_CONFIG_GLOBAL`. A run that is granted nothing keeps the machine's own git.
