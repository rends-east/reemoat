# The team server

One server that a group of people share. It keeps the workspaces, the tasks and the queue of work, and it is the one
address the page, scripts and machines talk to. Agents still run on people's own computers.

The HTTP API is in [TEAM-API.md](TEAM-API.md).

## What it is made of

- **The team server** (`packages/team`): the API, the live feed, the queue, and the links to machines.
- **An identity server**: accounts, sign-in, keys, mail and the keys machines enroll with. The team server asks it who a
  credential belongs to, and passes its pages and `/v1` through, so there is one address.
- **A PostgreSQL database**, and a folder for uploaded files.
- **Machines**: computers running the daemon, linked to the server. They do the work.

## Workspaces, people and roles

A workspace holds everything: members, projects, agents, tasks, chats, documents, skills, tools, automations. One person
can be in several. The person who creates a workspace is its owner.

People join by an invitation sent to their email address (which must be verified to accept it), or by a join link. A join
link can be limited in hours and in uses. Removing somebody, or lowering the role of who made it, ends the workspace's join
link and the invitations they had sent. Invitations are listed to owners and admins.

| Role | In short |
| --- | --- |
| owner | Everything. Only an owner makes or unmakes an owner, deletes the workspace, sets its limits, or joins a private project uninvited. There is always at least one owner |
| admin | Members and invitations, workspace settings, statuses, shared skills and tools, code host connections, messengers |
| member | Works: tasks, comments, projects, agents on their own machines, chats, documents, automations |
| guest | Sees only the projects that list them, and their tasks. May comment. Does not create tasks, start agents, chat, or see documents, skills or machines |

Something you may not see answers `404 not_found`, the same as something that does not exist. `403` means you can see it
but may not do that.

## Machines

A machine is a daemon linked to the server. It belongs to the account that enrolled it.

To join a new computer, use the command the page gives:

```sh
curl -fsSL <address>/install.sh | sh -s -- --enroll-code <code>
```

The installer sees that the address is a team server and sets `REEMOAT_TEAM_URL` for the daemon, which then links by
itself. For a daemon that is already installed and enrolled with this server's identity, set `REEMOAT_TEAM_URL=<address>`
in its environment and restart it.

The machine dials out, so it needs no open port. It reconnects after a dropped link. A machine that is kept to its own
computer does not link. If a second daemon links with the same machine key, the first one stops linking until restarted.

The owner can rename or remove a machine. A workspace shows you your own machines, the machines opened to you and the
machines its agents live on.

A machine is its owner's alone until the owner opens it, for one workspace at a time, to everybody there or to chosen
people; never to a guest, and no admin can do it for them. Who may use a machine may make agents there and move their own
agents there. Those agents work on that computer as its owner: its files, its git and the accounts signed in on it. The
colleague picks no folder of it and sees none of its disk, plan limits, settings or sessions.

Where an agent's owner is not its machine's owner, somebody may start it only if the agent's access lets them in and the
machine may be used by them too. A colleague's agent open to everybody, on a machine opened to Bob alone, is started by
Bob, by its owner and by the machine's owner; to everybody else it looks like an agent closed to them. It holds for every
way work begins, for the person the start counts for, and again when the machine takes the run. A run already going
finishes. Where the agent's owner owns the machine, the agent's access alone decides, whoever the machine is open to.

So an agent has its own owner, who made it, beside the machine's owner. Only the agent's owner changes its instructions,
environment, arguments and who may start it; the machine's owner may stop any run on the machine. A person's app account
serves an agent without asking only where that person owns both the agent and the machine.

Closing a machine to somebody, or their leaving the workspace or becoming a guest, cancels their agents' runs there and
pauses their autopilots. The agents stay, to be moved or to go on once access is back. Handing a machine to another
account gives the new owner the old owner's agents and closes it to all others; every agent there that was not the new
owner's already loses its environment and arguments.

