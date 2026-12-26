# HTTP API

Two services, two surfaces, and they are not the same shape. The **control
plane** issues identity and holds accounts; the **daemon** owns sessions and runs
on your machine. The team server's routes are in [TEAM-API.md](TEAM-API.md).

A client talks to both, and how it reaches the second depends on where it is. The
control plane is always addressed directly.

**A daemon is reached over an encrypted channel, and there is no other way in.**
The app opens a WebSocket to the relay at **`/__relay/channel`**, the relay
authorizes it — verify the capability, take the machine from `aud`, read the live
user, machine and grant rows, and for a link capability the link's row as well — and
then splices it to that machine's tunnel as raw bytes. Inside it the app and the daemon run
`Noise_IK_25519_ChaChaPoly_BLAKE2s` between themselves, and every route below
travels as frames in that session. The relay carries bytes it holds no key for.

⚠ **The plaintext proxy is deleted.** The relay used to serialize each request onto
the tunnel and copy the answer back, so a daemon had an ordinary HTTPS base URL and
this document could say *"one base URL instead of another and nothing else"*. Both
handlers now answer **`426 upgrade_required`** — every request, and every upgrade
that is not a channel. There is nothing to point an HTTP client at.

The one path that is still plain is the desktop app reaching a daemon on the **same
computer**, over loopback: no relay, no channel, and there the capability is a
bearer token for its remaining life, which `.claude/rules/relay.md` bounds and
`SECURITY.md` states. Every route below, every header and every refusal is identical
on both paths — the channel is a transport under them, not a different API — which
is why this document does not mention it again.

This file is a map, not a specification. Every route's actual rules — what a
refusal means, what may be replayed, what a 409 carries — are in
`.claude/rules/http-and-routes.md`, and the reasoning behind them is in
`docs/DECISIONS.md`. `scripts/client.ts` is the reference client and the fastest
way to see a call made properly.

## Conventions

**Errors.** Every non-2xx answers one envelope:

```json
{ "error": { "code": "machine_over_limit", "message": "…", "detail": null } }
```

Read the **code**, never the status. Two refusals sharing a status can need
opposite remedies, and two sharing a remedy can have different statuses.

**Not every non-2xx is an error envelope.** The daemon answers a repeated
permission answer with `409` carrying a *success*-shaped body
(`{recorded: true, repeat: true, outcome, session}`), because the answer already
landed. A client reading only `error.code` reports a successful approval as a
failure.

**Retries.** Only `GET` and `DELETE` may be replayed. A transport failure says
nothing about whether the daemon acted.

**Auth.** The daemon takes a bearer token whose `aud` is its own machine id, and
stops asking who the subject is — see `.claude/rules/auth-and-tokens.md`. The
control plane takes a session token (`rs_`) or an API key (`rk_`), resolved by
prefix. The app never sends its control-plane credential to a daemon or to the
relay.

A machine capability also names the **device** it was minted for, in RFC 7800's
`cnf.jkt`. The daemon compares that against the static key the Noise handshake
authenticated and does it **offline**, which is what keeps *"the daemon makes
exactly one control-plane request, ever"* literally true — so a capability copied
off the wire or out of a log is worth nothing from any other installation.

**Bodies** are capped: 1 MiB on the daemon, except the three routes that stream
their own — `POST /sessions/:id/uploads` (100 MiB), `POST /fs/import` (50 MiB) and
`POST /plugins` (2 MiB), each of which counts its own bytes and cancels the body on
every refusal. 64 KiB on the control plane's public routes and 256 KiB below the
auth gate.

---

## The daemon — 105 routes

Runs on your machine, reachable through the relay's encrypted channel.

⚠ **`pnpm client` no longer drives all of it, and this line used to say it did.**
Its relay arm is deleted: opening a channel needs an X25519 device key and a
capability the Authority bound to it in `cnf.jkt`, and `REEMOAT_TOKEN` is a
long-lived bearer capability with neither — which is exactly what the binding exists
to make worthless. The client refuses with a sentence naming the remedy rather than
downgrading. What it still drives, unchanged, is every route below against a daemon
on **this** computer, through `REEMOAT_URL`; for a machine anywhere else the client
is the app.

**The listener answers its own app and programs on this computer, and no other web
page.** A request whose `Origin` is not the app's own document (or a page served from
this computer) is `403 foreign_origin`, its preflight included, with no CORS header, so
a page elsewhere can neither send it nor read the refusal. A caller that sends no
`Origin` is a program and is not asked. A daemon bound to loopback also answers
`403 foreign_host` to a `Host` that is not `127.0.0.1`, `localhost` or `[::1]`.

### Liveness

| | |
|---|---|
| `GET /health` | The one route with no credential. Carries `machineKey`, the public half this machine answers handshakes with: public, and believed only by an app reading it over loopback, where it comes from the machine itself rather than from a server naming it |

### Agents and their credentials

| | |
|---|---|
| `GET /agents` | What is installed, which are signed in, and which have a sign-in at all. **Every harness this machine offers**: the six this repository ships, then each of the 26 in `src/acp/more.ts` whose command is on this machine (`museapp`: whose address is set), then any a plugin added and has not been switched off. A row from that table carries `label`, its name, and `proven`: `handshake` where the real program has answered this build, `none` where it has not been tried with the real program. One older than the oldest this daemon runs is `available: false` with a `hint` saying how to update. `others` names the rest of that table, those this machine has not got: `id`, `name`, `install` (the command, or where to get it), `signIn` and `proven`. `installable` says which of the absent ones this daemon can fetch |
| `GET /agent-auth` | Where each agent's credentials go |
| `PUT /agent-auth/:agent` · `DELETE /agent-auth/:agent` | Set or clear a pasted credential |
| `POST /agent-auth/:agent/login` | Start a device-code login on a pty |
| `POST /agent-auth/:agent/logout` | Clears the pasted credential **first**, then runs the CLI's own logout |
| `POST /agent-auth/:agent/recheck` | Forget that this harness refused to open a session, and answer the fresh row — the **same shape** `GET /agents` answers, `login` included, since `availability()` does not carry that field and a row without it reads as *cannot check* everywhere. **Refuses nothing** where `login` and `logout` answer `503`, because a harness with no sign-in is exactly what it is for: its remedy is to run the CLI once on the machine, which reaches this daemon in no other way |
| `GET /agent-auth/login/:loginId` | What the pty has printed so far |
| `POST /agent-auth/login/:loginId/input` | Type into it |
| `DELETE /agent-auth/login/:loginId` | Abandon it |

### Installing a harness

**Nothing puts a coding-agent CLI on a machine but a press here.** The bootstrap
installs none, and the daemon's daily run is a *refresh* — it moves the copies
that are already there and fetches nothing new. A harness added to this
repository therefore does not arrive on every machine in the fleet by itself.

The writes are **`machine:admin`**, not `session:write`: putting new programs on
somebody's computer is an act on the machine, which is the rule `POST /plugins`
already follows. The poll is `session:read` — unlike a login transcript, this one
carries no one-time code.

| Route | What it is |
|---|---|
| `GET /agent-install` | Whether this daemon installs at all, and the one run it is holding — for a client that reloaded and has no id |
| `POST /agent-install/:agent` | Start one. `409 install_busy` while another run or the daily refresh holds the machine, naming which; `503 install_unsupported` where the daemon installs nothing |
| `GET /agent-install/runs/:installId` | The transcript from a cursor, plus `phase` and `outcome` |
| `DELETE /agent-install/runs/:installId` | Stop it |

