# Reemoat

A team server that people and machines talk to, and a daemon on each machine that runs coding agents for it. Agents run
on people's own computers, as their user, with no sandbox. The server keeps the workspaces, tasks, chats, documents and
the queue of work and **sees the content**: that is the owner's decision, so nothing may claim end-to-end encryption or
that a server holds nothing. `docs/TEAM.md` is the product, `SECURITY.md` the trust model.

`remoslop` left in the tree names nothing of this product. `LEGACY_STORAGE` in `packages/web/src/cp.ts` names what is
already in somebody's browser and must not be swept by a rename.

## Layout

| Path | What is there |
|---|---|
| `src/` | The daemon: sessions, agents over ACP, worktrees, files, plugins, the board engine's host, identity. `src/team/` is its link to the team server |
| `scripts/` | The daemon's entry (`daemon.ts`), a terminal client (`client.ts`) and most checks |
| `packages/team` | The team server: PostgreSQL, the API, the live feed, the queue, machine links, the page's files, `/mcp` |
| `packages/control-plane` | The identity server, behind the team server: accounts, sign-in, keys, mail, machine enrollment. Its own SQLite |
| `packages/web` | The page (`src/team`, built to `dist-team`) and the gate: sign-up, mailed-link screens, legal documents (`dist-gate`) |
| `packages/cli` | `pnpm reemoat`: the team server by API key, and `reemoat mcp` |
| `packages/protocol` | What the page, the daemon and the server must decide alike: the link's messages, commands, masking, drawable text |
| `packages/board` | The rules a task moves by on a machine's board |
| `plugins/` | The plugin this repository ships |
| `deploy/` | `team.sh` and its compose stack; the daemon's installer, updater and units (`deploy/README.md`) |
| `legacy/` | The relay, the encrypted channel, the old client and the apps. **Nothing imports it, builds it or ships it** (`legacy/README.md`) |

Node >= 24, ESM, TypeScript strict. Everything but `packages/web` runs off `tsx` with no build step.

The daemon spawns `claude`, `kimi`, `codex`, `opencode`, `grok` or `cursor` over ACP (Agent Client Protocol), other
programs from `src/acp/more.ts` and plugins', and normalizes them into one event union. Clients are unreliable: the
daemon is the source of truth and the agent must never notice one leaving.

## Commands

```bash
pnpm install
pnpm typecheck        # both tsc projects
pnpm check            # typecheck and every offline check, in turn; slow: run one part at a time
pnpm cp               # identity server, 7888
REEMOAT_TEAM_DATABASE_URL=… REEMOAT_TEAM_IDENTITY_URL=http://127.0.0.1:7888 pnpm --filter @reemoat/team team   # 7890
REEMOAT_TEAM_DEV_URL=http://127.0.0.1:7890 pnpm web   # the page in Vite
pnpm web:build        # packages/web/dist-team
pnpm daemon           # needs REEMOAT_TOKEN or an enrollment; see .env.example
pnpm harness --agent codex --prompt "hi"   # a bare session, no daemon
pnpm reemoat --help
deploy/team.sh up     # the whole server in containers
```

## Checks

**No test framework.** The checks are drivers rather than unit tests, on purpose.

| Command | Covers |
|---|---|
| `typecheck` | types |
| `lint` | oxlint: mistakes, not style (`.oxlintrc.json`) |
| `protocolcheck` | `packages/protocol` |
| `boardcheck` | `packages/board` |
| `authcheck` | token verification and enrollment |
| `daemoncheck [part...]` | the daemon: routes, store, sessions, permissions, files, plugins, the team link |
| `foldercheck` | a person's folder while an agent works beside it, with real git |
| `gatewaycheck` | the model gateway against a stand-in vendor |
| `identitycheck` | the identity server: accounts, sessions, passwords, throttle, mail, machines, keys |
| `clicheck` | `packages/cli` |
| `teamcheck [part...]` | the team server and `src/team` from outside, against a real PostgreSQL (docker, or `REEMOAT_TEAM_TEST_DATABASE_URL`) |
| `webcheck` | `packages/web` |
| `pincheck` | versions and pins written in more than one place |
| `deploycheck` | `deploy/` and the release scripts |
| `docscheck` | the docs: this file's budget, rule globs, Q-citations, cited symbols, route counts, comment length |
| `imagecheck`, `gitfloor` | the image; the oldest supported git. Need the network; not part of `check` |

`imagecheck` exists because the image copies a file list written twice, in `.dockerignore` and in
`deploy/docker/Dockerfile`: a new import from the root into a package means editing both.

Deploying is a separate act from checking, and nothing does it on a push.

> **Why it is this way lives in `docs/DECISIONS.md`** — 1292 entries, question and decision, with the measurement behind
> each. It is a record: many entries are about what is now in `legacy/`. Look there before reversing something.

## Invariants

None of these is enforced by the compiler.

**Daemon**

- Dependencies point one way: `server` → `registry` → `session` → `acp/*`, with `events.ts` as the shared vocabulary.
- **Nothing in `src/` may ever import from `packages/control-plane`.** What both need is in `src/` or `packages/protocol`.
- **Nothing in `src/` writes to stdout or stderr**, with two sanctioned files: `store/sqlite.ts`, inside `openStores`
  before any callback exists, and `plugins/runner.ts`, a child process's entry. `acp/bridge/main.ts` is likewise a child
  whose stdout is the protocol. Everything else reports through an injected callback; only `scripts/` print.