A machine reports the free space on its disk, shown to its owner and staff. Low on space (under 30 GiB or 15 % of the
disk, whichever is smaller) it cleans up at once by its usual rules; nearly full (under 5 GiB or 5 %) it takes no new
work until there is a quarter more than that. What runs goes on, and nothing uncommitted, unpushed or ignored is removed
for room.

The owner's linked machines can also send messages to each other's sessions through the server.

### A machine updates its own daemon

The server names its release when a machine links. A daemon that is behind updates its own checkout to the tag `v<that
release>` of the checkout's `origin`, with `deploy/deploy.sh --ref`, and never downwards. The server can name nothing
but three numbers. A tag `origin` does not have is looked for again in 6 hours.

It does this only where the service manager runs it from a clean checkout with no commit of its own, on a fixed port,
with `node`, `git` and `pnpm` to be found. It waits until no team run, no session in a turn, no agent install and no
launch starting is under way and no command you run in a session is going, and claims nothing while it updates. A turn you start yourself during an update is cut
off by the restart.

The update runs as a job of its own (a transient systemd unit, or a one-shot launchd job). Where the new release does
not answer `GET /health` within 60 seconds, that job puts the commit before back and restarts, and that release is not
tried again until the server names a higher one or the owner presses Try again.

Before the checkout moves, everything the new release needs is fetched from `origin`, and the database is copied next to
the update's state (`selfupdate/database`, one copy, removed after an update that works). Where either fails, nothing is
changed. Going back puts the copy in place only when the new release raised the database's schema beyond what the old one
reads; what was written after the copy was made is then lost. A checkout that stops halfway is put back to the commit
before. If that fails too, the state says so, and the next start of the daemon or Try again puts it back first.

The machine's page shows its owner the state, **Update now**, **Try again** and a switch. `REEMOAT_SELF_UPDATE=off` in
`daemon.env` turns it off altogether. A daemon from before this is updated by hand with `deploy/deploy.sh`.

## Agents

An agent is a name, owned by who made it and placed on one machine they may use, with:

- a harness (the agent program on that machine) and, where it allows, a model and effort;
- optionally, on one's own machine, a folder, worked in place or in a git worktree per conversation (see "Where a run works");
- instructions and starters, which only the agent's owner writes;
- skills and tool servers;
- environment variables and extra arguments, which only the agent's owner reads or sets;
- who may start it: only its owner unless said otherwise, or a list of members, or the whole workspace;
- whether it waits for a plan limit to reset (off unless switched on);
- how many runs it may have at once (6 unless changed), and who sees the details of its tool calls.

An agent that is archived, whose machine was removed, or that you were not let in to cannot be started by you, and says
which.

## Making an agent with help

A person can talk a new agent into shape. The talk is a chat with a hidden agent on one of their own machines, kept as a
draft that is theirs alone: nobody else sees it, admins neither, and it is in no list of agents or chats. A turn of it has
one tool, `agent_draft`, which fills in the draft's name, description, instructions, starters, model, effort, skills and access;
each call is checked by the server. It gets no repositories, skills, tool servers or files, and it never makes the agent:
the person reads the draft and presses Create. At most 20 drafts a person in a workspace; one untouched for 30 days goes.
The machine has to be updated far enough to run it.

## Tasks, runs and the queue

A task has a title, a description, a status, a priority, labels, dates, a project, a parent and blockers, and at most one
of: an agent, a person, or a squad. A workspace can add its own statuses and processes. A process says, per status, who
a task is handed to and with what instructions. Both are under Settings › Processes & statuses. A run is told the steps of its
process and what each status means; who may choose a project's process may also change a step for that project alone, in a copy.

A workspace can also give its tasks properties of its own: a choice from a list, a number, a date, text, a checkbox, a
person or a link, at most 20 at a time. Owners and admins define them under Settings › Labels & properties; whoever may
change a task sets their values, and views filter, group and sort by them. Agents read them in their brief and set them
by name.

A **run** is one turn of one agent. It is queued on the server and claimed by the agent's machine when that machine has a
free slot (4 by default on the daemon). Only one run of a task, chat or document per agent is out at a time. Runs wait
for their folder if another run holds it. What happens to them:

- the machine reports events while it works, then the outcome;
- a run that never reached the machine is queued again, for up to 10 minutes;
- a machine away for 3 hours loses its runs; from ten minutes on, the page says when. If it comes back still holding one
  that nothing has replaced, the run is taken back;
- some failures are retried by themselves, on a task and for an autopilot's run without one: a daemon that was stopped
  (4 tries, the same conversation), a lost machine or an undelivered run (once), a network failure of the provider
  (twice), an overloaded provider (4 tries, after 1, 5 and 15 minutes). A run that was cut off is told to look at what
  is already done before repeating it;
- a person can retry, and can cancel where they may: the agent's owner, whoever started the run or added to it, owners and admins.

A provider that asks to sign in again holds the agent for 15 minutes at a time. With the agent's switch for waiting on,
a plan limit holds it until the limit resets (at most 8 days ahead, 24 times a run), and the run is queued again instead
of failing. A held agent's runs wait; **Try now**, a retry by hand, a success or a change of its model, harness, machine
or environment lifts the hold.

Before a run is handed out the server checks again that whoever started it may still do so and that both they and the
agent's owner still see the project, and that the agent's owner may still use its machine. Where they may not, and the run holds comments of others who may, it goes on for
them with their comments alone. A run ended against its starter's will (no access, the agent archived, the machine
removed, the task closed) says so in the task and tells them.

Closing a task cancels what waited for an ordinary start of it; a comment's run still answers, and is told not to reopen
the task. An agent moving its own task to review writes its result there first.

The agent's owner and the machine's owner see who started each of its runs and what it cost, and may stop any of them. What a run was
about stays hidden where it was.

### Where a run works

The server picks when the machine claims the run, the first that fits:

1. the project's folder on that machine, in place or in a copy (a squad's leader never works in it);
2. the agent's own folder, where it has one and the project (or, with no project, the workspace) names no repositories;
3. the task's folder: made by the machine, empty at first, one for each agent and task, chat or document, and the same at
   every next run with all that was left in it. An autopilot's run without a task gets a new one each time.

A run may take the repositories of its project and of the workspace's list; the agent is told of the project's own, else
the workspace's, and gets one with `team_repo_get`: a copy in the task's folder, on a branch of its own. Nothing is pushed
for it. When the run ends it says, for each copy, the branch, the commits, and whether they are pushed; a pull request of
such a branch is linked to the task. The machine removes a task's folder once the task is closed or long quiet, never one
with uncommitted files or commits that are on no server. A group's chat is given no repositories and no project folder.

What a machine keeps of such a folder, and for how long:

- **Dependencies and builds** inside its repositories are removed 12 hours after its last run ended, open task or not:
  `node_modules`, `.venv`, caches and the like by name, and `dist`, `build`, `out`, `target`, `venv`, `coverage`, `.cache`
  only where git ignores them. Never one that holds a tracked file or a repository.
- **Files outside any repository** in a closed task's folder: where nothing else holds the folder, the server writes one
  line on the task saying what is there, on which machine and the day it goes, 14 days later. The folder goes on that day
  if the task is still closed, no run came since and nothing else holds it. A server that does not know this keeps it.
- **Big files somebody asked for** (over 100 MB) the agent is told to put in the kept folder, `~/reemoat-files` on the
  daemon's machine or what `REEMOAT_TEAM_KEEP` names (an absolute path or `~/…`). The daemon never cleans it. It may not
  hold or lie in the daemon's own `work`, `repos` or `team-copies`.
- **Old contents of a repository** are not downloaded: a new clone takes every commit and only the files that are checked
  out. Git in a copy fetches the rest from the origin when `log -p`, `blame` or an older checkout asks for it, so those
  need the network. A server without that filter is cloned whole.

A daemon that has not been updated cannot make a task's folder: a run that needs one fails with `machine_outdated`, and an
agent with a folder of its own works in it as before.