⚠ **`outcome` is never derived from `exit`, on either side.** `deploy/agents.sh`
exits 0 having printed that an install failed — it must, because three of its
four callers contract that it never fails — so the daemon decides by asking the
machine again afterwards. A client reading `exit.code === 0` as success would
draw *installed* over a harness that is not there.

### Running a command from the conversation

**Every route is `machine:admin`**, as installing is: a run is a program on somebody's
computer, as them (Q1.664). Every one but the first answers `403 runs_off` while the
machine's `runCommands` setting is off or `REEMOAT_RUN_COMMANDS=off` has taken it away.

| Route | What it is |
|---|---|
| `GET /runs/available` | `{available, reason}`, `reason` one of `off`, `locked_off`, `no_pty` |
| `POST /sessions/:id/runs` | Start one: `{command, fromSeq, cols?, rows?}`, `fromSeq` the first `text` event of the agent's message. `400 command_refused` (with `detail.reason`), `409 command_not_in_message`, `409 message_still_streaming`, `429 run_limit`, `503 no_pty` |
| `GET /sessions/:id/runs` | The session's runs the daemon still holds, newest first |
| `DELETE /runs/:runId` | Stop it: SIGINT, SIGTERM, SIGKILL to its group, a second apart. An ended run answers as it is |
| `GET /runs/:runId/attach` | A WebSocket, the one a client writes to (Q5.122): `hello`, then `out` frames of base64 bytes at absolute offsets from `?since=`, then `exit`; the client sends `in` and `resize` |

### Systems, and the agents assembled out of them

A *system* is who serves a model and who you sign in to; a *harness* is the CLI
that runs the loop. No request here accepts a URL, a header name or a variable
name — a request names a system id and the machine's catalogue resolves it. A
plugin *manifest* does name all three, disclosed in `consent.adds` on
`POST /plugins/source` below.

| | |
|---|---|
| `GET /systems` | Every system, and whether a key is saved. Spawns nothing. The built-ins in their own order, then any a plugin added — each carrying `contributedBy` |
| `PUT /systems/:system` · `DELETE /systems/:system` | Set or clear that system's key. A system that is signed in to takes no key, and the `DELETE` signs it out |
| `POST /systems/:system/sign-in` | Begin signing in to a system that takes a sign-in. Answers the page to open; the daemon listens on its own computer for that page to hand back |
| `GET /systems/sign-in/:id` | Whether that sign-in is waiting, done or failed, and why |
| `POST /systems/sign-in/:id/redirect` · `DELETE /systems/sign-in/:id` | Finish it from another computer, with the address the browser was sent back to and could not load; or give it up |
| `GET /agents/capabilities` | What each harness offers and what it can be pointed at. **Starts an agent per harness**, cached up to ten minutes and read again on the first request after the CLI build that published it changes. Each row carries `cli` — which build of the harness's own CLI published `models` (`version` may be `null`; `source` is `override` or `path`) — `null` where nothing was spawned, absent from daemons older than this field, and never the path it was resolved from |
| `GET /custom-agents` · `POST /custom-agents` · `PATCH /custom-agents/:id` · `DELETE /custom-agents/:id` | The harness+system+model presets on this machine. A `PATCH` carries all four fields — an edit is a replace, so the pairing is never weighed against a merge |
| `GET /settings` · `PATCH /settings` | This machine's own preferences — today two: how many minutes a conversation may sit untouched before its agent is shut down, `0` never, and `runCommands`, whether a command may be run from the conversation (`runCommandsLocked` where the environment has taken it away, and a `PATCH` is then `409 setting_locked`). **Not the daemon's configuration**, which is env only; this is the narrow class whose owner is the person using the machine. A stored value **overrides** `REEMOAT_IDLE_PARK_MINUTES`, which is the default for a machine nobody has set. `PATCH` rather than `PUT` because the body names only what is changing, so an older client cannot erase a key it has never heard of. Applied to the running daemon before the route answers. Without a durable store the `GET` still answers and the `PATCH` is `503` |
| `GET /agent-strip` · `PUT /agent-strip` | Which agents this machine's New session strip offers, and in what order. A **partial** record — a position and a hidden flag for what somebody moved or hid — merged by the client against the two listings above, so a `ref` naming something that is gone keeps its place and is simply not drawn. The `PUT` carries the whole list and replaces it; no `ref` is validated against anything |

### The filesystem the picker sees

| | |
|---|---|
| `GET /fs/roots` | `REEMOAT_ROOTS` narrows this picker **and nothing else** |
| `GET /fs/list` · `POST /fs/mkdir` | Browse and create, for the directory picker |
| `POST /fs/import` | Unpack a `.zip`/`.tar.gz` of a project into one new folder under `?path=`. Streams its body past the 1 MiB bound like the upload route, and cancels it on every refusal. Answers the created path, which is what the picker moves to |
| `GET /worktrees` | Every worktree this daemon has made, and which session owns it |

### Sessions

| | |
|---|---|
| `POST /sessions` · `GET /sessions` | Create, list. A create may name a `nickname`; without one the daemon picks a free one. `409 nickname_taken` for a name another session on this machine holds, ended ones included; `400 invalid_nickname` for one that is not lowercase latin, digits and single hyphens, 2–32 characters. `scratch: true` in place of `cwd` is a chat with no folder: it runs in a directory made for it, `/tmp/reemoat-<uid>/<session id>`, put back empty when tmp is cleared, and its workspace carries `scratch: true`; beside a `cwd`, or as anything but `true`, it is `400 bad_request`, and so is it to an older daemon, which wants a `cwd` |
| `GET /sessions/:id` · `DELETE /sessions/:id` | One session's snapshot; stop it and drop its worktree |
| `POST /sessions/:id/resume` | Reattach an agent to a session that ended |
| `POST /sessions/:id/prompt` | Answers 202; the turn runs on the daemon. Sent while a turn is already running it is still 202, carrying `steered` where the agent took it into that turn, `queued` (with `id` and `position`) where the daemon is holding it until the turn ends, or neither where the turn ended under the request and it became an ordinary send. `429 prompt_queue_full` carries the `limit` past which nothing more is held; `409 turn_in_flight` survives and now names only the `/clear`-and-restart window, where the agent's session id is being replaced and nothing may address it. Whether a mid-turn message is taken at all is `midTurnDelivery` on the snapshot — `"steer"`, `"queue"`, or `null` while no agent is up — and an **absent** field names a daemon that still refuses, which is what a client must branch on rather than on a version. A person's `@name` is resolved by the daemon: the text reaches the agent as typed, followed by a note naming each session it matched, and the `prompt` event logs them as `mentions`. In the conversation of a task that waits where a comment would wake it, the message is that comment instead (Q2.282): the 202 carries `taskComment` (`taskId`, `commentId`, `column`, `columnTitle`, `here`), `here` saying whether the run it woke sent it into this conversation, at `seq`; a slash command, and any message under `wake: false`, are sent as ever |
| `POST /sessions/:id/cancel` | Stop the turn. The conversation stays loaded |
| `POST /sessions/:id/async-tasks/:taskId/stop` | Stop one background task the agent left running. Not the turn — background work outlives a prompt by design. `{stopped: false}` is a 200: it had already finished |
| `POST /sessions/:id/config` | The agent's own controls — mode, model, effort |
| `POST /sessions/:id/meta` | Title, nickname, pin, where the row sits in the list, and `peerMessages` — whether other agents may list and message this conversation, and it them; `false` narrows the machine's switch and can never widen it, and it is on every snapshot of a daemon that has it (Q2.244). A nickname cannot be cleared: `null` is `400`, a taken one `409 nickname_taken`. `rank` is a position clock — a millisecond, `null` for "follows its age" — and it is **always** on the snapshot, so an absent field names a daemon that cannot store an order. A drop into the pinned group carries `pinned` and `rank` in one request, which is why this is not a route of its own |

