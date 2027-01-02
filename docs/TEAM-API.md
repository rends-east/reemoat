# The team server's HTTP API

For scripts. The product behind it is described in [TEAM.md](TEAM.md). There is a ready client in `packages/cli`.

## Basics

**Authentication.** Send `Authorization: Bearer <credential>`. A person's credential is whatever the identity server
accepts: a signed-in session or a personal API key made in the app's settings. The server asks identity who it is and
keeps the answer for at most 10 seconds. Three other credentials exist, each for one use:

- a **run token** (`rt_`) is what a run's agent holds. It opens only its own workspace and only the calls marked
  `[run]` below, some with a limited set of fields, and stops working when the run ends;
- a **program's token** (`rma_`), issued after consent, opens `/mcp` only;
- a **machine key** opens the machine routes at the end.

**Errors** are `{"error": {"code": "...", "message": "...", "detail": null}}` with a matching status. What you are not a
member of, or may not see, is `404 not_found`, the same as what does not exist. `403 forbidden` means your role does not
allow it. `503 identity_unreachable` means identity did not answer. The OAuth routes answer
`{"error", "error_description"}` instead.

**Bodies** are JSON objects, at most 1 MiB; document writes 6 MiB; skill imports have their own limits; files are sent raw,
up to 100 MiB.

**Idempotency.** `Idempotency-Key` (1 to 255 characters) is read when creating a task, posting a comment, and running or
replaying an autopilot. A repeated task or comment answers 200 with `replayed: true` instead of 201. A comment key used
for another comment is `422 idempotency_mismatch`; a task key answers the task it first made, whatever is sent. Chat
messages take a `key` field in the body instead. Webhooks use the header as the delivery key.