A run works for one person. The token its agent gets opens only its own workspace, a fixed list of calls, and never more
than both that person and the machine's owner can see.

## Comments, and how an agent is woken

A comment can start agents. In order:

1. A comment that is a note starts nobody.
2. A comment that mentions agents (or a squad) starts those.
3. A comment that mentions only people starts nobody.
4. An agent's comment with no mention starts nobody.
5. A reply to an agent's comment goes to that agent.
6. A reply in a thread goes back to the agent the thread was addressed to, or to the agents that ran for it.
7. Another reply to a person starts nobody.
8. A new comment goes to the task's agent, if it has one.

Agents that keep calling each other are stopped by the **chain limit** (10 by default, 1 to 100, a workspace setting).
When a person acts on the task the count starts over.

A comment is put into a turn that is running only by who started that turn or may stop it. Anybody else's starts a run of
its own, which waits.

Agents can also be started by a task's assignment or status, by wake-ups on a task (a time, a schedule, or something
happening), and by the events above. When delegated work fails, the delegating agent or squad leader is told, at most
three times before the task asks for a person.

When the last subtask of a stage, or of the whole task, is closed, the parent's agent is started; a person who holds the
parent is told in the inbox instead. A workspace switches this off or adds an instruction of its own, and one task can
say otherwise for itself.

An agent asks a person with questions that have options, on a task or in a chat, and ends its turn. Who may start that
agent answers, in part or in their own words, and the answer starts it again; or dismisses them. The first answer counts.
A plain reply starts the agent as any reply does and leaves the question open; the agent is told it is still open and may
close it (`team_ask_close`), and a new question of a later run in the same thread or chat replaces it. Whom it waits for hears of it in the inbox.

A comment and a chat message stay as they are typed: nothing turns into a list, a heading or code by itself. Words
chosen can be made bold, code, a list, a quote or a link, and `@` also offers tasks, documents and projects. An agent
reads the words as typed. Spaces at the start of a line are not kept. A link to a task, document or project keeps the
words you gave it; a bare address is drawn with the thing's name. What is sent is Markdown. With a keyboard Enter always
sends, also from a list, a quote or a block of code, and Shift+Enter is a new line or a list's next item; an open `@` or
`#` list takes Enter for its choice. On a touch keyboard Enter is a new line.

## Chats

A member can talk to an agent in a private chat. Messages queue while the agent works and can be edited, removed or
stopped. A chat is deleted only out of the archive. Only you read your chats.

## Squads, projects and folders

A **squad** is a group of agents and people with a leader agent. Mentioning or assigning a squad reaches the leader, who
passes work on. A squad can be set to let members hand work to each other directly, within limits. What a squad tells its
agents, and who its agents are, is changed by who may start all of them.