### Tasks

What somebody wants done on this machine, and the sessions doing it (Q2.258). A daemon
older than these answers the bare 404 every unknown route gets, which the app reads as
"keeps no tasks". `.claude/rules/task-board.md`.

| | |
|---|---|
| `GET /tasks` | Every task here, each with the sessions attached to it. `status` is settled on every read: `done` as written, else `needs_you` while a request waits in one of its sessions, `running` while one works, else `ready` as written (the backlog) and `review` for anything else. `assignee` is who holds it in the backlog: `agent` (the task's `agent`, named), `you` (its person) or `nobody`; an older daemon omits it |
| `POST /tasks` | `{brief, agent \| customAgent, cwd, title?, key?, start?, assignee?, status?, attachments?}`. `attachments` names files `POST /tasks/uploads` staged, which become the task's and go with the first message of every new conversation on it (`400 unknown_attachment` before anything is made, `409 task_files_full` past a task's 100 files or 1 GiB). Without `title` the task is named from the brief's first line. `assignee` is `agent` unless it says `nobody` or `you`, the agent then only what a start would launch; one that starts is its agent's whatever it says. `status` puts it in `ready` (the default), `review` or `done`, and is refused beside `start`. With `start: true` the daemon launches the agent exactly as `POST /sessions` would, attaches it and sends the brief as its first message, and answers `{task, session, sent}`; every refusal a session create has is this route's too, and a refused start leaves no task. A second create under a `key` a task already holds answers that task with `existing: true` and starts nothing. `429 too_many_tasks` only where the machine is full and no task is done |
| `PATCH /tasks/:id` | `{title?, brief?, summary?, status?, agent?, customAgent?, assignee?, cwd?, rank?, attachments?}`. `rank` is its place among its column's cards, higher first, a finite number or null for its age; alone it answers nothing the task waits on, and an older daemon sends none and ignores it. `attachments` are staged upload ids added to the task's files before anything else changes, refused as a create refuses them; an older daemon ignores them, so a client looks for them in the answer. `status` is `ready`, `running`, `review` or `done`; `400 status_not_settable` for `needs_you`, which only the daemon says. An agent's `task_update` says `running` or `review` only: `done` is its person's. An empty `summary` clears it. The agent and folder are who the next start launches, refused as a start refuses them (`400 invalid_agent`, `404 custom_agent_not_found`); either alone keeps the other. Naming an agent assigns it and moves nothing; `assignee` `nobody` or `you` hands the task to nobody or its person |
| `DELETE /tasks/:id` | The task and its attachments. Its sessions stay |
| `POST /tasks/:id/start` | A first start or another attempt: launches what the task holds, or the `agent`, `customAgent` or `cwd` the body names instead, which the task then holds, assigned, and answers as a starting create does |
| `PUT /tasks/:id/sessions/:sessionId` · `DELETE /tasks/:id/sessions/:sessionId` | Attach a session of this machine, which moves it off any task that held it; detach it. `404 not_attached` for a session that is not on that task |
| `GET /board` · `PUT /board` | The account's board as YAML, its revision and hash, and what it parses to; a board never written is the default at revision 0. `PUT` takes the YAML as the body with the revision it was read at in `If-Match`: `409 board_revision` names the current one, `400 board_invalid` every line it fails on, and the same text again is no new revision. A change is sent on to every linked machine. Q2.266, Q2.270 |
| `GET /board/agent` · `POST /board/agent` · `DELETE /board/agent` | The board's config agent on this machine: `{session}` or `null`. `POST {agent, customAgent?, replace?}` answers the one there is (`200`) or starts it (`201`), refused as a session create is; `replace` retires the one there is first. `DELETE` retires it, `{retired}`. Q2.270 |
| `POST /tasks/:id/move` | A person's move: `{to}` a column or `{exit}` of the task's column, `from` the column they saw it in (`409 task_moved` otherwise), `stop: true` to cancel its agent's turn first. While the run's agent works only a final column takes it (`409 task_working`). Into a work column it makes a run, which starts by itself. Q2.264 |
| `GET /tasks/:id/comments` · `POST /tasks/:id/comments` | The task's feed and its history. A question is read off its session each time and answered through the session's own routes; `POST {text, attachments?}` goes into a working run's conversation as its person's message, with the files, else into the next run's note and message; files may come with no words. Q2.265 |
| `POST /tasks/uploads?name=` | A file for a task or a comment, streamed and staged until a create or comment names it; refused and answered as `POST /sessions/:id/uploads` is, and gone after a day if nothing does. Q2.273 |
| `GET /tasks/:id/files/:fileId` | One of a task's or its comments' files, served as every download is; `404 upload_not_found` for one this machine does not keep |

### Being asked something

| | |
|---|---|
| `POST /sessions/:id/permissions/:permissionId` | Approve or refuse |
| `GET` · `POST /sessions/:id/elicitations/:elicitationId` | A question with a form |

### Reading what happened

| | |
|---|---|
| `GET /sessions/:id/events` | History, paged backwards |
| `GET /sessions/:id/stream` | WebSocket. **Read-only** — everything that mutates is an HTTP request |
| `GET /sessions/:id/commands` | The agent's slash commands. Refetched when `commandsRevision` differs |
| `GET /sessions/:id/mentions` | What the composer's `@` offers: the sessions this session's agent can reach, as `list_agents` gives them, without itself. `session:write`, because it names the owner's other machines. `503 peers_unavailable` with no hub |
| `GET /sessions/:id/changes` · `GET /sessions/:id/changes/diff` | git's own numbers |
| `GET /sessions/:id/workspace` · `DELETE /sessions/:id/workspace` | The worktree's path and branch; the delete removes the worktree, not the session |

### Plugins

Installed per machine, and they run there. What a *caller* may do is the scope on
the route; what the *plugin* may do is `scopes` in its manifest, which applies
inside a hook where there is no caller at all. Neither implies the other. See
`docs/PLUGINS.md`.

| | |
|---|---|
| `GET /plugins` | What is installed, what each may reach, and the plugin API this daemon speaks |
| `POST /plugins` | Install **or update** — one verb, because the manifest says which. The archive is the body and `?name=` is the filename it arrived as, sanitized like an upload's and recorded as the row's `source`; it is the sole cause of `400 invalid_name`, and omitting it is one. Streams its body past the 1 MiB bound and cancels it on every refusal; `409 plugin_start_failed` means the tree is unchanged and the old version is still running |
| `POST /plugins/source` | The same act, for a plugin this daemon fetches itself: `{source: {kind: "github", repo, commit}, consent?}`. The address is **built here** from `repo` and `commit` and is never taken from the caller, the commit must be a full 40-character sha (a tag moves; the pin has to be content-addressed), and redirects are refused. `consent` is what the installer was shown — `{scopes, net, hooks, adds}` — and a manifest exceeding it is `409 plugin_consent_broken`, refused *before the plugin is started*. `adds` is one line per contributed harness or provider, carrying the argv and the whole base URL, and a caller that omits it is refused a commit that adds either — which is what makes a client too old to draw those rows safe. Answers exactly as `POST /plugins` does, `replaced` included |
| `DELETE /plugins/:pluginId` | Uninstall, and drop everything it kept. An update keeps that; this does not |
| `POST /plugins/:pluginId/state` | `{enabled}`. The state a caller wants rather than the transition, so a lost answer is safe to send again |
| `GET /plugins/:pluginId/views/:viewId` | `screen` or `settings`. A **read** by contract — `isReplayable` lets the transport repeat it |
| `POST /plugins/:pluginId/actions/:actionId` | Press something. Refused unless the manifest declared that action |

