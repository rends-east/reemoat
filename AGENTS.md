# Reemoat

A team server that people and machines talk to, and a daemon on each machine that runs coding agents for it. Agents run
on people's own computers, as their user, with no sandbox. The server keeps the workspaces, tasks, chats, documents and
the queue of work and **sees the content**: that is the owner's decision, so nothing may claim end-to-end encryption or
that a server holds nothing. `docs/TEAM.md` is the product, `SECURITY.md` the trust model.

This file is for every coding agent. `CLAUDE.md` only imports it.

## Before you change or review a file

What must hold in one area is in `.claude/rules/*.md`: how its parts depend on each other, and the mistakes that no
compiler or check reports. Ask for the rules of your files once, before the first edit and before you judge a diff:

```bash
node scripts/rules-for.ts packages/team/src/labels.ts src/team/link.ts   # the files you will change, or ask about
node scripts/rules-for.ts                                                # staged, unstaged and untracked files
node scripts/rules-for.ts --base origin/team                             # a PR into team, including local changes
```

For a PR, use its actual base ref. If the branch is missing locally, name the changed files instead.
Short rules come whole. Of a long one come its statements, each with its line: open the lines of those your work touches
(`sed -n '32,42p'`), all of them in one command, and not the file. Name files rather than folders. Ask again when the work
moves to another area, or after your context was compacted. Claude Code is given some rules when it opens a file with
Read; the script names every one.

**In a review** read the diff whole, then hold it against every statement printed and every invariant below, one by one,
also for a new file that no rule names yet. Whatever the review did not cover, the last line of the answer names: silence
is read as "looked, and found nothing".

**Search before you read.** Several files run to thousands of lines (`src/{registry,server,session}.ts`, both `app.ts`,
`docs/DECISIONS.md` to 49,000), and a line of the API documents to 1,800 characters: find the symbol with `rg -n`, cut what
a search prints (`| cut -c1-200`), and read the lines around it rather than the file.

## Layout

| Path | What is there |
|---|---|
| `src/` | The daemon: sessions, agents over ACP, worktrees, files, plugins, the board engine's host, identity. `src/team/` is its link to the team server |
| `scripts/` | The daemon's entry (`daemon.ts`), a terminal client (`client.ts`) and most checks |
| `packages/team` | The team server: PostgreSQL, the API, the live feed, the queue, machine links, the page's files, `/mcp` |
| `packages/control-plane` | The identity server, behind the team server: accounts, sign-in, keys, mail, machine enrollment. Its own SQLite |
| `packages/web` | The page (`src/team`, built to `dist-team`) and the gate: sign-up, mailed-link screens, legal documents (`dist-gate`) |
| `packages/ui` | The kit every screen of the team page is built from. Its laws are `packages/ui/README.md`; read them before touching a screen |
| `packages/cli` | `pnpm reemoat`: the team server by API key, and `reemoat mcp` |
| `packages/protocol` | What the page, the daemon and the server must decide alike: the link's messages, commands, masking, drawable text |
| `packages/board` | The rules a task moves by on a machine's board |
| `plugins/` | The plugin this repository ships |
| `deploy/` | `team.sh` and its compose stack; the daemon's installer, updater and units (`deploy/README.md`) |
| `legacy/` | What the product was before. Nothing imports it, builds it or ships it; leave it alone |

Node >= 24, ESM, TypeScript strict. Everything but `packages/web` runs off `tsx` with no build step. `remoslop` names
nothing of this product, but `LEGACY_STORAGE` in `packages/web/src/cp.ts` names what is already in people's browsers and
stays as it is.

The daemon spawns `claude`, `kimi`, `codex`, `opencode`, `grok` or `cursor` over ACP (Agent Client Protocol), other
programs from `src/acp/more.ts` and plugins', and normalizes them into one event union. Clients are unreliable: the
daemon is the source of truth and the agent must never notice one leaving.

## Invariants

None of these is enforced by the compiler.

**Daemon**

- Dependencies point one way: `server` → `registry` → `session` → `acp/*`, with `events.ts` as the shared vocabulary.
- **Nothing in `src/` imports from `packages/control-plane`.** What both need is in `src/` or `packages/protocol`.
- **Nothing in `src/` writes to stdout or stderr.** It reports through an injected callback (`onDegraded`, `onWarning`)
  that a file in `scripts/` prints. The exceptions are `store/sqlite.ts` while the stores open, and the entries of two
  child processes: `plugins/runner.ts`, and `acp/bridge/main.ts`, whose stdout is the protocol.
- The daemon's config is env (`.env.example`); what the machine's settings screen stored overrides it. State is under
  `REEMOAT_HOME` (`~/.reemoat`): one SQLite file (`REEMOAT_DB`), worktrees, and the finishes the team server has not taken.
- A restart leaves running sessions `interrupted` and puts their agents back by itself, but for a team run's.
- The machine dials the team server, never the reverse. A machine kept to its owner's computer dials nothing.
- The daemon verifies a token offline; its `aud` is the machine's id. Its one request to identity is the enrollment.
- **An agent is not confined**: it is a child of the daemon with its user's files and keys. `REEMOAT_ROOTS` narrows the
  folder picker only, and stripping `REEMOAT_*` from its environment is hygiene, not a fence. A team run allows every
  permission request itself. The seam for a sandbox is `SessionRuntime`.
- `~/.claude/settings.json` can allow everything before a permission is asked: test that path with `kimi`, or with
  `CLAUDE_CONFIG_DIR` set to an empty folder.