A squad can be taken out as a package (its instructions, its agents' and their skills, people only as places), and a
package, a public GitHub folder or a squad of another workspace can be brought in: that makes a task for an agent you
choose, which makes the skills, agents and squad. While you are the one asking and nobody else has written on the task,
its runs may make agents on your machines. They are yours, started by whom you chose when you asked (only you unless
you said otherwise), and what a skill says is used only once you accept it. Read them before you do.

A **project folder** groups projects in the list and gives no access: who sees a project is the project's own. Folders nest,
a project is in one at most, and every member but a guest makes and fills them. A deleted folder's contents move up.

A **project** groups tasks. It is open to the workspace or private to a list of people. It can have a lead, a process,
resources (repositories), folders on machines (one a machine, added by that machine's owner), an emoji for its icon and a scheduled **check-in**, in which the lead agent looks at the project and answers or stays
quiet. A check-in only advises: it cannot create tasks or change what starts agents. The chat a project's lead agent has
with a person ends when the project gets another lead: that person keeps it to read, and the new lead begins an empty one.

An agent working on a project's task is told the project's name and description (its first 8,000 characters), as far as
the agent's owner sees the project; a guest's machine is told the name alone.

The **folder** an agent works in is on its machine, and only its machine's owner is told its path. In a worktree, each conversation gets its own branch, and the run
reports what was committed. The server never reads the folder; it learns what the run reports.

## Skills, tool servers and apps

A **skill** is a text with files that an agent can follow. It has versions, can be imported from an address or an
archive, and is given to agents.

A **tool server** is either a command run beside the agent, a remote address, or an **app** that people sign in to. An app
account is personal, or shared by the workspace (owner or admin only). Calls to a remote server or an app go through the
server, which keeps the tokens; the agent never sees them. Tool servers are under Settings › Shared MCP tools, apps under
Team › Apps.

When somebody else changes a skill or tool server that an agent is given, the owner of that agent's machine accepts the
new version before it reaches their agent. A remote address, an app, and environment values or headers need the server to
have a secret key.

## Autopilots

An autopilot starts an agent or squad on a schedule, on a webhook, or by hand. It either creates a task or only runs.
One is made together with its first trigger, and several are paused, resumed or deleted at once.
A run says what somebody who may start its agent wrote. So whoever changes an autopilot's prompt, agent or project, or
when a trigger fires, must be allowed to start that agent, and from then on its triggers start it in their name. The same
holds for a wake-up's instruction. Pausing, switching off and deleting ask nothing of the kind.
Webhooks have an address with a key, filters, and an optional signature secret; deliveries are listed and can be replayed, except those that were ignored, which
keep no body. The address is shown to who may change the autopilot and start its agent. A signature has no time in it, so
a signed delivery somebody recorded is accepted again after 30 days, or at once under a new delivery id where the sender
is not GitHub.
Setting a signature secret needs the server to have a secret key. If the key changes, signed webhooks are refused until
their secrets are set again.
An autopilot whose occasions nearly all fail is paused and its creator is told. So is one skipped three times in a row
for a reason that stays: nobody to run for, no right to the agent, the agent archived or its machine removed, or the
project out of sight. It is also paused when somebody who made it or one of its triggers leaves or becomes a guest.
Resuming asks the right to start the agent and makes the triggers yours.

## Messengers

An agent can be reached from Telegram, Slack, Lark, DingTalk or WeCom. The server dials out to the messenger, so no
public address is needed for this. A secret key is required. A person links their messenger account with a code. Group
use is switched on by the owner of the agent's machine. All bots are under Settings › Messaging.

## Code hosts

Three things, and each does one job.

- **The list of repositories** (the workspace's, or a project's own) tells agents where the code is. The server clones
  nothing; a machine clones one when a run's agent asks for it.
- **An account** reads pull requests and checks: a GitHub account connected through the server's GitHub app, or a token for
  GitHub, GitLab, Gitea or Forgejo. The repositories the workspace lists are followed through the account that sees them,
  on every host; a token follows only those. A GitHub account connected through the app has all it sees followed, the
  listed ones first, up to 100. A project's own list is not followed by a token, since any member writes it. An account
  never writes to a repository from the server.
- **The machine's own git** clones and pushes, with the keys and credentials of whoever owns the machine. A token
  connected here gives an agent nothing.

### Who an agent works as on GitHub

A workspace chooses, under Settings › Code: the server's GitHub app (the default), or the machine's own git.

As the app, a run's agent clones, pushes and opens pull requests under the app's bot account, `<app>[bot]`, which also
signs its commits where the run's starter chose no name or email. The machine is given a key that lives an hour and opens
only the repositories that this run may take (the project's own and the workspace's; on a daemon not yet updated, those
it is told of), that the workspace's own list under Settings › Code also names, and that its connected accounts cover, to write code and pull requests and nothing else. The key is ended when the run is over. A run of a
messenger group's chat is given none. A project's own list is written by any member, so one it names and the workspace
does not list stays with the machine's git.

The app must be allowed `contents: write` and `pull_requests: write`: an app made from the page asks for both. One that
only reads is changed on its permissions page by an admin of the server, and then each account's owner approves the
change on GitHub. Until then agents there work with the machine's git.

`workflows` is not asked for, so GitHub refuses a push by the app that changes a file under `.github/workflows`.

With the machine's git, and for Gitea, GitLab, Forgejo and GitHub by token always, the agent works as whoever owns the
machine, with their keys. Repositories on a GitHub server of your own are among these.

A listed repository is shown as followed, waiting to be asked, not seen by its account, failing, or without an account.
Pull requests are linked to tasks by the task's code, by a run's branch or by hand, checks are shown, and a merged pull
request can complete its task. The workspace's switches for this act on every host alike.

The server asks each host every two minutes, or every fifteen once the host has sent a webhook in the last day; a webhook
only makes the news quicker, and none is needed. A first look takes the open pull requests and whatever was closed or
merged after the account was connected. A host inside your network is reached only where
an admin of the server has allowed its address, on the page or in `REEMOAT_TEAM_GIT_ALLOW`. Each workspace connects its
accounts and tokens under Settings › Code.

## Documents

A workspace keeps documents in folders, private or shared, with versions and discussions. A comment in a discussion can
call an agent. Agents can read and edit what the people behind their run can, and each document they are told of comes
with a ready link to name it by.

The first page lists the documents in a table, the workspace's and one's own apart; a folder has a page of the same kind.
The menu of a document is the same in the table, the tree and the document's head. **History** is a page: the versions
with who wrote them, when and for what, the chosen one's text, and **Restore this version**, which makes a new version.

## Inbox, views, search

Each person has an inbox of what needs them, subscriptions to tasks, saved views of tasks, pins and search.

The inbox can be narrowed by read state, kind, sender, time received and by what its task is (status, priority, agent at
work, project, assignee, label, due), each also turned round; the choice stays on the device. Settings › Notifications
says which of your own acts on a task put its row in the archive: by default finishing it and starting an agent on it.

A row is snoozed from its clock, its menu, its card, the head of the task it opened or the key `h`, to an offered moment or
one typed ("fri 3pm", "2 days"). Done and archive gives the task the workspace's finishing status. What was done is said
at the foot with Undo (`z`). Display, under "…", sets on this device how many rows the side panel shows, one line or two,
and the unread counts, and holds the notification switches.

## Usage and limits

Runs report the tokens and cost that their agent program says. Analytics groups them by day, agent, model and failure.
Where a program names tokens and no cost, the cost is estimated from the model's published list price and shown with
`about`; a plan may cost you nothing more. A model with no price on file stays `No price`.

A machine takes 4 runs at once, or 1 to 50 as its owner sets on the machine's page. Of the runs waiting for it, urgent
task work goes first, and any that has waited over an hour goes before it.
An owner can limit a workspace (Settings › Agents & limits): runs at once, runs per day, and bytes of files.

**Plan limits**, at the foot of the rail, is a different thing: what is left of the plan each agent program is signed in
to, per machine (Claude Code and Codex; a program run with a provider's key has none). The machine asks the program a few
seconds after it links, every ten minutes and after a turn. Members see it for their own machines and for those with an
agent in the workspace; a guest sees none.

## Programs outside, through `/mcp`

Another program that speaks the tool protocol can work in your workspaces at `<address>/mcp`, or `<address>/w/<slug>/mcp`
for one workspace. It signs in through a consent screen (read, or read and write), or uses a personal key. It can do what
you can do, within the consent, and never members, keys, secrets or deletion. You see your connections and their log and
can end them, under Settings › Developer access, where keys are made too. The log holds the last 30 days of calls,
without what was said or read. This needs `REEMOAT_TEAM_PUBLIC_URL`.

A personal key has a name and, if chosen, an end (the page offers 90 days), a scope (everything, or the tools to read, or to read
and write) and one workspace it is held to. `docs/TEAM-API.md` says what each closes.

## Command line

`pnpm reemoat <command>` (or `tsx packages/cli/src/bin.ts`), with `REEMOAT_SERVER` set to the address you sign in at and
`REEMOAT_API_KEY` to a key made under Settings › Developer access.

```sh
reemoat workspaces | machines | agents | projects | members
reemoat task add --title "Fix the login" --assignee <agent>
reemoat task list --mine
reemoat task wait ID-12 --until "run finished"
reemoat run show <run> --follow
reemoat chat <agent> "what changed this week?" --wait
reemoat doc list
reemoat file put ID-12 ./report.pdf
reemoat mcp
```

`--workspace` or `REEMOAT_WORKSPACE` is needed only if you are in several. `--json` prints machine-readable answers.
Exit codes: 0 ok, 1 refused, 2 usage, 5 unreachable, 6 wait timed out. `reemoat mcp` offers the server's tools to
programs that only start local tool servers. Run `reemoat --help` for every option.

## First start

See [The team server on one computer](../deploy/README.md#the-team-server-on-one-computer) for `deploy/team.sh`, the
reverse proxy and backups. In that stack a code host app's private key goes in the settings file as
`REEMOAT_TEAM_GITHUB_APP_PRIVATE_KEY`, on one line with `\n` for each line break.
GitHub no longer needs those variables. An admin of the server presses `Set up` under Settings › Server settings ›
GitHub and GitHub makes the app from what the server sends it; this needs `REEMOAT_TEAM_SECRET_KEY` and `REEMOAT_TEAM_PUBLIC_URL`. Variables that are all set
still win over an app made this way.
The app is made once for the server and is public, so whoever owns or administers a workspace connects a GitHub account or
organisation of their own under Settings › Code. An installation counts only in the workspace where somebody proved to manage it, and one made by
a stranger from the app's page on GitHub does nothing here.
 Choose the public address before the first start: machines and tokens carry it.

## Updating

On the server's host: move the checkout to the release (`git fetch --tags && git checkout --detach v<version>`), then
`deploy/team.sh update`. It builds, backs up, restarts and waits for both servers; if they do not answer it prints the
backup and the commands that restore it. Machines then update their own daemons.

The same from GitHub is the `deploy-team` workflow, run by hand with a ref, once you have done the first `up` yourself. It
refuses a commit whose `check` run is not green, and a host where the checkout has changes or no server was put up. It
reads its own environment, `team-production`, with the secrets `TEAM_DEPLOY_HOST`, `TEAM_DEPLOY_USER`,
`TEAM_DEPLOY_SSH_KEY` and `TEAM_DEPLOY_KNOWN_HOSTS`, and the variable `TEAM_DEPLOY_DIR` (default `~/reemoat`).

A server of the older system is a different program on a different host and is not updated by either.

## Environment variables

Variables the team server reads, then those of the daemon, the deploy script and the tests.

| Variable | Default | What it does |
| --- | --- | --- |
| `REEMOAT_TEAM_DATABASE_URL` | required | PostgreSQL connection address |
| `REEMOAT_TEAM_IDENTITY_URL` | required | Where the identity server is |
| `REEMOAT_TEAM_IDENTITY_KEY` | none | Shared key to ask identity which accounts are switched on. Without it all are taken to be |
| `REEMOAT_TEAM_HOST` | `127.0.0.1` | Address to listen on |
| `REEMOAT_TEAM_PORT` | `7890` | Port to listen on |
| `REEMOAT_TEAM_PUBLIC_URL` | none | The server's own public address. Needed for app sign-in and `/mcp`; the server refuses to fetch it |
| `REEMOAT_TEAM_PAGE` | none (set in the image) | Folder of the built page |
| `REEMOAT_TEAM_FILES` | none (set in the image) | Folder for uploaded files. Without it no files are kept |
| `REEMOAT_TEAM_SECRET_KEY` | none | 32 bytes in base64 that stored secrets are sealed under. Without it, agent environment and arguments are stored plain, and features that hold credentials are refused |
| `REEMOAT_TEAM_TRUSTED_PROXY_HOPS` | `0` | Proxies of yours in front, 0 to 8, for `x-forwarded-*` |
| `REEMOAT_TEAM_WORKSPACE_CREATION` | `everyone` | Who may create a workspace: `everyone` or `admins` |
| `REEMOAT_TEAM_WORKSPACES_PER_PERSON` | `0` | How many workspaces one person may create; `0` is no limit |
| `REEMOAT_TEAM_GIT_ALLOW` | none | `host[:port]` and address ranges, comma separated, that code host connections may reach besides the public internet. An admin of the server adds more on the page, without a restart |
| `REEMOAT_TEAM_GITHUB_API_URL` | public service | API address, for a self-hosted code host |
| `REEMOAT_TEAM_GITHUB_WEB_URL` | public service | Web address, likewise |
| `REEMOAT_TEAM_GITHUB_APP_ID` | none | Your app's id |
| `REEMOAT_TEAM_GITHUB_APP_SLUG` | none | Your app's short name |
| `REEMOAT_TEAM_GITHUB_APP_CLIENT_ID` | none | Your app's client id |
| `REEMOAT_TEAM_GITHUB_APP_CLIENT_SECRET` | none | Your app's client secret |
| `REEMOAT_TEAM_GITHUB_APP_PRIVATE_KEY` | none | Your app's private key, PEM |
| `REEMOAT_TEAM_GITHUB_APP_PRIVATE_KEY_FILE` | none | A file holding it, if the variable above is unset. Not passed into the `team.sh` stack |
| `REEMOAT_TEAM_GITHUB_WEBHOOK_SECRET` | none | Secret the app's webhooks are signed with |
| `REEMOAT_TEAM_URL` | none | Daemon: the team server to link to |
| `REEMOAT_TEAM_DB_PASSWORD` | made by `team.sh` | Deploy: the database password |
| `REEMOAT_TEAM_PUBLISH` | `127.0.0.1` | Deploy: host address the port is published on |
| `REEMOAT_TEAM_ENV_FILE` | `~/.reemoat/team.env` | Deploy: the settings file |
| `REEMOAT_TEAM_WAIT` | `120` | Deploy: seconds to wait for health |
| `REEMOAT_TEAM_TEST_DATABASE_URL` | none | Tests: a database server to use instead of a throwaway container |

## What the server sees and keeps

It keeps everything that makes up a workspace: people and roles, tasks, comments, chats, documents, files, run prompts,
run events (what the agent said and which tools it called), outcomes and usage. It relays the live view of a machine's
session to that machine's owner, so it can read that traffic too; it is not end-to-end encrypted. Secrets are sealed with
the secret key where there is one; a webhook's signing secret is only ever kept sealed. A webhook's address key and a
command tool server's arguments are stored as they are, with or without it. Whoever runs the server can read all of it.
The keys a run works on GitHub with are made by the server and held in its memory only, never stored.
Of each agent program's plan a machine says the plan's name, the share used of each window, when it resets and any credit
balance, never the account's name, address or sign-in.
What a person writes under "About you" is kept too. Only they read it back through the API, but it goes into the brief of
the runs and chat turns they start, so the owner of the machine that runs one reads it. It is deleted with the account.

It never: reads a machine's folders by itself; starts an agent except as the queue says; writes a person's sign-in
credential to its database (it asks identity and remembers the answer for at most 10 seconds); gives an agent a connected app's token; or follows
a redirect with a code host key attached.

The change feed keeps 7 days; a page or script further behind reads the workspace again. Run events are not pruned.
Webhook bodies are dropped after thirty days.

## What does not exist, on purpose

- No agents run on the server. It only queues.
- No relay in this setup: machines dial the server directly.
- No sandbox around an agent. It runs as the machine's user.
- No permission setting for a run. An agent's run has full access: nothing but the agent's own judgement stands between it
  and that user's files, keys and network, a run over a stranger's pull request included. claude runs in Bypass
  permissions and codex in Full access; where claude does not offer the mode, as under root, it runs in Auto.
- No end-to-end encryption between the page and a machine through this server.
- No route to the identity server's administration beyond users, settings and mail. The rest is `cpctl`, on the server.