All seven answer `503 plugins_unavailable` where the daemon was built without a plugin
host or started with `REEMOAT_PLUGINS=0`, and the four that mutate — both installs,
remove and the state switch — answer `409 plugin_busy` while another one is in flight,
since one mutation at a time is a property of the whole daemon rather than of a plugin.
A first install answers `201` and an update answers `200`; `replaced` on the body is
which of the two it was.

`POST /plugins/source` is the **only** route on this daemon that reaches the network on
its own behalf, and it does so to one hardcoded host. Its refusals from the far end are
`502 plugin_source_not_found` (that repository and commit are not there, or it is
private) and `502 plugin_source_unavailable` (anything else, including a redirect) —
`502` rather than `400` because nothing about the request was wrong, and rather than
`503` because this daemon is not the thing that is unwell. A malformed `repo` or
`commit` is `400 plugin_source_invalid` and never opens a socket.

Both of the last two answer through one plugin, so both carry its failures:
`503 plugin_unavailable` (not running), `504 plugin_timeout` (did not answer inside the
invoke deadline), `503 plugin_overloaded` (already answering as many calls as the channel
holds in flight), `413 plugin_request_too_large` (what was sent does not fit one IPC
message — the remedy is to send less, which is why it is neither a timeout nor a
`502`: nothing downstream answered, because nothing reached the child) and `502
plugin_failed` for anything the plugin's own code raised.

### Files

| | |
|---|---|
| `POST /sessions/:id/uploads` | Streams to disk against a 100 MiB bound, a 1 GiB per-session budget and a 300 MiB / 5 min rate window (`429 upload_rate_limited`, with `Retry-After`) |
| `GET /sessions/:id/uploads/:uploadId` | Read an upload back, by the id the prompt named it with |
| `GET /sessions/:id/files` | Read a file back out of the workspace |

### Another machine's agents

A **link capability** reaches these and nothing else: its one scope, `session:message`,
is refused by every other route, and a person's capability — which never carries it —
is refused by these. Minted by this machine's own Authority for the other machine's
key, and delivered to that machine by its owner's app. `.claude/rules/agent-messaging.md`.

| | |
|---|---|
| `GET /peer/agents` | The sessions here another machine's agents may reach, as the rows `list_agents` shows: a folder's name, never its path. `403 not_a_link` for a capability that is not one, `403 messaging_off` while agent messaging is off here — `REEMOAT_PEER_MESSAGES=off` or the owner's switch — and `403 messaging_isolated` while this machine keeps its sessions to each other (Q2.244) |
| `GET /peer/tasks` · `GET /peer/projects` | This machine's board as `list_tasks` prints it, and where work can run here as `list_projects` does: the agents a launch would find and the folders sessions and tasks have used, **as paths**, since a task proposed for this machine has to name one (Q2.259). Refused exactly as `GET /peer/agents` is |
| `GET /peer/board` | The board this machine runs, for a linked machine behind it. Every board answer between daemons carries `boardRevision` and `boardHash`. Q2.266 |
| `POST /peer/board` | A board a linked machine just took, `{revision, hash, text}`, kept only where it is the newer: `{adopted, revision, hash}`. Q2.270 |
| `POST /peer/tasks/:id/handoff` · `GET /peer/tasks/:id/code` · `POST /peer/judge` | A task's run moving here at a higher epoch; its code since a commit, as a git bundle in 512 KiB pieces; a role asked here for another machine's board. A link capability with `task:handoff`, and tasks moving on this machine (`403 tasks_stay`). Q2.269 |
| `POST /peer/messages` | `{id, from: {ref, name, harness, hops}, to, message, notify}`. **A refusal rides a `200`** as `{ok: false, code, message}`, because the sending agent reads it: the codes are the ones `send_message` answers with. The sending machine is the one the capability names, never the body; the same `id` from one link is delivered once |
| `POST /peer/notices` | That a session there went idle or ended without answering, for a message this machine sent with `notify`. `202`, or `409 unexpected_notice` for one nothing here asked for — a link cannot wake a session by claiming to answer it |
| `PUT /peers/links` | `machine:admin`. The link capabilities this machine holds for reaching others, written whole by the owner's app exactly as the control plane minted them, with the control plane's `messaging`, `isolated` and `policyAt`: a `policyAt` older than the one held changes neither flag, only the links, and an absent flag leaves the held one alone. `self: {name}` is what its owner calls this machine, which a board's `on` names it by (Q2.274). It answers `messaging: {policy, isolated, env, policyAt}`, and an answer without it is a daemon that cannot switch its own sessions off (Q1.654). Nothing reads the links back (Q3.676) |

### The devices this machine knows

Every key that has opened an encrypted channel here, and the lock that turns that list
from a journal into the only way in. `machine:admin` throughout. The control plane is
not asked and cannot write a row: the list lives in this daemon's database and travels
only inside the channel. Loopback is outside it — a request with no channel has no key.
`.claude/rules/e2ee.md`, Q1.655.

| | |
|---|---|
| `GET /devices` | `{lock, lockedByHand, localOnly, fingerprint, you, devices}`. `lockedByHand` is false where the machine turned the lock on by itself (Q1.668). Each row is a key: who it said it was, when it was first and last seen, whether it is `known` or `pending`, and the **code** a person compares with the waiting device's own screen before letting it in. `you` is the asking capability's own key, so a list can mark its own row. `fingerprint` is this machine's, as it prints it at start |
| `PUT /devices/lock` | `{on, device?, localOnly?}`. On, a key not already `known` is refused the channel with `device_not_approved` and filed as `pending`, whatever the control plane signed for it. `device` is the caller's own `{publicKey, name, platform}`, taken only if that key is the one its capability was issued to (`400 invalid_device` otherwise, changing nothing), so whoever turns the lock on stays in even when it arrived over loopback and no channel ever recorded it. `409 lock_needs_loopback` from a daemon whose `REEMOAT_HOST` is not loopback: the lock covers the relay alone. `localOnly: true`, only with the lock on, also takes this machine off the relay: no stream is served and what was open ends, while the same computer goes on reaching it over loopback; left out it stays as it is, and letting any device in or `on: false` clears it (Q1.666). Every answer about devices carries `localOnly`, and so does `GET /health`, where it is there only while true |
| `POST /devices/:id/approve` | Lets a waiting key in. `:id` is the row's id **or its code**, which is what `pnpm client devices approve` is given. `404 device_not_found` |
| `POST /devices` | Lets a key in before it has asked: `{publicKey, name, platform, ref?, kind?}`, where `ref` is the id the control plane knows it by and `kind` is `device` or `machine`. `201` with `{added, id}` and the list, `400 invalid_device` for anything else. Whoever may approve a waiting key may name one |
| `DELETE /devices/:id` | Forgets a key and ends every channel open on it. One that was let in, or that has never come, stays out until it is let in here again, whatever an app says of it elsewhere (Q1.668); one that was only waiting may still be approved. `200 {removed: false}` for an id nothing answers to, since the transport replays a `DELETE`. `409 own_device` for the key the request itself rides on: removing it would end the channel carrying the answer |