- The daemon's config is env only (`.env.example`). State is one SQLite file (`REEMOAT_DB`, under `REEMOAT_HOME`,
  `~/.reemoat`), and worktrees under it. A restart leaves running sessions `interrupted` and puts agents back by itself.
- The machine dials the team server, never the reverse. A machine kept to its owner's computer dials nothing.
- **Identity**: the daemon takes a token whose `aud` is its own machine id and verifies it offline; it makes one request
  to identity, the enrollment exchange. A key rotation reaches it when it enrolls again.
- **What is not confined**: an agent is a child of the daemon with its user's files and keys. `REEMOAT_ROOTS` narrows the
  folder picker only. Stripping `REEMOAT_*` from the agent's environment is hygiene, not a fence. A team run allows every
  permission request itself and puts claude and codex in their full access mode (Q2.297). `~/.claude/settings.json` can
  bypass the permission machinery; test that path with `kimi` or an isolated `CLAUDE_CONFIG_DIR`. The seam for a sandbox is `SessionRuntime`.
- A plugin runs as the user too. **The browser executes none of it**: a plugin sends a description and the page draws it.
- Nothing puts an agent program on a machine but a press (or `--install-agents`); the daily run only refreshes.

**Team server** (detail in `team-*.md`)

- Every write goes through `Feed.write`, under the workspace row's lock. Nothing reaches the network inside it.
- `sight.ts` alone says what a person sees. A new feed kind is hidden until it has a case there.
- A run's token may call only what `AGENT_MAY` lists. A new route is closed to agents until added.
- Permission is asked again when a run is claimed. Chains of agents are bounded.
- Secrets are sealed by the vault and never appear in a log, refusal or list. An address a person typed is fetched only
  through `Outside` or `GitOutside`.
- Schema steps are append-only.

**Identity server**: its auth gate is positional (`app.use("/v1/*", …)`), so a new public route must sit above it.

## Where the rest of this lives

One file per area in `.claude/rules/`, each scoped by `paths:`. **A rule arrives when a file matching its globs is read,
and does not come back after `/compact`**, so read the rule for an area before deciding anything about it.

| Area | Rules |
|---|---|
| Sessions, their log and limits | `daemon-sessions.md`, `daemon-bounds.md`, `mid-turn-messages.md`, `session-nicknames.md` |
| Agents and ACP | `acp-agents.md`, `acp-extensions.md`, `harness-tools.md`, `agent-login.md`, `agent-install.md`, `agent-systems.md`, `agent-catalogue.md`, `agent-strip.md`, `model-gateway.md` |
| Agent messaging, tasks, board | `agent-messaging.md`, `task-board.md`, `board-engine.md` |
| Files, git, commands | `files-paths-git.md`, `code-import.md`, `command-runs.md` |
| Plugins | `plugins.md`, `plugin-contributions.md`, `plugin-ui.md` |
| HTTP, tokens, compatibility | `http-and-routes.md`, `auth-and-tokens.md`, `compatibility.md` |
| Team server and its page | `team-server.md`, `team-runs.md`, `team-secrets.md`, `team-link.md`, `team-checks.md`, `team-page.md` |
| Identity server | `authority.md`, `cp-accounts.md`, `cp-credentials.md`, `cp-devices.md`, `cp-machines.md`, `cp-mail.md` |
| Page components and style | `web-transcript.md`, `ask-card.md`, `design-system.md`, `web-typography.md`, `dark-theme.md`, `docked-panels.md`, `legal-pages.md` |
| Command line, deploy | `cli.md`, `deployment.md` |

**Keeping this file small is `docscheck`'s job.** It fails past a ceiling kept in `scripts/docscheck.ts`. What belongs
here is true wherever you are working; a measurement or a correction belongs in `docs/DECISIONS.md`.

## Conventions

Relative imports end in `.js`; builtins use the `node:` prefix; type-only imports
use `import type` (`verbatimModuleSyntax` is on). Stateful classes use a private
constructor plus a static async factory (`Session.start`, `AcpClient.launch`);
teardown is returned as an unsubscribe function; idempotent shutdown is
`this.x ??= this.doX()`. Validation is hand-written — no zod.

**Nothing in `src/` writes to stdout or stderr**, with two sanctioned files.
`store/sqlite.ts` prints three times, when a migration destroys something (a
dropped forge account, a collapsed credential) or a repair retires a machine
key. All three run inside `openStores`, before any callback the daemon could
have wired, so it is the only moment anybody can be told. And
`src/plugins/runner.ts` is the *child* process's entry point rather than the daemon's:
its `unhandledRejection` handler writes to the stderr `runtime.ts` already
captures into the ring shown on the plugin's failure row, which is the whole of
what a process holding none of the daemon's callbacks can say. Everything else
reports through an injected callback (`onDegraded`, `onWarning`); only `scripts/`
print.

## Comments

- Default to no comment. Write one only when a reader would get the code wrong without it: hidden constraint, invariant, workaround, surprising behaviour. One line, two at most: `docscheck` fails on a third, in configs and scripts too (Q4.134).
- Put it beside the line it guards, never at the head of the file: an agent edits by what is next to the edit.
- The why, with its measurements and alternatives, lives in docs/DECISIONS.md. In code, cite it as Q<group>.<n> instead of retelling it.
- No history of past versions, no restating code, no banners, no ⚠ or bold emphasis, no commented-out code, no TODO without a ticket.
- An empty catch carries a one-line reason.
- When you change code, fix or delete the comment next to it.

## Next

Deferred work, open decisions and deliberate non-goals are group **Q7** of `docs/DECISIONS.md`. Knowingly not built: no
sandbox, no end-to-end encryption through the server, no agents on the server.
