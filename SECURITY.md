# Security

Reemoat is a server a team shares, and computers that run coding agents for it. The agents run with no sandbox, as the
user of the computer they are on. This file says who can do what, what is known and accepted, and how to report a problem.

## Reporting

**Report privately**, through GitHub:
[**Security → Report a vulnerability**](https://github.com/rends-east/reemoat/security/advisories/new). Not in a public
issue: a report is more useful before it becomes instructions against other people's machines. There is no email address,
no bounty and no response-time commitment; one person maintains this.

Say what you did, what happened, and which part it touches: the team server (`packages/team`), the identity server
(`packages/control-plane`), the daemon (`src/`), the page (`packages/web`) or the command line (`packages/cli`). A
reproduction against a check (`pnpm teamcheck`, `pnpm identitycheck`, `pnpm daemoncheck`) is the most useful form.

Fixes land on `main` and go out in the next release. There are no backports.

## Who sees what

**Whoever runs the server sees everything written there**: people and roles, tasks, comments, chats, documents, files,
run prompts, what agents said and which tools they called, outcomes and usage. A machine owner's live view of a session
passes through the server too, so it can be read there. **Nothing here is end-to-end encrypted**, and the server does not
hold "nothing". If you do not trust whoever runs it, run your own.

**Whoever runs the server can run programs on every linked machine.** The server hands machines their work, with the
folder, instructions, environment and arguments it holds, and the identity server holds the key that signs the tokens a
machine accepts. Linking a machine trusts both.

Among members:

- A workspace is the boundary. Roles are owner, admin, member and guest; a guest sees only the projects that list them.
- A private project is open to the people on its list; only an owner joins one uninvited. Chats are read only by their
  owner. Documents are private or shared.
- What you may not see answers `404`, the same as what does not exist.
- A machine belongs to the account that enrolled it. Its owner places agents on it and says who may start each: only the
  owner, named members, or the whole workspace. Only the owner reads or sets an agent's environment and arguments.
  Whether others see the details of its tool calls is a setting of the agent; the workspace's owners and admins always do.

## What a machine does

**A machine runs what the people allowed to start its agents ask, as its owner's user.** The agent has that user's files,
credentials, SSH keys and network, the daemon's own machine key and the tokens of the runs beside it. **In a run started by the server, every permission request of the agent is allowed by
itself**, and a question it asks its user is cancelled: nobody is there to answer. So letting somebody start an agent is
letting them use your account on that computer. That is asked of whoever writes what the agent is told, too: an autopilot,
a wake-up or a squad is changed only by who may start its agents, and an agent's instructions only by its machine's owner.
But what colleagues write in tasks, comments and documents, and the workspace's own context, reaches the agent as text,
with no mark that would make it safe to obey. A worktree keeps conversations apart; it confines nothing.

- A run may take the repositories of its project and of its workspace's list: the daemon clones them into its own folder,
  with the App's key or the machine's own git, and keeps them there until the task is over and nothing in them is unsaved
  or unpushed. No hook of a fetched repository runs in the daemon's clone of it; its files run as the agent runs them.
- A project's folder on a machine is added and changed only by that machine's owner, and a run of anybody who may start
  an agent there works in it. Anybody of the project may take it off.
- Where a workspace has agents work on GitHub as the server's app, a machine whose agent runs there holds, for the run,
  a key that writes code and pull requests in the repositories that run may take. It lives an hour at most and is ended when the run
  is over. The agent can read it.
- The daemon dials the server; nothing dials the machine. A machine kept to its own computer opens no link at all.
- The server's release number makes a machine run that tag of its own `origin`, so whoever can tag there runs code on it;
  `REEMOAT_SELF_UPDATE=off` turns this off.
- The daemon's own listener is on `127.0.0.1` by default, needs a token, and refuses a web page from another origin and a
  `Host` that is not this computer. A program already running on the computer, holding a token, is not kept out.
- A person opening their own machine through the server sends a token of that machine, which the server passes on.
- The ▷ button on a command an agent wrote runs it on the machine, on a press, as you.
  `REEMOAT_RUN_COMMANDS=off` removes it.
- An agent can message other sessions on its machine and on its owner's other machines. The server carries those
  messages and keeps no body. The receiving agent weighs them by itself; `REEMOAT_PEER_MESSAGES=off` turns this off.
- A plugin is somebody else's code running as you. Its declared scopes are checked and shown before install, and are
  hygiene rather than a fence. What it draws in the page is data, never code.
- The environment an agent starts with has `REEMOAT_*` removed. That prevents accidents, not an agent reading them
  another way.
- Git hooks and LFS filters of a repository run, with your git configuration: the daemon sets no
  `GIT_NO_EXEC_CONFIG`. A settings file of an agent program that
  already allows a tool is obeyed by that program.
- The daemon runs vendors' installer scripts for agent programs when somebody presses to set one up, and refreshes them
  daily.

## What an agent's token may do

A run's token (`rt_`) opens only its own workspace, only a fixed list of calls, some with only listed fields, and only
while the run is live. It never sees more than both the person who started it and the machine's owner can see, at the
lower of their two roles. It cannot manage members, invitations, workspace settings or keys. It can create and change
tasks, comments, documents, skills, autopilots, squads and wake-ups within that sight, so **an agent's output can start
other agents**; a workspace's chain limit stops loops between them. A run for a messenger group may only read its chat
and use what its agent was given; a project check-in only advises. The list is `AGENT_MAY` in `packages/team/src/actor.ts`.

A squad's package carries its instructions, descriptions, roles and skills as they are written, so a secret typed into one
of them leaves with it. Bringing a package in lets the runs of that one task, asked for by the person who began it and
with nothing of anybody else's on it, make up to 50 agents that are that person's and run on their machines, with
instructions that came from the package, by default startable by every member.

A program outside, connected over `/mcp`, does what its person can do within the consent given (read, or read and write),
and never members, keys, secrets or deletion. A personal API key is the whole account unless it was made for less, apart
from the acts that ask for proof.

A turn of the agent builder is narrower still: its token opens one call, filling the draft of its own session, and the
server checks every field against what the person sees. It is given no repositories, skills, tool servers or files, and
the machine declines every permission it asks for but the one call of `agent_draft`, once each time. What a skill's description or a person's name says may steer
what it writes, which is why the person reads the draft and creates the agent themselves. claude is given none of its
own tools and no MCP server of the person's; codex, cursor, opencode and kimi are held to their read-only or plan mode,
which narrows and does not close; grok and added harnesses keep what their own settings allow without asking. Any but claude is told the names of colleagues' skills and not their descriptions.

## Secrets

- With `REEMOAT_TEAM_SECRET_KEY` set (`deploy/team.sh` makes one), agents' environment and arguments, code host tokens,
  app and bot credentials, tool server addresses, headers and environment, and webhook signing secrets are sealed in the
  database. Without it, environment and arguments are stored plain and the features that hold credentials are refused.
- Stored plain either way: a webhook's address key and a command tool server's arguments.
- Whoever runs the server has the key, so sealing protects a copy of the database, not against the operator.
- The server holds the GitHub app's private key, so whoever breaks into the server can write code and pull requests in
  every repository every account connected to it lets the app see, not only read them. Where an account has not approved
  writing, or the app does not ask for it, they cannot. A run's key is kept in memory only.
- As the app, any member's run may write only to the repositories an owner or admin listed for the workspace. A
  repository that only a project names is given no key.
- Calls to remote tool servers and apps are made by the server; the agent is given neither their address nor their token.
  A command tool server runs on the machine and gets its environment.
- An agent's environment values and secret-looking arguments, 8 characters or longer, are masked out of what its run
  reports before it leaves the machine. An agent can still send them elsewhere, or write them in another form.
- The server writes no sign-in credential to its database: it asks identity and remembers the answer for up to 10 seconds.
- The identity server wraps its signing keys under `REEMOAT_CP_KEY_SECRET`. A backup made by `deploy/team.sh backup` holds
  the databases, the files and the settings with every secret: keep it as closely as the server.
- The first account's password is printed once, by the first `up`. Change it.

## The page and the web

The page is served by the team server with a content policy that runs only its own scripts, allows no framing, and lets
it connect only to its own origin and `raw.githubusercontent.com` (plugin manifests). Images come from the origin,
`blob:` and `data:`. TLS is your own proxy's; without it, everything travels in the clear.

The server fetches an address that a person typed only after checking that it is public (or, for a code host, on the list of
`REEMOAT_TEAM_GIT_ALLOW` or the one an admin of the server keeps on the page), and follows no redirect with a secret attached. Webhooks are checked against their address key,
and their signature where one is set, before they act. Messengers are dialled out to.

`curl … | sh` of the installer runs whatever that address serves, with no signature to check it against. Read it first.

## Accounts

Passwords, with a login throttle; optionally Google sign-in, an authenticator app and passkeys (off unless `REEMOAT_CP_PASSKEYS=on`).
Changes that could take an account ask for proof again: the second step where one is on, else the password, else Google.
Who is still signed in at Google can give the last of these with no further question of Google's. Somebody trying
passwords or codes is slowed, never locked out by name, and the account's address is written to. Identity keeps, per sign-in, an address and a `User-Agent`. There is no access log of who
opened which machine.
Whoever can run commands on the server's host can turn an account's second step off (`deploy/team.sh two-factor-off`,
`pnpm cp:two-factor-off`); it asks for no sign-in, as that host already holds the database.

## In scope

Anything that lets somebody see or change what their role, a project, a chat or an agent's access list should keep from
them; reach a machine or start an agent they may not; make an agent's token or a program's token do more than above; get
past a password, second factor, session or throttle check; read a sealed secret, or leak one into a log, event, refusal or
list; run script in the page from stored content; make the server fetch a private address; or walk out of the daemon's
containment checks with a path, a symlink or an upload name.

## Out of scope

What is described above as the design: an agent doing anything its machine's user can; an allowed starter using that; the
server's operator reading or running anything; a plugin using the authority it was installed with; git hooks running.

There is a private key committed on purpose: `scripts/identitycheck.ts` carries a self-signed `CN=localhost` TLS key for a
fake mail server on loopback. Nothing trusts it.

The code in `legacy/` is not built, shipped or supported. An installation still running the old system from the tag
`relay-last` gets no fixes.