`GET /sessions` also carries `devicesPending` while the lock is on and something is
waiting, so the app every device already runs notices a request on the poll it already
makes. Only a caller holding `machine:admin` is told, since nobody else can answer the
request, and the field is absent where the list cannot be read.

A row's name is what the device called itself, with anything unseen and anything shaped
like a code or a fingerprint taken out (Q1.656); a name left empty is `null`.

---

## The control plane — 105 routes

Holds the accounts, the machines, the grants and the fleet's signing key.
`pnpm cpctl` drives it.

### Public — above THE LINE

The auth gate is **positional**: one `app.use("/v1/*", callerAuth(db))` sits after
these, so a new route is private by doing nothing. "Public" is not
"unauthenticated" — `/v1/enroll` and `/v1/provision` carry a credential in the
*body*, which is why each brings its own throttle namespace.

| | |
|---|---|
| `GET /health` · `GET /v1/jwks` | Liveness, and the public keys every daemon verifies tokens against |
| `GET /v1/machine` | Which machine a tunnel key is, for a service a daemon dials besides the relay: `{id, name, owner: {id, name} \| null}`. The key is the credential, as `Authorization: Bearer`. `401 invalid_machine_key` for an unknown or revoked key or a revoked machine, `403 owner_disabled` and `403 machine_over_limit` where the relay refuses the dial |
| `GET /v1/instance` | What this instance allows, its plugin catalogue address (`plugins.catalogue`, `null` on an instance with no market), where it publishes a build of the app (`app.download`, `null` on one that publishes none), whether it publishes the built-in legal documents as its own (`legal.documents`, `false` on an instance that has not claimed them **and** on one predating the field) and its AGPL §13 source offer |
| `POST /v1/login` | A name **or a confirmed email address**, plus a password, for a bearer session token — not a cookie; nothing here is ambient. Throttled on the submitted identifier and the caller's address |
| `POST /v1/enroll` | A daemon's one and only control-plane request, ever. Beside the signing keys it answers `root`, the key that vouches for later key sets, and `keyset`, the live root's newest statement: `null` where there is none (no root yet, or a root handed over that has not signed one), and both absent from an instance predating them. `deviceLock` is true for a machine hidden from its owner's devices: the daemon turns its device lock on before it dials |
| `POST /v1/provision` | Add a daemon for somebody else. Takes a `pk_`, not an account |
| `POST /v1/register` · `POST /v1/register/confirm` | Sign up, then prove the address. A taken name answers 409; a taken address does not. Where the instance publishes legal documents (`legal.documents`), `acceptedTerms: true` is required and its absence answers `400 terms_not_accepted`; nothing about the acceptance is stored |
| `POST /v1/forgot` · `POST /v1/reset` | Mailed recovery. `forgot` answers identically for known, unknown and unverified |
| `POST /v1/login/second` · `POST /v1/login/second/passkey` | The second step. Where the account has a second factor, `/v1/login` and `/v1/google/finish` answer `403 two_factor_required` with `detail: {challenge, methods, expiresAt}` and no session: ten minutes, five tries, bound to that attempt. `{challenge, method: "totp"\|"recovery", code}` or `{challenge, method: "passkey", ceremony, credential}`, the latter's options from `/passkey`. `403 invalid_code` or `passkey_failed` with `detail.triesLeft`, `two_factor_challenge_expired`; wrong tries count against the account's own throttle. `POST /v1/reset` on such an account changes the password and answers `two_factor_required` |
| `POST /v1/passkey/begin` · `POST /v1/passkey/finish` | Sign in by passkey alone: `{ceremony, options}`, then `{ceremony, credential, device?}`. Only where the server is at an https name or localhost (`409 passkeys_unavailable`) |
| `GET /v1/google/start?to=#/…` · `GET /v1/google/callback` · `POST /v1/google/finish` | With `REEMOAT_CP_GOOGLE_CLIENT_ID` and `_SECRET`; `/v1/instance` says `signIn.google`. Start redirects to Google with `state`, `nonce` and PKCE and sets an HttpOnly cookie for that browser; the callback answers `/#google=CODE&to=…` (or `google_error`, `google_linked`, `google_proof`), and `finish {code, device?}` from the same browser turns the code, good for a minute, into a session like `/v1/login`. An account is found by its linked Google identity, else by a **confirmed** address (`email_unconfirmed` otherwise), else made where registration allows (`signup_prohibited`) |
| `POST /v1/internal/accounts` | For the team server, which holds nobody's credential: `{ids}` (up to 200) answers `{live}`, those that exist and are switched on. `Authorization: Bearer $REEMOAT_CP_TEAM_KEY`; `404` with the variable unset, and the front never forwards it |

### Your own account

Eight acts ask for the **current password** whichever credential presents, a session or an API key:
changing the password or the address, minting a key, retiring another device, ending another sign-in,
deleting the account, sharing a machine with another account, and making another admin. Without it the answer is `400 password_required`, with a wrong one
`401 invalid_password`, which is about the body and never about the credential. An account that has no
password is asked for none (Q1.667).

| | |
|---|---|
| `GET /v1/me` | Who this credential is, and what it may reach, with `permissions: {agentMessaging}` — the account's switch, and `apiKey` — the key asking, its `bound` and `keySetAt`, `null` for a session |
| `POST /v1/me/password` | Requires the current one, even under a valid session |
| `POST /v1/me/delete` | Your own account, irreversibly: `{currentPassword}`, required whenever the account has a password, whichever credential presents. Everything `DELETE /v1/admin/users/:id` removes, with your machines revoked and reported as `machinesRevoked`. `409 last_admin` for a server's only enabled admin, `401 invalid_password` for a wrong password — about the body, not the credential |
| `GET` · `DELETE /v1/me/sessions` · `DELETE /v1/me/sessions/:id` · `DELETE /v1/me/sessions/current` | Where you are signed in. Ending another sign-in, or the others all at once, takes `{currentPassword}`; ending your own takes nothing. Each row names the **device** it belongs to where there is one, and falls back to what the `User-Agent` says where there is not |
| `GET` · `POST /v1/me/devices` · `DELETE /v1/me/devices/:id` | The installations registered on this account. A **device** is not a session and not a credential: a session is one bearer token with an expiry, a device is the computer or phone that keeps producing them, and holding its id proves nothing — it is read only after a session token has already resolved. Registering binds the caller's current session, adopts an id it already holds, answers the device a session **already has** whichever id it names (Q1.667), and **ignores one it does not**, or one that holds another key than `publicKey` (Q1.668), rather than refusing (an id that was retired would otherwise close a sign-in loop with no exit); it refuses an API key with `409 device_needs_session`, because a key has no session for a device to hang off, and `409 device_limit` at the cap — a **refusal** rather than an eviction, so that somebody holding one live session cannot sign every device of the owner out. `POST /v1/login` carries the same block optionally and answers `deviceId`. The listing includes **recently retired** rows, because the question it exists to answer is usually asked after something has gone wrong. Retiring one ends every session bound to it and **no other device's**, and takes `{currentPassword}` unless it is the device asking; one still waiting to be approved is retired from an approved device with none. `404 device_not_found` covers "no such device" and "not yours" alike. Every row carries `approved`, and `publicKey`, which is `null` on every row but its own to a device still waiting. Devices are **not** an authorization subject — a grant is `(user, machine)`, so every device of one person reaches the same fleet — and `relay/authorize.ts` reads no device row, so a revocation stops that installation here on the next request and leaves a machine token already minted alone for its remaining ~300s. `SECURITY.md` carries the windows |
| `GET` · `POST /v1/me/keys` · `DELETE /v1/me/keys/:keyId` | API keys. Minting takes `{currentPassword}`. A row says whether it is `bound` and since `keySetAt`, never to what |
| `PUT /v1/me/keys/current/binding` | `{publicKey, replace?}`: the X25519 key the **asking** API key dials with, so the capabilities it mints name it (Q1.661). The same key again changes nothing; another is `409 key_bound_elsewhere` with `detail.keySetAt` unless `replace: true`; a session gets `409 binding_needs_api_key`. A revoke ends it with the key |
| `PUT /v1/me/permissions` | `{agentMessaging?, tasksMove?}` for every machine you own, answering it with `policyAt`. Off revokes every live link either end of which is yours, in the same write, so the relay refuses the next message between two machines before either daemon hears. Each machine's own switch is kept under it. Q1.654 |
| `PUT /v1/me/email` · `POST /v1/me/email/verify` | The address is the recovery channel, so changing it takes `{email, currentPassword}` |

