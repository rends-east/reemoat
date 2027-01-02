---
paths:
  - src/tasks/**
  - src/peers/mcp.ts
  - scripts/daemoncheck.tasks.ts
  - packages/web/scripts/webcheck.board.ts
---

# Tasks, the board, and the dispatcher

A task is what somebody wants done on one machine, and the sessions doing it. Q2.258 to
Q2.262 are the daemon's half, Q7.162 what is not built; the board and a task's files are
`board-engine.md`. `agent-messaging.md` owns the `reemoat` server these tools are served on.
The team page's board is the team server's, not this one.

## The daemon

**A task is a row on its owner's machine, standing in a column of the account's board**
(`board-engine.md`). What a reader is shown is read, never written: `phase`, and the
old `status` by the phase table for a client from before the board. Q2.258, Q2.264.

- **`needs_you` is not storable**: `PATCH` answers `400 status_not_settable`, and
  `task_update` refuses it in words. A status from an older client is a move to the
  column it stands for (`columnForStatus`), refused `409 task_working` while the agent
  works, except to a final column.
- **Starting is `POST /sessions`' own launch**, made by the engine: a start is a person's
  move into the first work column, and `TaskDesk.startNow` waits for its run.
  `launchRefused` answers a refusal as the session route does; a refused create leaves
  no task, so the same request again is the retry.
- **A create carries a key** (`TASK_KEY`): a second one under a key a task holds answers
  that task with `existing: true`. A proposal's id is its key.
- **`PATCH` takes the assignee and the folder** (`agent`, `customAgent`, `cwd`), weighed
  by `launchSpecOf` as a start is: who the next start launches. Sessions on the task keep
  their own agent. Q3.725. **A start that names either writes it to the task** (Q2.260).
- **`assignee` says who holds a backlog task** (Q2.261, Q2.262): `nobody`, `agent` or
  `you`, stored as `TASK_ASSIGNEES`' index in the `assigned` column. A create is the agent's
  unless it names another, and may name a `status` (`CREATED_TASK_STATUSES`, never beside
  `start`); naming an agent in `PATCH` assigns it and moves nothing; a start assigns it.
- **A session works on one task**: `task_sessions` is keyed on the session, so an attach
  moves it. Deleting a task leaves its sessions. `sweep()` runs once after `restore()`.
- **No `SCHEMA_VERSION` bump**: two new tables, `CREATE TABLE IF NOT EXISTS`, and
  `assigned` added by `migrate()` with `DEFAULT 0`, so an older task reads as nobody's.
- Nothing in `registry.ts` knows a task but `proposeTasks`, which appends the card.

## The tools (Q2.259, Q2.268)

`list_projects`, `list_tasks`, `propose_tasks`, `task_update`, and the board's own
(`board_get`, `board_check`, `board_simulate`, `board_propose`, `board_guide`), in `src/tasks/tools.ts`
(pure: definitions, parsing, wording), answered by `callTaskTool`.

- **Served whatever messaging says** (`PeerHub.serveTasks`; `callTool` answers them
  before `callRefusal`). Only what crosses machines answers to a switch: `linksFor` is
  `list_agents`' gates read live, and `GET /peer/tasks`, `GET /peer/projects` refuse as
  `GET /peer/agents` does (`boardRefused`).
- **Those two routes answer paths**, where `list_agents` shows a folder's name: a
  proposal for another machine names the `cwd` its press sends. Stated in Q2.259.
- **No tool creates or starts anything; one applies**, the config agent's `board_apply`
  (`board-engine.md`). `propose_tasks` appends `tasks_proposed`, `board_propose`
  `board_proposed`; a press is a client's, and the team page draws neither card. Agents elsewhere: Q7.151.
- **`task_update` reaches the caller's own task and no other** (`taskOf`): `running` or
  `review`, and an `outcome` checked against the column's exits; `done` is its person's,
  refused in words with nothing written (Q2.260). Its answer says the task reads running *while the agent works*, and
  which report the column still waits for (`owedWords`, Q2.294).
- **`list_tasks` prints a backlog task nobody holds as `not assigned`**, its person's as
  `your user`; another machine's row that says nothing of it reads as nobody's.
- **A card is refused whole, never clipped**: `MAX_PROPOSALS_PER_CALL`,
  `MAX_PROPOSAL_CHARS_PER_CALL` (under the 128 KiB event with room), an unknown or
  silent machine, an agent that machine does not offer. `truncateEvent` passes the
  event through; both event switches have its arm.
- **Another machine's rows are re-read one by one** (`remoteTasksOf`,
  `remoteProjectsOf`): a row this build cannot hold is dropped, an unknown status is
  printed as it came. A bare 404 is "too old for tasks", never an error. Cached
  `REMOTE_BOARD_TTL_MS`, as `list_agents` is.
- **claude runs them all without asking** (`CLAUDE_ALLOWED_TOOLS`, pinned by value in
  `daemoncheck`). The other harnesses ask.
- **The dispatcher is a session** nicknamed `DISPATCH_NICKNAME`; the server's
  instructions are per caller, so it alone is sent `DISPATCH_INSTRUCTIONS`. No other
  daemon code path knows it (Q3.735).

## Bounds

| | |
|---|---|
| Tasks | `MAX_TASKS` 500 per machine; a create past it replaces the task done longest ago, `429 too_many_tasks` where none is done |
| Text | title 120, brief 16 000, summary 2 000 characters; key 64 of `[A-Za-z0-9_-]` |
| A proposals card | 12 rows and 96 000 characters per call |
| Another machine's board | 3 s per machine, 8 at once, cached 15 s; 100 projects listed |