**Paging** differs by list: `before` and `limit` (chat messages, an agent's runs, the connection log), `limit` and
`offset` (search, firings, deliveries, wake-ups, app calls), `cursor` and `limit` (archived inbox, a view's tasks),
`after` (run events), `since` (comments), `page` and `perPage` (repositories of an installation). The task list is not
paged.

**Live feed.** `POST /team/v1/workspaces/:w/tickets` answers `{ticket}`, good once and for 30 seconds. Open a WebSocket to
`/team/v1/workspaces/:w/feed?ticket=…&after=<seq>`. The first message is `{"type": "hello", "seq"}`, then
`{"type": "event", "seq", "kind", "data"}` for every change after `after`, in order and without gaps. An event you may not
see arrives as `"kind": "hidden"` with no data, so numbers stay complete. The task list answers the `seq` to start from.
Close codes: 4403 you are no longer a member, 4404 the workspace was deleted, 4409 your role changed (read everything
again), 4410 rows after `after` are no longer kept (the feed keeps 7 days; read everything again), 1008 signed out.

## How to read the lists

`W` is `/team/v1/workspaces/:w`, where `:w` is a workspace's id or slug. After the route comes who may call it:

- **anyone**: no credential;
- **person**: any signed-in person;
- **reader**: any member of the workspace, guests included, for what they can see;
- **member**: owner, admin or member; not a guest;
- **staff**: owner or admin;
- **owner**: owner.

## Server, workspaces and people

- `GET /team/v1/health` anyone. `{ok, version, database}`; 503 with both false when the database does not answer within 2 seconds.
- `POST /team/v1/workspaces` person. `{name, slug?, prefix?}`; 201, you are its owner. 403 `workspace_creation_disabled` where only the server's admins make them; 409 `too_many_workspaces` at the most one person may own.
- `GET /team/v1/workspaces` person. `{workspaces, mayCreateWorkspace}`; a workspace with a picture has `avatar.image`, its ETag.
- `GET /team/v1/me/about` person. `{about}`: what you wrote of yourself; nobody else's is served. A run's token and a key held to one workspace do not open it.
- `PUT /team/v1/me/about` person. `{about}`, up to 2000 characters; empty forgets it. The brief of a run or chat turn you start carries it, except in a bot's group.
- `GET /team/v1/me/settings` person. `{timeZone, gitName, gitEmail}`, each a string or null. A run's token and a key held to one workspace do not open it.
- `PATCH /team/v1/me/settings` person. Any of the three; empty or null clears one. 400 on a zone that is none, a name over 100 characters or with `<`, `>`, a line break or a control character, or an address that is none. A run claimed for who started it carries `author {name?, email?}`, which its machine sets as git's author and committer.
- `GET /team/v1/me/sole-owner` person. `{workspaces: [{id, name}]}`: the ones with no other owner, which deleting the account is refused for.
- `GET W` reader. The workspace; a guest gets less.
- `POST W/keys` a signed-in session, any member. `{name, days?, scopes?, currentPassword}`: an API key held to this workspace, made at identity; identity's status and body.
- `PATCH W` staff. `{name?, description?, context?, prefix?, chainLimit?, childDone?, childDoneInstruction?, quiet?, repos?, github?}`. `github.agentsAs` is `app` or `machine` and missing means `app` (else 400). `github.mergeStatus` is a started or done status or `none` (else 400 `bad_merge_status`); one repository listed twice is 409 `repo_listed`; an address holds no name and password.
- `DELETE W` owner. `{name}` to confirm; 204.
- `PUT W/avatar` staff. Raw PNG, JPEG, GIF or WebP up to 256 KiB; 204.
- `DELETE W/avatar` staff. 204.
- `GET W/avatar` reader. The image, with an ETag.
- `PUT W/pin` member. `{pinned}`.
- `POST W/leave` reader. 204.
- `GET W/members` [run] reader. `{members}`, each with `joinedAt`.
- `PATCH W/members/:u` staff. `{role, projects?}`; only an owner touches the owner role.
- `PUT W/members/:u/projects` staff. `{projects}`, a guest's list.
- `DELETE W/members/:u` staff. Only an owner removes an owner; 204. The join link ends with a removal, and the invitations the removed person made; a lowered role ends the link they made or one of a higher role, and with the right to invite their invitations; leaving ends only one's own.
- `POST W/invitations` staff. `{email, role?, projects?}`; 201. 429 `invitation_rate_limited` past 10 by one person in 10 minutes, 50 in a workspace or 6 to one address in a day.
- `GET W/invitations` staff. `{invitations}`, pending and ran out; a ran-out one carries `expired: true`. Empty to everybody else.
- `DELETE W/invitations/:i` staff. Withdraws, a ran-out one too; 204.
- `GET /team/v1/invitations` person. Those addressed to your verified email.
- `GET /team/v1/invitations/:i` person. One of them.
- `POST /team/v1/invitations/:i/accept` person. Joins.
- `POST /team/v1/invitations/:i/decline` person. 204.
- `POST W/links` staff. `{role: admin|member, hours?, uses?}`; 201 with the code.
- `GET W/links` staff. `{links}`.
- `DELETE W/links` staff. Revokes all; 204.
- `GET /team/v1/links/:code` anyone. What the link joins.
- `POST /team/v1/links/:code/join` person. Joins.

## Projects

- `POST W/projects` member. `{name, access?: workspace|private, openLead?, description?, status?, priority?, leadType?, leadId?, startOn?, dueOn?, icon?, repos?, places?, processId?, folderId?, people?}`; 201.
  `repos` is `[{url, ref?, folders?}]`, at most 20, each what `POST W/projects/:p/resources` takes (`folders` is its `sparsePaths`); a refusal of one is that route's, with `detail: {at}`, its index.
  `places` is `[{machineId, path, mode?, label?}]`, each what `POST W/projects/:p/places` takes; a refusal of one has `detail: {at, field: "places"}`.
  `icon` is one emoji (400 `bad_icon`), or null for none; every answer and event of a project has it, a guest's too.
  `processId`, `folderId` and `people` need the right their own route needs. All or nothing; the events are those of doing it one by one.
- `GET W/projects` reader. `{projects}`, each with its `folderId`; a guest is told none.
- `GET W/projects/private` owner. Private projects, to join one.
- `GET W/projects/:p` reader. The project; 404 for one the caller does not see.
- `PATCH W/projects/:p` member. The same fields but `repos`, `places`, `processId` and `folderId`, plus `people` and `dropPeople` (member ids to add and to take out); changing who sees it is for its managers.
  All in one write, by the rules of the routes that do it singly: 404 for one taken out who is not in the list, 400 `bad_people` for one in both. A person who leads it is in its list when it becomes private.
- `POST W/projects/:p/archive` member. Archives.
- `POST W/projects/:p/restore` member. Restores.
- `DELETE W/projects/:p` staff or its creator. `?tasks=keep|delete`; 204.
- `GET W/projects/:p/people` member. `{people}`.
- `POST W/projects/:p/people` manager of the project. `{people}`.
- `DELETE W/projects/:p/people/:u` manager of the project. 204.
- `GET W/project-folders` [run] reader. `{folders: [{id, parentId, name}]}`; a guest's is empty.
- `POST W/project-folders` [run] member. `{name, parentId?}`; 201. 400 `bad_name`, `parent_not_found`; 409 `name_taken`.
- `PATCH W/project-folders/:f` [run] member. `{name}`; 409 `name_taken`.
- `POST W/project-folders/:f/move` [run] member. `{parentId|null}`; 400 `parent_not_found`, `folder_cycle`; 409 `name_taken`.
- `DELETE W/project-folders/:f` [run] member. Its folders and projects move up; 204, or 409 `name_taken` and nothing moves.
- `POST W/project-folders/file` [run] member. `{projectId, folderId|null}`, a project the caller sees; the project.
- `POST W/projects/:p/join` owner. Adds yourself to a private project.
- `PUT W/projects/:p/follow`, `DELETE W/projects/:p/follow` reader. 204. `GET W/projects` says `following`.
- `GET W/projects/:p/activity` reader. `?cursor`; `{entries, next}`, newest first.
- `GET W/projects/:p/resources` reader. Repositories and links.
- `POST W/projects/:p/resources` member. Adds one; 201. The same repository at the same ref in another spelling is 409 `repo_listed`.
- `PUT W/projects/:p/resources/:r` member. Changes it.
- `DELETE W/projects/:p/resources/:r` member. 204.
- `GET W/projects/:p/places` member. `{places: [{id, machineId, machineName, label, path, mode}]}`, the project's folders on machines; `path` is null but for the machine's owner.
- `POST W/projects/:p/places` the machine's owner. `{machineId, path, mode?: in_place|worktree, label?}`; 201. `path` is absolute; `label` is the folder's name where none is given. 404 `machine_not_found`, 403 `machine_not_yours`, 409 `place_exists` (one a machine).
- `PATCH W/projects/:p/places/:l` the machine's owner. `{path?, mode?, label?}`.
- `DELETE W/projects/:p/places/:l` member. 204. A machine taken away or handed to another person loses its places.
- `PUT W/projects/:p/process` staff or its person lead. `{processId|null, statusMapping?, dryRun?}`.
- `GET W/projects/:p/checkin` member. The check-in schedule.
- `PUT W/projects/:p/checkin` member with the right to it. Sets the schedule.
- `POST W/projects/:p/checkin/run` member with the right to it. Runs one now.
- `POST W/projects/:p/checkin/silent` [run] the check-in's run. `{note}`; 204.

## Tasks, labels, properties, statuses and search

- `POST W/tasks` [run] member. `{title, description?, status?, priority?, agentId?|personId?|squadId?, projectId?, parentId?, stage?, blockedBy?, labelIds?, properties?, startOn?, dueOn?, fileIds?, start?, prAutoCompleteDisabled?}`; 201.
- `GET W/tasks` reader. `{tasks, seq}`.
- `POST W/tasks/preview` member. `{tasks: [...]}`; what would start, changes nothing.
- `GET W/tasks/:t` [run] reader. One task.
- `POST W/tasks/batch` member. `{ids, change?, addLabelIds?, removeLabelIds?, start?, dryRun?}`.
- `POST W/tasks/batch-delete` member. `{ids, dryRun?}`; your own, staff anything.
- `PATCH W/tasks/:t` [run] member. The task fields; `duplicateOf` is sent alone.
- `POST W/tasks/:t/move` member. `{status?, above?, below?, agentId?, personId?, squadId?, start?}`.
- `DELETE W/tasks/:t` its creator or staff. 204.
- `GET W/tasks/:t/timeline` reader. Comments and history.
- `GET W/search` [run] reader. `?q&closed=1&projectId&limit&offset`.
- `GET W/statuses` [run] reader. `{statuses}`.
- `POST W/statuses` staff. `{name, category, description?, color?, icon?, parking?, key?}`; 201. `icon` is `dotted`, `circle`, `half`, `quarter`, `check`, `slash`, `cross` or null (drawn by its category), else 400; every status answered has it.
- `PATCH W/statuses/:key` staff. `{name?, description?, color?, icon?, parking?, position?}`; `{archived: false}` alone restores an archived one (409 `status_taken` where a living one has its name). Of a built-in one only `{parking}` of `backlog`.
- `DELETE W/statuses/:key` staff. Custom ones only; 204. 409 `status_in_use` (tasks are in it) or `status_in_process`, both `{count, processes: [{id, name}]}`.
- `GET W/labels` [run] reader. `{labels}`.
- `POST W/labels` member. `{name, color}`; 201.
- `PATCH W/labels/:l` member. `{name?, color?}`.
- `DELETE W/labels/:l` member. 204.
- `GET W/labels/:l/count` member. `{count}`: every task that carries it, private projects' too.
- `GET W/properties` [run] reader. `{properties}`: `{id, name, type, options, position, archived, tasks}`; an option is `{id, name, color, tasks}`. A guest's counts are of the tasks they see.
- `POST W/properties` staff. `{name, type, options?}`; 201. `type` is `select`, `number`, `date`, `text`, `checkbox`, `person` or `link`; `options`, of a select, are `{name, color?}`.
- `PATCH W/properties/:p` staff. `{name?, options?, position?, archived?}`; `options` is the whole list in order, a held one by its `id`. `409 option_in_use` with `{id, name, tasks}`.
- `DELETE W/properties/:p` staff. Of an archived one, with its values; 204.

A task's `properties` is `{<id>: value}`, only what is set of the living ones: an option's id, a number, `YYYY-MM-DD`,
text, `true` or `false`, a member's id, or an http or https address. Create, change and `batch` (in `change`) take the same,
and `null` clears one; a property may also be named, a select's option by name, and a person by address or name. At most 20
living properties. A view names one as `prop:<id>`.

## Comments

- `GET W/tasks/:t/comments` [run] reader. `?thread&since`.
- `POST W/tasks/:t/comments` [run] reader. `{text, parentId?, kind?, suppressAgentIds?, fileIds?}`; a guest cannot call agents.
- `POST W/tasks/:t/comments/preview` member. `{text, parentId?, commentId?}`; who it would start.
- `PATCH W/comments/:c` its author. `{text, expectedRevision?, suppressAgentIds?, fileIds?}`. New words withdraw a waiting run that carries the comment and ask again; a run that has begun is under **Runs**.
- `DELETE W/comments/:c` its author or staff. 204. A waiting run that carries it is withdrawn and asked again for the rest. Its words leave the feed too.
- `POST W/comments/:c/pin` [run] member. Pins.
- `DELETE W/comments/:c/pin` [run] member. Unpins.
- `POST W/comments/:c/resolve` member. Resolves the thread.
- `DELETE W/comments/:c/resolve` member. Reopens it.

`POST W/tasks/:t/comments` also takes `now: [agentId]`: an agent with a running run that this comment would have queued gets the words in that run ("Add to current run"), where its machine can; otherwise the running one is stopped and the queued one says them.

## Runs

- `GET W/runs/:r` [run] reader. One run; a guest sees no text.
  `repositories` is null, or at its end what stood in the run's folder, at most 10: `[{repository: "host/owner/name", branch, commits, pushed, uncommitted}]`; a guest is told none.
- `GET W/runs/:r/events` member. `?after`; `{events, last}`, tool details masked for some.
- `POST W/runs/:r/retry` member. `{fresh?}`; 202. It takes the place of what still waits there; where that is not yours to stop, 403 `run_stop_forbidden`.
  A cancelled run has its `error` too, and a run has `firstCause`, what the first try was started for. A retry by hand
  carries the wake-up, rules, step, squad and occasion of its source.
- `POST W/runs/:r/cancel`. Stops it. A task's, a document's or an autopilot's run: the agent's owner, whoever started it or added to it (a comment or a step folded into a waiting run), owners and admins; anybody else who sees it 403 `run_stop_forbidden`. A chat's run is stopped by whoever has the chat. A run in an answer says `canStop`; the feed does not. `stopPrevious` on a move is refused the same way, and the move with it. A retried or handed-over run is a new one and starts with its own starter.
- A run ended against its starter's will leaves a system line `run_dropped {runId, reason}`; work that was not started,
  `not_started {reason, by?}`. Reasons: `invocation_not_allowed`, `project_access_revoked`, `owner_left`,
  `agent_archived`, `machine_removed`, `task_closed`, `agent_runtime_required`, `project_access_blocked`. A process step
  whose agent the mover may not start is noted `step_skipped {reason: "mover_cannot_start"|"project_access_blocked"}`,
  and the move goes through.
- A run's own `PATCH` of its task: 409 `task_closed` where the task was closed after it was queued and it has had no
  person's comment since; 409 `comment_first` where it sets `in_review` having written no comment on the task.
- A changed or deleted comment takes back a run that has begun (claimed or running) only when whoever changed it may stop that run and no other person's comment is in it; else the run goes on. A deletion then starts nothing, and an edit asks again as for a run that is over.
- Two exceptions to who may stop: taking a task from its agent, or handing its waiting run to another, withdraws a run that has not begun, for anybody who may change the task. Neither touches a run that has begun.
- `POST W/runs/:r/reassign` member. `{agentId}`; a waiting run handed over, 201 the new one. The old one is cancelled with error `reassigned` and `movedTo`. 409 `run_not_queued`, `target_already_pending`. It takes the right to stop the waiting run too: else 403 `run_stop_forbidden`.
- `DELETE W/runs/:r/events` who reads the run whole, or staff. Clears its log; the run has `logCleared: {at, by}`. 409 `run_not_finished`.
- `POST W/quick-tasks` member. `{text, agentId, projectId?, fileIds?}`; 202 `{run}`. The agent files the task; inbox kind `quick_task_done` or `quick_task_failed`.
- `POST W/tasks/:t/retry` member. `{fresh?}`; 202. Refused as a run's is.
- `GET W/runs/:r/skills/:s` [run] that run only. A skill's files.
- `POST W/runs/:r/github` [run] that run only, while it is live. `{bot: {name, email}, grants: [{token, expiresAt,
  repositories}]}`: one key an installation, an hour long, to write code and pull requests, for the repositories on
  github.com that the run may take and that are in the workspace's `repos`; `expiresAt` in milliseconds. No grants where there is nothing to give. 502 `git_unavailable` where GitHub
  does not answer; 429 past 12 asks an hour. The machine's claim says `github: true` where there is something to ask for.
- `POST W/gateway/:v` [run] a run only. One message to a remote tool server or app; 202 when there is no answer.

A run of a task or of a document ends with the agent's last words: what it said after its last tool call, or where that is
empty the last words before it. A chat's run ends with everything it said. The first message of a run tells the agent to write
the result on the task with `team_comment` before it sets the status; the words are posted for it only if it wrote no comment.

## Files

- `POST W/files` [run] reader. Raw body, `?name&doc=1&answer=1`; 201. `doc` is for members, `answer` for a chat's run. A document's file is read by its sender and by who sees a document holding it; one no document holds, by its sender and staff.
- `POST W/tasks/:t/files` member. `{fileIds}`, attaches.
- `GET W/tasks/:t/files` [run] reader. `{files}`.
- `GET W/files/:f` [run] reader. Its description.
- `GET W/files/:f/content` [run] reader, or `?ticket=`. The bytes; ranges work, `?download` forces a download.
- `POST W/files/:f/ticket` reader. A short ticket for the content address.
- `DELETE W/files/:f` its uploader or staff. 204.

## Machines and agents

- `GET W/machines` reader. Yours, the ones opened to you and the ones agents live on; a guest gets none. `usable` says
  you may put an agent on it; your own also has `access: {mode, userIds}`. To its owner and staff each has
  `disk: {free, total, held}|null`; `held` is that it takes no new work. A linked one carries `version`, and your own `update: {state, reason, wanted}` where its daemon says how it updates itself.
  One opened to you by a list of chosen people, not to everybody, carries `chosenOnly: true`; whom else it names is the
  owner's to know.
- `PUT W/machines/:m/access` the machine's owner, nobody else (404), never a run. `{mode: private|everyone|people,
  userIds?}`, per workspace; `private` (the default) and an empty `people` are the owner alone; a guest or a stranger in
  `userIds` is 400 `bad_people`. Where agents of others would lose the machine: 409 `machine_has_dependents`, `detail:
  {agents: [{id, name, ownerName}], runs}`, and nothing changes until the same body comes with `confirm: true` and
  `agents: [id]` naming exactly those. Their open runs are then cancelled with `machine_access_revoked`, their autopilots
  pause with that reason, and nothing new starts: `machine_access_denied`. The feed says `machine.changed {machineId}`.
- `GET W/machines/:m/models?harness=` who may use the machine, else 404. `{models: [{id, name}]}`, asked of the daemon
  and kept a minute. 503 `machine_offline`, 409 `machine_outdated` (the daemon cannot say), 504 `machine_silent` after
  20 seconds, 502 `machine_failed`: offer the default model then.
- `PATCH /team/v1/machines/:m` the machine's owner. `{name}`.
- `DELETE /team/v1/machines/:m` the machine's owner. 204. The machine is not let back under the same key: its owner enrols it again.
- `POST /team/v1/machines/:m/tickets` the machine's owner. `{machineToken, path}`, for a WebSocket to the machine.
- `POST W/agents` member who may use the machine (else 403 `machine_not_yours`); the maker is the agent's owner, and
  only the machine's owner may send a `cwd` (403 `folder_not_yours`). `{name, machineId, harness, cwd?, mode?, instructions?, description?, model?, effort?, args?, env?, access?, toolDetails?, maxRuns?, ...}`; 201.
  `squadId` joins the made agent to a squad you may change, in the same write.
  [run] only an import's task, and a run the person who began it asked for: `{name, machineId, harness, description?,
  instructions?, emoji?, starters?, skillIds?, model?, effort?}`; the agent is that person's, its skills wait for acceptance; at
  most 50 a task; 403 `run_forbidden` otherwise.
  `cwd` null or left out is a folder for each task.
  `access` left out is private, here and by every other way an agent is made.
  Where the agent's owner is not the machine's owner, a start needs both the agent's access and use of the machine
  (`invocation_not_allowed`, the same answers and places as an agent closed to the person). Naming in `access` somebody
  who may not use the machine, here or on `PATCH`, is 400 `person_lacks_machine`, `detail: {userIds}` (only those sent);
  the machine's owner and the agent's owner are always accepted. The agent's owner reads `lacking: [userId]`, the people
  named earlier who have since lost the machine; they may stay named.
- `GET W/agents` [run] reader. `?archived=1`; what you see depends on your right to the agent.
  Every agent, brief or whole, has `offlineSince` and `givesUpAt` (null while its machine is linked), `held: {code:
  "provider_quota"|"provider_auth", until}|null` and `whyNot: null|"archived"|"machine_removed"|"machine_closed"|"not_admitted"`
  (`machine_closed`: its owner may not use its machine, and `ready.reason` is `machine_access_denied`);
  `may.start` is false wherever `whyNot` is not null. A whole one also has `waitLimit`, changed with `PATCH` by who may
  change its model.
- `POST W/agents/:a/release` who may start it. Lifts its hold; 200 with the agent.
- `POST W/agents/env/batch` the agents' owner. `{agentIds, set?, unset?, dry?}`.
- `GET W/agents/:a` [run] reader. One agent.
- `PATCH W/agents/:a` its owner or staff, some fields its owner only. `cwd: null` takes the folder away. `env` is not set here. `instructions` and `starters` are changed by the agent's owner alone (`may.words`): else 403 `forbidden`. `cwd` is null to everybody else, and `ownFolder` says whether there is one; a run's `waiting.folder` likewise.
- `POST W/agents/:a/archive` its owner or staff.
- `POST W/agents/:a/restore` its owner or staff. `{machineId?}`.
- `POST W/agents/:a/cancel-runs` its owner or staff.
- `GET W/agents/:a/runs` member. `?before&limit`. Each row has `startedBy: {id, name}|null`: always for the agent's or
  the machine's owner, else where `about` is seen. Either of them has `usage` and `canStop` on every row, and may stop any of them.
- `PUT W/agents/:a/avatar` its owner or staff. Raw image up to 256 KiB; 204.
- `DELETE W/agents/:a/avatar` its owner or staff. 204.
- `GET W/agents/:a/avatar` reader. The image, with an ETag.
- `GET W/agents/:a/env` the agent's owner. The environment and its revision.
- `PUT W/agents/:a/env` the agent's owner. `{env, revision}`.
- `POST W/agents` also takes `skills: [id]` (all seen by the maker, or nothing is made: 400 with `detail.skills`) and
  `builder: sessionId` (the session is deleted in the same write).
- `GET W/agent-avatars/suggestion` member. `{emoji}`.

## Agent builder

Member, admin or owner, and every session is its maker's alone (another's is 404). Its `chatId` is used with the chat
routes for messages, stop, files and retry; changing or deleting that chat is 409 `builder_chat`.

- `GET W/agent-builder/sessions` `{sessions}`, newest first: `{id, chatId, machineId, harness, model, title, createdAt,
  updatedAt, last: {text, author, at} | null, draft}`.
- `POST W/agent-builder/sessions` `{machineId, harness, model?}`, 201. 403 `machine_not_yours`, 409 `machine_offline`,
  409 `machine_outdated`, 409 `too_many_drafts`.
- `PUT W/agent-builder/sessions/:s/draft` `{draft}`, any JSON up to 256 KiB (413), the last writer wins. 204.
- `PATCH W/agent-builder/sessions/:s` `{machineId, harness}`. 409 `answer_in_progress` while an answer is under way.
- `DELETE W/agent-builder/sessions/:s` with its chat, files and runs; an answer under way is stopped. 204.
- `POST W/agent-builder/sessions/:s/agent-draft` the session's own run token only. `{fields, models?}`: all of `fields`
  are kept or none; the refusal names the field. `fields.effort`, like `model`: `low`, `medium`, `high`, `xhigh` or
  `max`, null or "" for the default; a [run] import's `effort` is held to the same. The maker's feed gets `agent_builder.draft`
  `{sessionId, fields, by: "agent"}`.

## Squads

- `GET W/squads` [run] member. `{squads}`; each carries `emoji`, `avatar`, `createdAt` and `updatedAt`.
- `POST W/squads` [run] member. `{name, leaderId, description?, instructions?, routing?, emoji?, members?: [{type, id, role?}]}`, at most 50
  members, the leader not among them; one write, refused whole; 201.
- `GET W/squads/:s` [run] member. One squad.
- `PATCH W/squads/:s` [run] its creator or staff. The fields of the create but `members`. A change of instructions, routing or leader, and adding or re-describing an agent, take the right to start the leader and every agent in it: else 403 `invocation_not_allowed`.
- `PUT|DELETE W/squads/:s/avatar` its creator or staff; `GET` member. A picture, as an agent's.
- `DELETE W/squads/:s` [run] its creator or staff. Archives.
- `GET W/squads/:s/status` [run] member. What its members are doing.
- `GET W/squads/:s/briefs` [run] its creator or staff. What each agent is told.
- `POST W/squads/:s/members` [run] its creator or staff. `{type, id, role?}`.
- `PATCH W/squads/:s/members` [run] its creator or staff. Changes a role.
- `DELETE W/squads/:s/members` [run] its creator or staff. Removes one.
- `POST W/tasks/:t/squad-decision` [run] the leader's run. `{action, note}`.
- `GET W/squads/:s/export-preview` member who may start the leader. `{members: [{type, id, name, role, leader, closed}],
  skills: [{id, name, source, agents, closed}]}`; a closed one has no name.
- `POST W/squads/:s/export` the same. `{members?: [{type, id}], skills?: [id]}`; a ZIP named `<name>.squad`: `SQUAD.md`,
  `agents/<name>.md`, `skills/<name>/`. People are places without names; no environment, tool servers, machines, folders,
  addresses or ids. 512 files, 1 MiB each, 16 MiB in all.
- `POST W/squads/import` member. The ZIP (multipart `file`, `agentId`, `note`; or as the body, with those two in the
  query), or JSON `{url, agentId, note?}` for a public github.com folder, or `{squadId, workspaceId, agentId, note?,
  members?, skills?}` to copy from another workspace. `access`, as an agent's (JSON text in the form's field or the
  query), is who may start the agents made; left out, only you. Makes a task in `todo` for that agent with the package attached;
  201 `{taskId, number}`. A key held to one workspace copies out of no other: 403 `key_workspace`.

## Processes and wake-ups

- `GET W/processes` [run] reader. `{processes}`.
- `GET W/processes/:p` [run] reader. One process.
- `POST W/processes` member. `{name, description?, steps?}`; 201.
- `PATCH W/processes/:p` its owner or staff. `{baseRevision, ..., dryRun?}`.
- `DELETE W/processes/:p` its owner or staff. 204.
- `PUT W/processes/:p/steps/:status` its owner or staff. One step. With `copyForProjectId` the process stays as it was: a copy of it, the default too (`Default (<project>)`), takes the step and that project moves to it, no task moves; 201, the copy. That needs only the right to choose the project's process (staff or its person lead).
- `POST W/processes/:p/brief` member. The text an agent would get.
- `GET W/tasks/:t/handoff` member. `?status&projectId`; who would get it.
- `GET W/tasks/:t/wakeups` [run] member. A task's wake-ups, and `childDone: {on, instruction}`, the task's own rule for closed subtasks (`on` null is as the workspace).
- `PUT W/tasks/:t/child-done` member. `{on: true|false|null, instruction?}`; the instruction, at most 4000 bytes, is added to the message of a start by closed subtasks, instead of the workspace's `childDoneInstruction`. A run is 403.
- `POST W/tasks/:t/wakeups` [run] member. `{agentId, instruction, and one of inSeconds|at|everySeconds|cron|events|condition ...}`; 201.
- `GET W/wakeups` member. `?state&kind&source&agentId&q&limit&offset`; `state` may be a comma list. Each row has `runs7`, `ends: {at, left}` (both null: with its task) and `task: {number, title}`.
- `PUT W/wakeups/:k` [run] its creator or staff. Replaces it.
- `PATCH W/wakeups/:k/instruction` [run] its creator or staff. 204. Another than its maker must be able to start the agent (403 `wakeup_agent_not_invocable`), and the wake-up becomes theirs. A wake-up whose maker no longer sees the task it watches ends with `no_access`.
- `POST W/wakeups/:k/disable` [run] its creator or staff.
- `POST W/wakeups/:k/restore` its creator or staff.
- `POST W/wakeups/:k/enable` its creator or staff.
- `POST W/wakeups/:k/trigger` [run] its creator or staff. Fires now; 204.
- `POST W/wakeups/:k/checkin` [run] the run it started. 204.
- `DELETE W/wakeups/:k` [run] its creator or staff. 204.
- `GET W/wakeups/:k/runs` [run] member. Its runs.

## Autopilots and webhooks

"Changer" is its creator, staff, or a collaborator.

- `GET W/autopilots` [run] member. The list, each with `createdAt`.
- `POST W/autopilots` [run] member. `{title, prompt, mode: create_task|run_only, assignee, ...}`; 201. With `trigger` (as the triggers' route takes it) both are made or neither, and the answer has `trigger`.
- `POST W/autopilots/batch` [run] member. `{ids, action: pause|resume|archive}`, at most 100; `{done, refused: [{id, code}]}`, each by its own rights.
- `GET W/autopilots/cron-preview` [run] member. `?cron&timezone`; next times.
- `GET W/autopilots/:a` [run] member. One, with its triggers.
- `PATCH W/autopilots/:a` [run] changer. `status: active` on one that is not asks the right to start its agent and makes
  its triggers yours. Three occasions in a row skipped for `no_initiator`, `invocation_not_allowed`, `agent_archived`,
  `agent_runtime_required` or `project_access_blocked` pause it with that `pauseReason`; `member_removed` pauses also
  those whose triggers are the leaver's.
- `DELETE W/autopilots/:a` [run] changer. Archives; 204.
- `POST W/autopilots/:a/collaborators` its creator or staff. `{userId}`; 204.
- `DELETE W/autopilots/:a/collaborators/:u` its creator or staff. 204.
- `POST W/autopilots/:a/triggers` [run] changer. `{kind: schedule|webhook, ...}`; 201.
- `PATCH W/autopilots/:a/triggers/:g` [run] changer. A change of `cron`, `timezone`, `filters`, a new address or secret, and switching it on take the right to start the agent (403 `invocation_not_allowed`), and the trigger becomes the changer's. So does a change of the autopilot's title, prompt, task title, mode, project or assignee, for all its triggers; a webhook's `path` is told only to who may change it and start the agent.
- `DELETE W/autopilots/:a/triggers/:g` [run] changer. 204.
- `POST W/autopilots/:a/triggers/:g/rotate-key` changer. A new webhook address.
- `PUT W/autopilots/:a/triggers/:g/secret` changer. `{secret}` for signatures, empty to clear; setting one needs a secret key, else 409 `secrets_not_configured`.
- `POST W/autopilots/:a/run` [run] changer. Runs it now.
- `GET W/autopilots/:a/firings` [run] member. `?limit&offset`.
- `GET W/autopilots/:a/firings/:f` [run] member. One.
- `GET W/autopilots/:a/deliveries` [run] member. `?limit&offset`.
- `GET W/autopilots/:a/deliveries/:d` [run] member. One.
- `POST W/autopilots/:a/deliveries/:d/replay` [run] changer. 202. It runs for who replays, who must be able to start the agent. An ignored delivery keeps no body: 409 `delivery_body_not_kept`. What is ignored counts towards the trigger's 60 a minute; what is rejected does not, and at most 60 a minute of it are written down; with `source: github` and a secret, a body taken within 30 days is answered as the first time and fires nothing.
- `POST /team/v1/hooks/:key` anyone with the address. A JSON object or array up to 256 KiB; `x-hub-signature-256` where a secret is set; rate limited.

## Chats

A chat is read and written by its own person only.

- `GET W/chats/drafts` member. Unsent files.
- `DELETE W/chats/drafts/:d` member. 204.
- `GET W/chats` member. `?status=all`.
- `POST W/chats` member. `{agentId, title?, projectId?, text?, fileIds?, key?, quoteId?}`; 201. With `text` or `fileIds` the chat and its first message are one write, and the answer also has `sent: {message, run, waiting}`; the same `key` answers the same chat, another message under it is 409 `key_reused`.
- `GET W/chats/:c` member. One.
- `PATCH W/chats/:c` member. `{title?, status?: active|archived, pinned?, projectId?: id|null}`; 409 `lead_chat` for a lead chat's project. A chat has `projectId`, `lead`, `pinnedAt`, `waiting`; pinned ones are listed first. `wakes` is how many wake-ups are active and `wakeAt` when the next of those set by the clock fires, else null; a change is told as `chat.changed`.
- `DELETE W/chats/:c` member. An archived one; 204; 409 `chat_active` otherwise.
- `GET W/chats/:c/messages` [run] member. `?before&limit`. An answer of a run has `steps` (tool calls) and `took` (ms); what the steps were is read from `W/runs/:r/events`. An error has `help`: `settings`, `new_chat` or `retry`.
- `POST W/chats/:c/messages` member. `{text, fileIds?, key?, quoteId?, now?}`; 201. With `now` and a turn under way, `passed` says whether it is being handed to that turn. 409 `quoted_message_unavailable`, `chat_unavailable`.
  A message may have `quote: {id, by?, excerpt?, gone?}`, `pinnedAt`, `sending`, `into` (the run that took it) and `wakeup: {id, title}` (kind `wakeup`, no text). A skill linked in the text is given to that run.
- `GET W/chats/:c/queue` member. Messages waiting.
- `PATCH W/chats/:c/queue/:m` member. `{text}`.
- `DELETE W/chats/:c/queue/:m` member. `?keep=1`; 204.
- `DELETE W/chats/:c/queue` member. All waiting but the head; 204.
- `POST W/chats/:c/queue/reorder` member. `{messageIds}`, two or more; 204; 409 `not_waiting`.
- `POST W/chats/:c/queue/:m/front` member. `{running}`.
- `POST W/chats/:c/queue/:m/now` member. `{passed}`: into the running turn, else that turn is stopped and this is next.
- `POST W/chats/:c/messages/:m/retry` member. Of an error answer; 201; 409 `not_retryable`.
- `GET W/pinned-agents`, `PUT|DELETE W/pinned-agents/:a` member. `{agentIds}`; at most 5, 400 `too_many_pins`.
- `GET W/chats/wakeups` member. Own, in all chats.
- `GET|POST W/chats/:c/wakeups` [run] member or the chat's run. `{instruction, title?}` and one of `at|inSeconds|everySeconds|cron|condition`, with `timezone?`, `deadline?: {at|seconds}`. 400 `chat_wakeup_limit`.
  A condition is `{task|tasks, is}`, `{task, children: "done", stage?}`, `{run}` or `{reply: taskId, from?}`.
- `PATCH W/chats/:c/wakeups/:k` [run], `POST .../:k/cancel` [run], `POST .../:k/restore|fire|retry` member. 409 `wakeup_over`, `not_restorable`.
- `POST W/chats/:c/wakeups/silent` [run]. `{note, finish?}`; 204.
- `GET|POST W/projects/:p/chat` member. The lead chat: `{agentId, ownerId, chat}`, or opened; 403 `chat_forbidden`. Taking the lead off archives the chat and drops what waits in it; a turn already begun ends by itself and keeps its answer. A new lead begins an empty chat when its person opens it; the earlier one is archived and the check-in is switched off.
- `POST W/projects/:p/chat/compact` member. `{compacted, summary}`; 409 `chat_busy`, `chat_unavailable`.
- `GET|POST W/quick-actions`, `PATCH|DELETE W/quick-actions/:q` member. `{title, description?, text, target?: {type: agent|squad, id}, visibility?: public|private, status?, position?}`; shared ones by owner or admin; 409 `too_many_actions`.
- `POST W/chats/:c/quick-actions/:q/run`, `POST W/tasks/:t/quick-actions/:q/run` member. Sends the text, or comments it with its target; 201. In a chat an action whose target is not the chat's agent is 409 `other_target`.
- `POST W/chats/:c/stop` member. Stops the agent.
- `POST W/chats/:c/read` member. 204.
- `GET W/chats/:c/channel-history` [run] member or the chat's run. `?limit`; the messenger group's recent messages; 502 `history_unavailable` with the reason when they cannot be read.

## Messengers

- `GET W/messengers` member. `{configured, kinds, bots}`.
- `POST W/messengers` who may connect the agent (staff, or for some kinds the machine's owner). `{agentId, kind, keys, replace?}`; 201. Over a living bot of that kind: 409 `bot_exists` unless `replace`.
- `POST W/messengers/signins` who may connect the agent. `{agentId, kind, region?}`; 201.
- `GET W/messengers/signins/:s` who began it. Its state.
- `DELETE W/messengers/signins/:s` who began it. 204.
- `GET W/messengers/links` member. Linked accounts.
- `DELETE W/messengers/links/:l` its person, or who may connect the agent. 204.
- `PATCH W/messengers/:b` the machine's owner; off also by who may connect. `{groups}`.
- `DELETE W/messengers/:b` who may connect the agent. 204.
- `POST W/messengers/:b/code` member. A code to link your account.
- `GET W/messengers/:b/conversations` who may connect the agent.
- `DELETE W/messengers/:b/conversations/:t` who may connect the agent. 204.

## Inbox, subscriptions and preferences

Each person reads and changes their own.

- `GET /team/v1/inbox/summary` person. Counts across workspaces.
- `GET W/inbox` reader. Active rows.
- `GET W/inbox/snoozed` reader.
- `GET W/inbox/count` reader.
- `GET W/inbox/archived` reader. `?cursor&limit` and a filter, every parameter a comma list of at most 100: `unread` (`1`, `0`), `kind` (the notice kinds), `actor`, `since` (ms), `status`, `priority`,
  `working` (`1`, `0`), `projectId` (`none` for no project), `assignee` (agent, squad or person id, `none`), `labelId`, `due` (`overdue`, `today`, `week`, `next7`, `none`; told from `today=YYYY-MM-DD`).
  `not` lists the parameters turned round (`since` turned round is before it). "Or" within a parameter, "and" between; `kind`, `actor` and `since` look at all notices of a row and the one found is shown.
  A row of no task answers none of `status` … `due`, turned round or not. An unknown value is 400. A cursor is bound to its filter.
- `POST W/inbox/:t/read` reader.
- `POST W/inbox/:t/unread` reader.
- `POST W/inbox/:t/archive` reader.
- `POST W/inbox/:t/unarchive` reader.
- `POST W/inbox/read-all` reader.
- `POST W/inbox/archive-all` reader.
- `POST W/inbox/archive-read` reader.
- `POST W/inbox/archive-completed` reader.
- `POST W/inbox/:t/snooze` reader. `{until}`.
- `POST W/inbox/:t/unsnooze` reader. `?read=1&discard=1`.
- `DELETE W/inbox/:t` reader. `?archived=1`; 204.
- `POST W/tasks/:t/read` reader. 204.
- `POST W/tasks/:t/unread` reader. 204.
- `GET W/unread` reader. Unread tasks.
- `GET W/preferences` reader. Notification preferences, each `all` or `muted`: `assignments`, `mentions`, `reactions`, `own_issues` (tasks made in your name), `status_changes`, `comments`, `squad_handoffs`, `updates`, `agent_activity`, `new_issues` (new tasks in projects you follow); `others_issues` is `key_updates` or `all`.
- `PATCH W/preferences` reader. Changes them, and the nine `auto_archive_*` switches (booleans): which of the person's own acts on a task put its row in the archive. `GET` answers them, by default
  `auto_archive_completed` and `auto_archive_on_agent_trigger` on. A value saved under the old top-level keys is not read. A row that asks something (`app_request`, `agent_approval`, an open `agent_question`) is not put away.
- `GET W/tasks/:t/subscribers` reader. A guest sees only themselves.
- `POST W/tasks/:t/subscribe` reader. `{userId?}`; a guest only their own.
- `POST W/tasks/:t/unsubscribe` reader. 204.
- `POST W/tasks/:t/unsubscribe/subtree` reader. The task and those under it; 204.
- `POST W/tasks/:t/unsubscribe/undo` reader. 204.

## Views and pins

- `GET W/views` [run] reader. A guest gets none.
- `POST W/views` member. `{name, definition, scope?, projectId?, qualifier?, visibility?}`; 201.
- `GET W/views/:v` [run] member. One.
- `PATCH W/views/:v` its owner; a shared one also staff. `{expectedRevision, ...}`.
- `DELETE W/views/:v` its owner; a shared one also staff.
- `GET W/views/:v/tasks` [run] member. `?today&tz&limit&cursor`.
- `GET W/view-preferences` member.
- `PUT W/view-preferences` member. `{hidden, order, projects?}`; `projects` is the person's own order of projects. A body without it keeps the order held (an older page does not wipe it); an id the person cannot see is dropped; a list over 500 or a non-list is 400; a row stored without it reads as `[]`.
- `GET W/pins` [run] member. Your pins.
- `POST W/pins` [run] member. `{type, id}`; 201.
- `PUT W/pins/order` member. `{pins}`; 204.
- `DELETE W/pins/:type/:id` [run] member. 204.
- `GET W/subscribed` reader. Tasks you follow.

## Documents

- `GET W/docs` [run] member. `?scope`; the tree.
- `POST W/docs` [run] member. Creates; 201.
- `GET W/docs/search` [run] member. `?q&scope&limit&offset`.
- `POST W/docs/reorder` [run] member. 204.
- `GET W/docs/:d` [run] member. The document.
- `PATCH W/docs/:d` [run] member. Title, content, visibility, with `revision`.
- `DELETE W/docs/:d` its owner if private; else its author or staff, signed in (403 `session_required` for an API key). 204.
- `POST W/docs/:d/edits` [run] member. Partial edits.
- `POST W/docs/:d/move` [run] member. `{folderId}`.
- `GET W/docs/:d/versions` [run] member.
- `GET W/docs/:d/versions/:n` [run] member.
- `GET W/docs/:d/runs` [run] member. Runs about it.
- `GET W/docs/:d/comments` [run] member. Discussions.
- `POST W/docs/:d/comments` [run] member. `{text, parentId?}`; 201.
- `DELETE W/docs/:d/comments/:c` its author. 204.
- `POST W/docs/:d/comments/:c/resolve` member.
- `POST W/docs/:d/comments/:c/reopen` member.
- `POST W/doc-folders` [run] member. 201.
- `PATCH W/doc-folders/:f` [run] member. Renames.
- `DELETE W/doc-folders/:f` who may delete it, signed in (403 `session_required` for an API key). 204.
- `POST W/doc-folders/:f/move` [run] member. `{parentId}`.

## Skills

- `GET W/skills` [run] member. `{skills}`.
- `POST W/skills` [run] member. `{name, description, text, files?, visibility?, people?}`; 201.
- `POST W/skills/import` member. `{url, on_conflict?}` as JSON, or an archive as the body.
- `GET W/skills/:s` [run] member. `?include`.
- `PATCH W/skills/:s` [run] its creator or staff. With `baseRevision`.
- `DELETE W/skills/:s` its creator or staff. 204.
- `PUT W/skills/:s/files` [run] its creator or staff. `{path, content, baseRevision?}`.
- `DELETE W/skills/:s/files/:f` [run] its creator or staff. `?baseRevision`.
- `GET W/skills/:s/versions` member.
- `GET W/skills/:s/versions/:n` member.
- `POST W/skills/:s/versions/:n/restore` its creator or staff.
- `POST W/skills/:s/refresh` its creator or staff. Imports again from its address.
- `GET W/agents/:a/skills` member. What the agent is given.
- `PUT W/agents/:a/skills` the agent's owner or staff. `{skillIds}`, replaces.
- `POST W/agents/:a/skills/add` the agent's owner or staff. `{skillIds}`.
- `DELETE W/agents/:a/skills/:s` the agent's owner or staff. 204.
- `PUT W/agents/:a/skills/:s/enabled` the agent's owner or staff. `{enabled}`.
- `PUT W/agents/:a/skills/:s/accept` the machine's owner. `{content}`, the version accepted.

## Tool servers and apps

- `GET W/servers` member. `?agentId`.
- `POST W/servers` staff; an agent's own also its owner. `{name, kind: command|remote|app, ...}`; 201.
- `PATCH W/servers/:v` likewise.
- `DELETE W/servers/:v` likewise. 204.
- `GET W/servers/:v/agents` member. `{agents}`: the ids of those that have it.
- `GET W/agents/:a/servers` member.
- `PUT W/agents/:a/servers/:v` the agent's owner or staff, some cases staff. `{enabled?, scope?, level?}`.
- `PUT W/agents/:a/servers/:v/accept` the machine's owner. `{content}`.
- `DELETE W/agents/:a/servers/:v` the agent's owner or staff. 204.
- `GET W/accounts` member. Connected app accounts.
- `POST W/servers/:v/signins` member; a team account staff. `{scope, requestId?}`; the address to open.
- `POST W/signins/:i/finish` who began it. What the provider sent back.
- `GET /team/v1/oauth/callback` anyone. Where an app sends the browser back.
- `PATCH W/accounts/:c` its person; a team account staff. `{rules}`.
- `DELETE W/accounts/:c` its person; a team account staff. 204.
- `PUT W/accounts/:c/agents/:a` its person; a team account staff. Lets an agent use it; 204.
- `DELETE W/accounts/:c/agents/:a` likewise. 204.
- `GET W/accounts/:c/calls` its person; a team account staff. `?limit&offset`.
- `GET W/tasks/:t/app-calls` member. Calls made for a task.
- `GET W/tasks/:t/app-requests` member. `{requests}`: what the task's runs asked to have connected, pending and answered.
- `POST W/connect-requests` [run] member or a run. `{serverId, note?}`; 201.
- `POST W/connect-requests/:q/reject` member. `{reason}`.

## Code hosts and pull requests

- `GET W/git/repositories` member. `{repositories: [{url, name, host, provider, source, state}]}`, one for each entry of the
  workspace's `repos`, in its order. `name` is `owner/name` as the address spells it; `host` is that of the source connection's
  address (port and folder included), without one an http address's host and port or an ssh one's host name; `provider` the source's, else `github`
  for the app's host, else null; `source` null or `{kind: "installation" | "connection", id, account}`; `state` is `none` (no
  account covers it), `failing` (the account or the reading has a problem), `unseen` (401, 403 or 404 for it), `waiting`
  (not asked yet) or `followed`. A change is told by `git.changed`.
- `GET W/git/connections` [run] member. `{connections, configured, canManage}`; each connection says in `repositories` how
  many listed ones it covers.
- `GET W/git/connections/:c/repositories` staff. `?page&perPage`; the shape of an installation's repositories, with
  `repositorySelection` always `all`. `total` may be null; `nextPage` says whether more follows. Gitea and Forgejo give at most
  50 a page. 400 `token_refused` or `address_not_allowed`, 502 `unreachable` or `untrusted_certificate`.
- `GET /team/v1/git/allow` server admin. `{entries: [{entry, from: "page" | "settings", addedAt}]}`, the variable's first.
- `POST /team/v1/git/allow` server admin. `{entry}`, a host, `host:port` or a range; 201 with the list. 400 `bad_entry` (also
  for link-local, metadata, `0.0.0.0/8` and `224.0.0.0/4`), 409 `entry_exists`, 409 `too_many_entries` past 50. Counts at once.
- `DELETE /team/v1/git/allow/:entry` server admin; the entry URL-encoded. 204. 409 `entry_from_settings`.
- `POST W/git/connections` staff. `{provider, instanceUrl?, token}`; 201 with the webhook secret.
- `POST W/git/connections/:c/rotate-webhook` staff.
- `DELETE W/git/connections/:c` staff. 204.
- `GET /team/v1/git/github/app` server admin. `{app, canMake}`; `app` is null or `{name, slug, url, owner, madeBy,
  madeAt, from: "page" | "settings", problem?}`. `canMake` needs the secret key and the public address. With an app there are
  also `appLacks`, which of `contents` and `pull_requests` the app does not ask to write, and, where that is not empty,
  `permissionsUrl`, the host's page to change it.
- `POST /team/v1/git/github/app/start` server admin; no workspace is asked. `{organization?}`;
  `{url, manifest}`: post `manifest` to `url` as a form field of that name, within 15 minutes. Refusals:
  `git_not_configured`, `public_url_missing`, `github_app_exists`, `bad_organization`.
- `POST /team/v1/git/github/app/finish` server admin, the one who started. `{state, code}` as the host sent them back; `{app}`.
  Refusals: `invalid_state`, `bad_code`, `code_expired`, `code_refused`, `github_app_exists`, `unreachable`, `bad_answer`.
- `DELETE /team/v1/git/github/app` server admin. 204; its installations go with it, pull requests stay.
  `github_app_from_settings` for one set by variables.
- `POST W/git/github/connect` staff. `{mode}`; where to go to install the app.
- `POST /team/v1/git/github/setup` person. Finishes what the host sent back.
- `POST /team/v1/git/github/setup/bind` person. Picks the installation.
- `GET W/git/installations` [run] member. `{installations, configured, browse, canManage}`. Each says in `repositories` how
  many listed ones it covers; staff also get `settingsUrl`, the host's page of that installation, `lastPolledAt`
  (when it was last read, or null) and `problem` (what stopped the last read, or null).
  Where the app is configured also `agents: {as, bot, ready, appLacks, permissionsUrl?}`: `as` is the workspace's choice,
  `bot` is `<slug>[bot]`, `ready` says that agents work as the app somewhere; `permissionsUrl` is for an admin of the server.
  `missingPermissions` names `contents` and `pull_requests` where writing is not allowed, only as the app and only where
  the app asks for it.
- `GET W/git/installations/:i/repositories` staff. `?page&perPage`.
- `DELETE W/git/installations/:i` staff.
- `GET W/tasks/:t/pull-requests` [run] reader.
- `POST W/tasks/:t/pull-requests` [run] member. `{url}` or `{pullId}`. An address nobody has told of is read by its number:
  GitHub's as far as it can be read, another server's only where its repository is listed. Else 404 `pull_not_seen`.
- `DELETE W/tasks/:t/pull-requests/:pr` [run] member.
- `PUT W/tasks/:t/pr-auto-complete` [run] member. `{disabled}`.
- `GET W/pull-requests` [run] reader. All you can see.
- `POST /team/v1/git/hooks/:c` the code host, signed. A connection's webhook.
- `POST /team/v1/git/github` the code host, signed. The app's webhook.

## Usage and limits

- `GET W/tasks/:t/usage` member.
- A run's `usage.costUsd` is only what its program said. Where it said none, the cost is estimated when read, never
  stored, from the list prices in `packages/protocol/src/prices.ts` by the model's whole name or that name with a dated
  suffix; a run with any model outside the table has no price, and so has one whose model row says `cacheUnsure`: the
  program named cached tokens and no total, and only claude and codex are known to count them apart. The task's and Analytics' `costUsd` and `priced` hold both,
  and `estimated` (runs) and `estimatedUsd` say how much of them is estimated.
- A machine's claim takes, of the runs waiting for it, those that waited over an hour first; then task work by the task's
  priority and then by coming, while chats and answers to a comment keep their place by coming. It asks for no more than
  it has places for: 4, or its owner's setting of 1 to 50 (the daemon's `runsAtOnce`).
- `GET W/analytics` member. `?days&tz&projectId&machineId`; another's machine is for staff.
- `GET W/limits` member.
- `PUT W/limits` owner. `{atOnce, perDay, storageBytes}`, each a number or null.
- `GET W/plans` member; a guest is refused. What is left of each agent program's plan, on the machines the machine list
  shows this person as their own or as running its owner's agents and not opened to them: `{plans: [{machineId, harness, observedAt, plan, windows, credits}]}`. A window is `{kind, model,
  usedPercent, minutes, resetsAt, status}`, `kind` one of `session`, `weekly`, `monthly`, `other`; times are in
  milliseconds. The feed says `plan.changed` `{machineId}` to the same people. A machine reports over its link with
  `plans` `{id, snapshots}`; an older `observedAt` never replaces a newer one.
- `POST W/tickets` reader. A ticket for the live feed.

## Programs outside

A personal key may be held to less. Without `full` it opens `/mcp` alone and every `/team/v1` route and the live machine routes answer `403 key_scope`;
`mcp:read` lists and calls only the tools that change nothing, `mcp:write` reads too. A key held to a workspace opens that workspace's routes, and
`GET /team/v1/workspaces` and `/inbox/summary` narrowed to it; anything else is `403 key_workspace`, and on `/mcp` naming another workspace
is that code in the call's answer. An ended key is `401 api_key_expired`. Deleting a workspace deletes its keys (this needs `REEMOAT_CP_TEAM_KEY`).

- `ALL /mcp` a program's token or a personal key. The tool protocol, one POST at a time.
- `ALL /w/:slug/mcp` the same, held to one workspace.
- `GET /.well-known/oauth-protected-resource` anyone.
- `GET /.well-known/oauth-protected-resource/mcp` anyone.
- `GET /.well-known/oauth-protected-resource/w/:slug/mcp` anyone.
- `GET /.well-known/oauth-authorization-server` anyone.
- `GET /.well-known/openid-configuration` anyone.
- `POST /team/v1/oauth/register` anyone, limited. Registers a program.
- `POST /team/v1/oauth/token` the program. A code or refresh token for tokens.
- `POST /team/v1/oauth/revoke` the program.
- `GET /team/v1/oauth/authorize` a signed-in session, not a key. What the consent screen shows.
- `POST /team/v1/oauth/authorize` a signed-in session. `{workspace, access, ...}`.
- `GET /team/v1/connections` person. Your programs and the `/mcp` address.
- `GET /team/v1/connections/log` person. `?client&outcome&action&before&limit`; `outcome` is `ok`, `error`, `denied` or `failed` (the last two). Entries carry `reason` where a call did not go through; `clients` names the programs of the last 30 days.
- `DELETE /team/v1/connections/:g` person. Ends one.
- `GET W/connections` staff. Programs connected to the workspace.
- `GET W/connections/log` staff.
- `DELETE W/connections/:g` staff.

## Machines, and what is not in the lists above

These are answered outside the route table.

| Method and path | Who | What |
| --- | --- | --- |
| WebSocket `/team/v1/machine/link` | machine key | A daemon's link |
| WebSocket `/team/v1/machine/stream/:id` | machine key | A connection the server asked the daemon to open |
| `GET /team/v1/machine/peers` | machine key | The owner's other linked machines |
| `GET /team/v1/machine/peers/:m/agents` | machine key | Sessions on another of them |
| `POST /team/v1/machine/peers/:m/messages` | machine key | A message to one; 60 a minute |
| `POST /team/v1/machine/peers/:m/notices` | machine key | A notice to one |
| any `/team/v1/machines/:m/live/...` | the machine's owner | Forwarded to the daemon's own API, with its token in `x-reemoat-machine-token`; WebSockets with a ticket |
| WebSocket `W/feed` | a feed ticket | The live feed |
| any `/v1/...`, `/install.sh` | as identity says | Passed to the identity server; not `/v1/internal`, and of `/v1/admin` only users, settings and mail |
| any other path | anyone | The page's files |

On the link a failed run's error may carry `retryAt` (when the plan limit resets), `hello` lists `recovered:
[{run, attempt, handover}]` for work saved of a run that was lost, a `disk {free, total, held}` message says the room left,
and a claimed run that goes on with one that was cut off has `cutOff: true`. A `folder_notice {id, agent, task, run,
files: [{name, bytes}], count, bytes}` says a closed task's folder is held by loose files alone; the server writes one
system line `folder_notice` (its words in `system.detail.message`) and answers `folder_notice {id, stands, gone?}`.

## Accounts deleted at identity

`POST /v1/me/delete` and `DELETE /v1/admin/users/:id`, passed on by this server, are refused first with 409 `sole_owner`
(`detail.workspaces`) while the account is the only owner of a workspace with other members. Once identity has deleted it, the
account leaves every workspace, a workspace nobody else is in goes with it, and what it wrote stays under "Deleted account".
A deletion made at identity itself is not seen here.

## Added to tasks and comments

- A task has `textRevision`, `reactions` and `fromCommentId`. `PATCH W/tasks/:t` takes `textRevision`: with a new title or
  description over an older one, 409 `text_conflict` with `{title, description, textRevision}` in the detail.
- `POST W/tasks` answers 409 `active_duplicate` (`detail.task` where you see it) while an open task of the same title stands under
  the same parent and project, made by the same author; `allowDuplicate: true` makes another.
- A comment has `reactions: [{emoji, by}]`, `subtaskIds` and, when an agent asks, `question`; so has a chat message.
- `POST W/comments/:c/reactions`, `POST W/tasks/:t/reactions` [run] `{emoji}`; `DELETE` with `?emoji=`. 409 `too_many_reactions`
  past 20 kinds. A comment's author gets one inbox notice, kind `reaction`.
- `POST W/questions` [run] the run itself. `{text?, questions: [{id?, title, type?, description?, options: [{id?, label, description?,
  recommended?}], allowOther?}]}`; 201 `{commentId}` or `{messageId}`. 1 to 10 questions, a title of 300 characters, a description of
  1,000; 2 to 6 options, a label of 120, its description 300. `type` is `single` (at most one recommended) or `multiple`; `allowOther`
  is true unless said; an id is 1 to 64 letters, digits, `_.-`, given where left out. `text` is Markdown and may mention people;
  titles, descriptions and labels mention nobody. `{question, options: [text], multiple?, note?}` is still taken, as one question.
- A `question` is `{text, items, agentId, state: open|answered|dismissed|closed, answer: {by, at, answers, note, commentId|messageId}|null,
  dismissed: {by, at}|null, closed: {by: agentId, at, replacedBy?}|null}`; `items` are the questions as above, with every id and default filled in.
- `POST W/comments/:c/answer` and `POST W/chats/:c/messages/:m/answer`: `{answers: [{questionId, optionIds, other}], note}`; who may
  start the asking agent. Questions may be left out, but not all of them without a note; one answer to a `single`; `other` (2,000,
  the note too) only where allowed. The reply posted under the question starts the agent; mentions in one's own words call nobody.
  409 `already_answered`, `already_dismissed` or `already_closed` with `detail.question`; 409 where the agent is archived or has no machine. Deleting
  the answer comment opens the question again, or closes it where a newer open one of that agent stands in the thread. A plain
  reply leaves it open.
- `POST W/questions/:id/close` [run]: the agent's own question, on the task or in the chat of the run, by comment or message id;
  200 `{question}`, else 404, or the 409 of its state. A question of a later run in the same thread or chat closes the older
  open ones by itself, with `replacedBy`.
- `POST W/comments/:c/dismiss` and `POST W/chats/:c/messages/:m/dismiss`: closes it unanswered, for good; who may answer, and where
  the agent is gone any member who sees it. 200 `{question}`.
- A question on a task puts `agent_question` (`action_required`, not muted) in the inbox of the first of: the people its text mentions;
  who wrote the comment it replies to; who asked for the work; the task's person assignee, else its creator. Answered, those rows are
  archived unless something newer or another open question stands there; dismissed, the notice becomes `question_follow_up`.
- `POST W/comments/:c/task` member. A subtask with the thread quoted; the fields of `POST W/tasks`, `title` optional.
- An inbox row has `unreadKinds`, of all its unread notices, and `kinds` and `actors`, of all its notices.
- `POST W/invitations` answers `mailed`; false leaves the link to the page.
- The live feed sends `{type: "alive"}` after 25 seconds of silence.