#### How you get in

A **session** only: an API key answers `403 session_required`. A change to the ways in takes `proof`:
`{kind: "password", password}`, `{kind: "totp"\|"recovery", code}`, `{kind: "passkey", ceremony, credential}` or
`{kind: "google", code}`. With a second factor on, only the factor kinds are taken; else the password; else
(no password) a fresh Google sign-in. A missing or wrong kind is `403 proof_required` with `detail.methods`.

| | |
|---|---|
| `GET /v1/me/security` | What is on: password, second factor and recovery codes left, passkeys, the linked Google account, the picture's version |
| `POST /v1/me/proof/passkey` | Options for proving a change with a passkey |
| `POST` · `DELETE /v1/me/two-factor/totp` · `POST /v1/me/two-factor/totp/confirm` | Set up an authenticator (`{secret, uri}`, on after one right code) and remove it. Needs `REEMOAT_CP_SECRET_KEY` (`409 two_factor_unavailable`). The first factor answers ten `recoveryCodes`, once |
| `POST /v1/me/two-factor/recovery-codes` · `POST /v1/me/two-factor/disable` | New codes; turn the second step off, authenticator, passkeys and codes together |
| `POST /v1/me/passkeys/begin` · `POST /v1/me/passkeys` · `PATCH` · `DELETE /v1/me/passkeys/:id` | Register (up to 20), rename and remove |
| `POST /v1/me/google/start` · `DELETE /v1/me/google` | `{purpose: "link"\|"proof", proof, to}` answers `{url}`; unlink. The last way in cannot be removed (`409 last_way_in`). An account with no password sets one only by the reset letter (`409 password_by_reset`) |
| `PATCH /v1/me` | `{name}`, by the same rules as at sign-up, three changes a day; `409 name_taken` |
| `PUT` · `DELETE /v1/me/picture` · `GET /v1/pictures?ids=` · `GET /v1/users/:id/picture?v=` | The body is the image itself: PNG, JPEG or WebP by its bytes, 1 MiB at most. The list answers the version of each who has one |

### Machines and tokens

| | |
|---|---|
| `GET` · `POST /v1/machines` · `PATCH /v1/machines/:id` | The machines you own: list, add, rename. Each listed machine carries **`enrolledBy`**, whose enrollment code it enrolled with where that was not yours: a display name, or `"a provisioning key"` (`POST /v1/provision` needs no account, only `REEMOAT_CP_PROVISION_KEY`, so it is the most alarming answer rather than the absent one), or `"a deleted account"` where the enroller's account has gone since, or `"somebody this control plane did not record"` for a machine that enrolled before the column existed — which on an upgraded instance is every machine, and is named rather than folded into the absent case. **Absent or `null`** is your own code, a machine that has never enrolled, or a control plane too old to send the field. It names who **minted** the code, never who redeemed it: `POST /v1/enroll` is public and a daemon presents no account, so a leaked code of your own reports you. It is the disclosure for a substitution no refusal closes; `SECURITY.md` carries the argument and the limits. A machine you own also carries `agentMessaging`, what is in force (the account's switch and its own), `agentMessagingMachine`, its own, and `agentMessagingIsolated`; none is on a machine shared with you. Every listed machine also carries **`key`**, its machine key as `POST /v1/tokens` would name it: `null` for one that never announced a key, absent from an older control plane. One you own also carries **`visibility`**, `{mode: "all" \| "listed", devices, agents}`. Yours that are not shown to the asking device are not in `machines` at all: they are in **`hidden`**, `[{id, name, lastSeenAt}]`. `POST` takes `private: true`, which shows the machine to the device asking and to no other (`409 device_required` from a sign-in that names none). The listing carries **`approval`**, `{approved, waiting}`, beside the machines |
| `GET` · `POST /v1/me/approvals` | Who is waiting to be let in to your machines, and what lets one in (Q1.668). `GET` answers `{approved, waiting, made}`: whether the device asking has itself been approved, those that have not, as `{ref, kind: "device" \| "key" \| "machine", name, platform, publicKey, since}`, and what the device asking has already said of others. `POST` takes `{ref, publicKey, vouches: [{machine, machineKey, at, mac}]}`, at most one a machine, and marks `ref` approved. Each `mac` is keyed with a secret only that machine and the approving device can compute, so this service stores it and hands it on and can neither make nor change one. `409 device_required` for an API key or a sign-in with no device key, `403 device_waiting` from a device that is itself waiting, `404 approval_not_found`, `409 approval_key_changed` where `publicKey` is no longer the key it holds. The mark opens nothing: the machine checks the vouch, shown to it inside the channel |
| `PUT /v1/machines/:id/visibility` · `POST …/visibility/me` | Which of your devices a machine of yours is shown to. `{mode?, devices?, agents?}`: `devices` are device ids and API key ids of your own (others are dropped, and the device asking is always kept), `agents` whether agents on your other machines may message its own (`null`: only while it is not hidden; off revokes the links that target it). Answers `{machineId, visibility}`. `/me` adds the device asking and nothing else. A device waiting to be approved may only show one to all: anything else is `403 device_waiting`. From a device it is not shown to, every route under a machine answers **`403 machine_hidden`**, except `/me` and `POST …/revoke`. This decides what is shown; who may enter is the machine's own lock (`PUT /devices/lock`) |
| `POST /v1/machines/:id/enrollments` | Mint a single-use code; minting burns the previous |
| `POST /v1/machines/:id/revoke` | Retire one, which gives its slot back to the limit |
| `GET` · `PUT` · `DELETE /v1/machines/:id/grants` | Share a machine **you own**, and take it back; sharing takes `currentPassword`. A grant is **full access** to the machine, so this is the owner's verb: the admin routes that wrote one are deleted. Addressed by user id — there is no directory an ordinary account may read, so the other person reads theirs off `GET /v1/me`. `404 machine_not_found` for one you do not own, which is the anti-mapping rule rather than a lie; `409 grant_is_owner` for your own grant on both writes (narrowing it would take `machine:admin` off your own hardware, removing it would hide the machine from its owner — retiring it is the verb for that); `404 user_not_found`; `409 user_disabled` for a suspended account, which would otherwise become live the moment somebody re-enabled them; `400 bad_request` for a `userId` that is missing on either verb; `404 grant_not_found` on an unshare that removed nothing |
| `DELETE /v1/machines/:id/grants/me` | **Give up a share somebody made to you.** The three routes above all resolve through ownership, so a grantee could reach none of them — and a share is written for any `userId` with no consent asked, so what somebody can do to you unasked now has something you can do about it. Your own grant only, and there is no `userId` parameter: the caller is the subject, and a route that took an id would be `DELETE /v1/admin/grants` under another name. `409 grant_is_owner` on a machine you own, because `GET /v1/machines` joins `grants` and an owner without one owns a machine in no list — retiring it is the verb for that; `404 grant_not_found` for both "no such grant" and "no such machine", which is the same anti-mapping rule |
| `POST /v1/tokens` | The short-lived capability the app spends on one machine. Quota is checked **after** the grant is proved. The answer is also **how a client learns where that machine is and what it will answer as**: `machine.relayUrl`, `machine.relayOnline`, and `machine.key` — the machine's X25519 static, which is IK's precondition and therefore the thing without which no channel can be opened at all. `null` there means a machine that has not dialled since it learned to announce one, and the client turns that into a sentence about updating it rather than into a session without it: there is no mode to fall back to. A route and a key are the same kind of fact — *how to reach this thing* — so they are minted together rather than fetched twice and left to disagree. **`409 device_key_required`** refuses a signed-in installation that has registered no device key: a capability minted for it could not open a channel, so the answer is a refusal with a remedy rather than a credential that fails later about the wrong thing. An **API key** bound with `PUT /v1/me/keys/current/binding` is minted with `cnf` for its key and `dev` set to its own id, which is what a script reaching a machine from anywhere spends (`pnpm reemoat`, below). One never bound is minted **without** one: it works over loopback and is refused by any daemon it reaches on a channel. `403 machine_hidden` for a machine of yours not shown to the device asking. **`vouches`**, `[{by, at, mac}]`, is what the account's devices said of this key to this machine: a client shows it in the hello, and a daemon under the lock lets a new key in on it (Q1.668) |
| `POST /v1/machines/:id/links` | **Let one of your machines' agents message another's.** `POST` is asked of the **source**, which must be yours (`404 machine_not_found` otherwise, grantee or not), enrolled (`409 machine_not_enrolled`), keyed (`409 machine_key_missing` — the link is bound to that key) and switched on (`403 machine_over_limit` / `owner_disabled`). It answers one link per **other** machine you own that is enrolled, keyed, live, granted to you and within your limit — `{links: [{id, token, expiresAt, target: {id, name, key, relayUrl}}]}`, an empty list when there is none — finding the live `lk_` row or writing one, and minting each a fresh capability every time: `aud` the target, `sub` you, `scp` exactly `["session:message"]`, `cnf.jkt` the **source machine's** key from this service's own pin, `lnk`/`src`/`srcl` naming the link, the source and your label for it, and **90 days** of life, since revocation is the relay reading the row on every channel rather than expiry. Nothing about it is a grant, and no grant ever carries that scope. The app hands the answer to the source's daemon; the Authority holds no message. Nothing lists or removes one link: switching the machine off or isolating it revokes every link it is either end of, and the relay refuses a revoked link's next channel as `404 machine_not_found` (Q3.676). The answer also carries `messaging`, `isolated` and `policyAt`: a source that is off is answered `{links: [], messaging: false}` and one that is isolated `{links: [], messaging: true, isolated: true}`, both before its key is asked about; `machine_key_missing` carries `{messaging, isolated, policyAt}` in its `detail` for the app to hand over with an empty set; a target that is off or isolated is left out. Q7.150, Q1.654 |
| `PUT /v1/machines/:id/permissions` | `{agentMessaging?, isolated?, tasksMove?}` for one machine you own, at least one of them (`404 machine_not_found` otherwise), answering its own two values and `policyAt`. `isolated` keeps its sessions to each other while messaging is on there, and is kept while it is off. Off or isolated revokes every live link it is either end of, in the same write. Q1.654 |