- A plugin runs as the user too. **The browser executes none of it**: a plugin sends a description and the page draws it.
- Nothing puts an agent program on a machine but a press (or `--install-agents`); the daily run only refreshes.

**Team server**

- Every change in a workspace goes through `Feed.write`, under the workspace row's lock. Nothing reaches the network
  inside it.
- `sight.ts` alone says what a person sees. A new feed kind is hidden from everybody until it has a case there; a row sent
  with `emitTo` reaches the people it names and nobody else.
- A run's token may call only what `AGENT_MAY` lists, with the fields listed. A new route is closed to agents until added.
- Permission is asked again when a run is claimed. Chains of agents are bounded, so a new way for an agent to cause a run
  passes the chain along.
- Secrets are sealed by the vault and never appear in a log, refusal or list. An address a person typed is fetched only
  through `Outside` or `GitOutside`.
- Schema steps are append-only: a new file at the end of the list in `db.ts`, never an edit of a released one.

**Identity server**: its auth gate is positional (`app.use("/v1/*", …)`), so a new public route sits above it. Its schema
only grows.

## What changes together

| You changed | Then also |
|---|---|
| A route, field, limit or feed kind of the team server | `docs/TEAM-API.md` |
| A route of the daemon or of identity | `docs/API.md`, whose headings and the README count the routes |
| An event or type the page copies by hand, as in `src/events.ts` | the copy in `packages/web/src/wire.ts`; `webcheck` compares the two |
| A feed kind | `sight.ts`, and `apply.ts` or the store on the page |
| What a person using it would notice | a line under `## [Unreleased]` in `CHANGELOG.md`, with no Q-number |
| Something a rule describes | that rule |
| A choice somebody would otherwise undo | an entry in `docs/DECISIONS.md`, the record of why; look there before reversing something. Its counts are also in `README.md` and `.github/ISSUE_TEMPLATE/config.yml`: `docscheck` names each |
| An import from the root into a package | the image's file list, in `.dockerignore` and `deploy/docker/Dockerfile` |

## Checks

**No test framework.** The checks are drivers that run the real thing. Add yours to the one that covers the area, and see
it fail before the change where you can. All are `pnpm <name>`; `pnpm install` first.

| Check | Covers |
|---|---|
| `typecheck` | types |
| `daemoncheck [part...]` | the daemon: routes, store, sessions, permissions, files, plugins, the team link. All of it takes four minutes, a part some seconds |
| `foldercheck` | a person's folder while an agent works beside it, with real git |
| `teamcheck [part...]` | the team server and `src/team` from outside, against a real PostgreSQL (docker, or `REEMOAT_TEAM_TEST_DATABASE_URL`). Its parts are in `packages/team/scripts/teamcheck.ts` |
| `identitycheck`, `authcheck` | the identity server; token verification and enrollment |
| `webcheck` | `packages/web` and `packages/ui` |
| `gatewaycheck`, `protocolcheck`, `boardcheck`, `clicheck` | the model gateway; `packages/protocol`; `packages/board`; `packages/cli` |
| `docscheck` | docs, rules, cited decisions and symbols, route counts, comment length |
| `pincheck`, `deploycheck` | versions written in more than one place; `deploy/` and the release scripts |

**Name the parts you touched.** Find them with `rg -l <symbol> scripts packages/team/scripts -g 'daemoncheck.*.ts' -g 'teamcheck.*.ts'`.
Run e.g. `pnpm -s daemoncheck team-link tasks`. Check the exit status before filtering the output. All of `daemoncheck`
is for a change to what every part stands on (`session.ts`, `registry.ts`, `events.ts`, `server.ts`), once, at the end; CI
runs all of everything. `pnpm check` is all of them in turn, and slow; `imagecheck` and `gitfloor` need the network and are
not part of it.

To run the product by hand: `pnpm cp` (identity, 7888), `pnpm --filter @reemoat/team team` (7890, with
`REEMOAT_TEAM_DATABASE_URL` and `REEMOAT_TEAM_IDENTITY_URL`), `pnpm web` (the page, with `REEMOAT_TEAM_DEV_URL`),
`pnpm daemon` (see `.env.example`), `pnpm harness --agent codex --prompt "hi"` (a bare session). Deploying is a separate
act, and nothing does it on a push.

## Done

A change is done when what was asked works, a check proves it, the check of the area, `typecheck` and `docscheck` pass,
and what changes together was changed. Go on until then without asking: everything here runs locally and can be repeated.
Say which checks you ran and how they ended, and which you could not run. A review names a defect only with the line, and
what goes wrong because of it.

Commit, push, publish or deploy only when asked.

## Conventions

Relative imports end in `.js`; builtins use the `node:` prefix; type-only imports use `import type`. Stateful classes use a
private constructor plus a static async factory (`Session.start`, `AcpClient.launch`); teardown is returned as an
unsubscribe function; idempotent shutdown is `this.x ??= this.doX()`. Validation is hand-written, with no zod.

**Comments.** Default to none. Write one only where a reader would get the code wrong without it: a hidden constraint, an
invariant, a workaround. One line, two at most (`docscheck` fails on a third, in configs and scripts too), beside the line
it guards. The why and its history live in `docs/DECISIONS.md`, cited as Q<group>.<n>. No banners, no commented-out code,
no TODO without a ticket. An empty catch says its reason. When you change code, fix or delete the comment next to it.

Knowingly not built: a sandbox, end-to-end encryption through the server, agents on the server. Other deferred work and
non-goals are group Q7 of `docs/DECISIONS.md`.