### Admin

Everything below `/v1/admin` requires an admin, and an account that owes a
password change is refused all of it by a second positional gate.

| | |
|---|---|
| `GET` · `POST /v1/admin/users` · `DELETE /v1/admin/users/:id` | `isAdmin: true` takes `currentPassword`. Delete is irreversible; disable is not. Somebody else's account only: your own is `POST /v1/me/delete` |
| `POST /v1/admin/users/:id/disable` · `/enable` · `/invite` | Suspend and restore an account, or mail an invitation |
| `PUT` · `DELETE /v1/admin/users/:id/machine-limit` | The commercial limit, per person |
| `DELETE /v1/admin/users/:id/two-factor` | For somebody locked out: turns their second step off, ends their sessions and writes a log line. Not your own (`409 cannot_disable_self`). The user list says `twoFactor` |
| `GET` · `POST · PATCH /v1/admin/machines[/:id]` | Every machine in the fleet, whoever owns it |
| `POST /v1/admin/machines/:id/enrollments` · `/revoke` · `PUT /v1/admin/machines/:id/owner` | Mint a code, revoke a machine, adopt an ownerless one. **The enrollment mint refuses a machine that is enrolled and has an owner *or grantees*** (`409 machine_enrolled`) — redeeming a code retires the running daemon's tunnel key, so it would replace somebody's machine rather than read it; its owner mints their own. **The owner route refuses a transfer away from a live owner** (`403 machine_owned`), and refuses adopting an ownerless machine somebody holds a grant on unless they are the one being handed it (`403 machine_granted`) — so what it adopts is a row nobody depends on, and what it re-labels is a machine for the owner it already has. Adopting burns that machine's outstanding codes and says how many |
| `DELETE /v1/admin/machines/:id/machine-key` | **Unpin a machine's static key.** A machine's X25519 key is pinned on first sight and a *different* one on a later dial is refused, which is the right answer for a substituted machine and the wrong one for a daemon whose database was legitimately rebuilt — so this is the operator's undo, and the only one. Idempotent, with `cleared` saying whether a row actually changed rather than turning the second attempt into an error. It returns `previousKey`, deliberately: it is a public key, this route is admin-only, and this is the only moment anybody can write down what *was* pinned, so refusing it would mean repairing a mismatch also destroys the evidence of what the mismatch was. `403 machine_revoked` for a revoked machine, which dials nothing and therefore has no pin to repair |
| `GET /v1/admin/grants` | Who holds what, paged. **The `PUT` and `DELETE` are deleted** — a grant is full access to a machine that runs agents as its owner, and an admin writing one for a machine they do not own was one request from that. Sharing is `PUT /v1/machines/:id/grants`; the read is kept, because an operator who cannot see this table cannot answer "why can this person reach that machine" |
| `GET` · `PUT /v1/admin/settings` · `POST /v1/admin/settings/test` | Env-seeded, database-owned; the answer says which side won |
| `GET /v1/admin/mail` · `POST /v1/admin/mail/:id/retry` | The outbox, and pushing a stuck message again |
| `GET` · `POST /v1/admin/signing-keys` · `DELETE /v1/admin/signing-keys/:kid` | Rotate publishes **both** and the **oldest** goes on signing (`signs` in the listing); retiring it is the switch. The `POST` and the `DELETE` answer the `statement` now in force, or `null` where the root is off this host and somebody has to sign one; the `GET` answers the key rows alone, and the statement is on `GET /v1/admin/root`. The `POST` refuses `409 too_many_keys` once sixteen are active, which is as many as a statement may name. The `DELETE` refuses `409 machines_behind` (with `detail.behind`) while a dialled-in machine has not been offered the statement naming the key that would sign next, unless it carries `?force=1`, which is for a leaked key. The `DELETE` also answers `behind`, the machines dialled in that had not been offered the statement naming the key that signs next, and refuses `409 statement_stale` where an off-host root has not stated that key at all |
| `GET` · `POST /v1/admin/root` | The root that vouches for the signing keys: its public half, whether its private half is on this host (`online`), and the statement in force with whether it is `current`. `POST {jwk, handover?}` hands the root to a key made elsewhere: this host then holds no private half of it and erases the old one's. `handover` is required only when the root being left is itself off this host (`409 handover_required`) |
| `GET /v1/admin/keyset/draft` · `POST /v1/admin/keyset` | What an off-host root signs next (`{iss, v, keys}`), and installing the result. Refused unless it is the live root's signature, a version above the newest, and names **exactly** the active keys, by id and by key (`409 keyset_mismatch`): a statement that left the signer out, or named it over other key bytes, would darken the fleet |
| `GET` · `POST /v1/admin/provisioning-key` | Minting is the only verb; nothing ever draws the key |
| `GET /v1/admin/relay` | Which tunnels are up, and how long an offline machine has been that way |
| `GET /v1/admin/fleet` | What every machine is *running*, connected or not — the daemon build, the protocol it agreed, which build of each agent CLI it would launch (`agents`, harness → version, as of its last dial; `null` from a daemon older than the field), and the key-set statement it held when it dialled (`keyset`, so one dial behind what it holds now; `null` from a daemon that does not say), beside the statement in force. The inventory a protocol change, an agent rollout or a key retirement is planned from |

### Outside `/v1`

| Route | What it is |
|---|---|
| `GET /install.sh` | The one-line installer — `deploy/bootstrap.sh` with **this instance's own origin** substituted in and shell-quoted, so a self-hosted control plane hands out a script that points at itself. Unauthenticated by path rather than by position: `callerAuth` is mounted on `/v1/*` and has never seen anything outside it. `text/plain`, so it can be read in a browser before it is piped into a shell; `no-store`, because the body varies by `Host`. A missing file is a 404, not a 500. `REEMOAT_CP_INSTALL=0` turns it off |

**`GET /register` · `/confirm` · `/forgot` · `/reset` · `/verify` · `/terms` ·
`/acceptable-use` · `/privacy` · `/app`** serve the **gate** — a page each, from
`packages/web/dist-gate`, which is in the image and served by this same process.
Not an SPA fallback: the list is closed, and every other path answers the error
envelope. That is what makes these nine addresses the whole of what a browser can
reach.

The gate exists because its flows have nowhere else to land: `/confirm`, `/reset`
and `/verify` are opened by a **mail client**, in a browser, and `POST /v1/forgot`
is the only remedy this service has for a forgotten password. `/app` is where every
one of them ends — the page that says the product is an app and, where
`REEMOAT_CP_APP_DOWNLOAD_URL` names one, offers the build.

⚠ **Nothing serves the app, and there is no variable that would.** A browser holds
no device key, so it cannot open the encrypted channel a daemon is reached through —
it could load the app and reach no machine at all. The gate's list above is closed:
an address outside it answers the error envelope, whatever the method. Q1.649.

## From a script — `pnpm reemoat`

Your own logic — a CI job, a cron, a server of yours — creates and moves tasks on any machine of
yours with an API key, from anywhere. **It goes the app's way, not around it**: the client in
`packages/cli` makes a device key on first use, binds it to the API key
(`PUT /v1/me/keys/current/binding`), and opens the same encrypted channel through the relay the
app opens. The Authority sees which machine and a public key; the relay carries bytes it cannot
read; **a brief reaches nobody but the machine**. Q1.661, Q4.131.

```bash
export REEMOAT_SERVER=https://<the address you sign in at>  REEMOAT_API_KEY=rk_…  REEMOAT_MACHINE=<id or name>
pnpm reemoat machines
pnpm reemoat task add --cwd '~/code/app' --agent claude --brief 'Fix the flaky test' --key ci-1234 --start
pnpm reemoat task wait <id> --until review,done --timeout 3600
pnpm reemoat task move <id> --to done
pnpm reemoat board > board.yaml; pnpm reemoat board put board.yaml --revision <n>
```

- **The daemon's own routes, unchanged**: `POST /tasks`, `PATCH`, `/start`, `/move`, `/comments`,
  `GET /tasks`, `GET`/`PUT /board`, with the grant's scopes there. The library is
  `reemoat({server, apiKey})` → `tasks`, `board`, `machines()`, and `request()` for any other route.
- **A `key` makes a create safe to send again**: the same key answers the task it made
  (`existing: true`). The client makes one when none is given, and retries only what is safe to.
- **Quote a `~`** in `--cwd`: the machine expands it, and an unquoted one is your own shell's home.
- **Turn the machine's lock on** where a script reaches it (`pnpm client devices lock`, or the app):
  a key that leaked then reaches nothing. A new script waits as pending with a code; it prints the
  same code, exits 3, and is let in from the app's device list or with
  `pnpm client devices approve <code>`. Nothing was sent.
- **One API key per installation.** A second one with the same key is `key_bound_elsewhere`;
  `reemoat device rebind` moves the binding, after which the first stops reaching machines.
- **For CI**, `reemoat device export` prints `REEMOAT_DEVICE_KEY` to keep as a secret beside the
  API key, approved once; `REEMOAT_MACHINE_KEY` pins the machine before first contact. Keys
  otherwise live in `~/.config/reemoat` (`REEMOAT_CLIENT_HOME`), one per server and account, `0600`.
- **Exit codes**: 0 done, 1 refused, 2 usage, 3 waiting to be let in, 4 the machine's key changed
  (`reemoat machines trust <m> --fingerprint <fp>` after comparing it), 5 unreachable, 6 a wait ran
  out. `--json` puts answers and errors on stdout.

| What is revoked | When the script stops |
|---|---|
| The API key | its next request to the Authority; a token already minted, ≤ 300 s + 60 s |
| The key's device row on the machine (`pnpm client devices remove`) | at once, open channels included |
| Over loopback (`REEMOAT_URL`) | ≤ 360 s, as a plain bearer |

## What is served to a browser

| | Serves | Reached by |
|---|---|---|
| **Every deployment** | the API, the relay, and the **gate** at nine addresses | the Reemoat app; a browser for sign-up and recovery |

**One row, and that is the change.** There was a second — a checkout naming a built
app bundle — and it is deleted with `REEMOAT_CP_WEB`. The desktop app carries its own
copy of the interface, compiled into the binary, and **never downloads one**;
`docs/NATIVE.md` records how that invariant is held and what asserts it.

⚠ **`mail.public_url` must point at whatever serves the gate.** The confirmation,
reset, verify and invitation links are built from it, and they are opened in a
browser — so pointed at something that does not serve those nine addresses they
land on the error envelope. `GET /v1/admin/settings` reports it as a problem when
it points at a control plane serving none, and the gate itself takes a **pasted
link or code** for the case a mail client rewrites the URL and drops the fragment
the token rides on.

`REEMOAT_CP_INSTALL=0` switches off `/install.sh`, the route the next machine joins
through. It is the only variable of its shape left — *either* a boolean *or* a path —
and `=1` means the built-in default, because `deploy/bootstrap.sh` really is in the
image. (A second one shared that shape without a default to mean, so `=1` resolved to
a directory called `1` and 404ed for ever. It is deleted.)
