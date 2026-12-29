<p align="center">
  <img src="packages/web/public/favicon.svg" width="76" alt="">
</p>

<h1 align="center">Reemoat</h1>

<p align="center"><b>Your agents work. You sleep.</b></p>

<p align="center">
  One server a team shares, where people give work to coding agents<br>
  that run on their own computers. Self-hosted.
</p>

<p align="center">
  <a href="https://github.com/rends-east/reemoat/actions/workflows/check.yml"><img src="https://github.com/rends-east/reemoat/actions/workflows/check.yml/badge.svg" alt="check"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="license: Apache-2.0"></a>
</p>

## What it is

- **The team server** keeps workspaces, tasks, chats, documents and the queue of work, and is the one address the page,
  scripts and machines talk to.
- **An identity server** behind it holds accounts, sign-in, keys and mail.
- **A machine** is a computer running the daemon. It dials the server by itself, so it needs no open port. Agents run
  there, as that computer's user, and nowhere else.

**The server sees what is written to it** and whoever runs it can read all of it. It is not end-to-end encrypted.
**There is no sandbox**: an agent has your files, credentials and network, as in your own terminal.
[SECURITY.md](SECURITY.md) says who can do what.

## What it does

- **Agents**: Claude Code, Codex, OpenCode, Kimi Code, Grok Build, Cursor, and other programs that speak
  [ACP](https://agentclientprotocol.com). An agent is a name placed on a machine, with a folder, instructions, skills and
  a list of who may start it.
- **Tasks** with statuses, processes, projects, comments, wake-ups and a queue of runs. In a worktree, each conversation
  gets its own branch.
- **Chats** with an agent, private to you.
- **Documents** with versions and discussions that agents can read and edit.
- **Autopilots** that start work on a schedule, on a webhook or by hand.
- **Squads** of agents and people with a leader.
- **Skills**, **tool servers** and **connected apps**, whose tokens stay on the server.
- **Messengers**: Telegram, Slack, Lark, DingTalk and WeCom.
- **Git hosts**: GitHub, GitLab, Gitea and Forgejo, with pull requests and checks on tasks.
- **Programs outside**, over MCP at `/mcp`, and a command line, `reemoat`.

[docs/TEAM.md](docs/TEAM.md) describes each of these.

## Install your own server

Needs Docker with the compose plugin, and git.

```sh
git clone https://github.com/rends-east/reemoat.git ~/srv/reemoat
cd ~/srv/reemoat
deploy/team.sh up --url https://team.example
```

The first `up` writes the settings to `~/.reemoat/team.env` and prints the password of the account `admin` once. The
server listens on `127.0.0.1:7890`; TLS is your own proxy's, in front of it. Choose the address before the first start,
because tokens and machines carry it. [deploy/README.md](deploy/README.md) covers the proxy, backups and updates.

## Connect a machine

The page gives a command with your server's address and a one-time setup code in it: run it on the computer. It installs
the daemon as a user service and links it. Without a code, with your server's address in place of `team.example`:

```sh
curl -fsSL https://team.example/install.sh | sh
```

The same file is attached to every release; that copy asks which server, or takes `--url https://team.example`. The machine needs git, and Node 24 or newer (the installer
puts one under `~/.reemoat` if there is none). The installer checks out the tag matching the server's version; `--ref`
picks another commit, which a server built from an unreleased checkout needs. No agent is installed with the daemon:
set one up from the machine's settings on the page, or pass `--install-agents claude,codex`.

## Develop and check

Node 24 or newer and pnpm. Nothing is built for the server side: it runs from source with `tsx`.

```sh
pnpm install
pnpm cp                                   # identity, on 7888
REEMOAT_TEAM_DATABASE_URL=postgres://… REEMOAT_TEAM_IDENTITY_URL=http://127.0.0.1:7888 pnpm --filter @reemoat/team team
REEMOAT_TEAM_DEV_URL=http://127.0.0.1:7890 pnpm web   # the page, with Vite
pnpm typecheck
pnpm check                                # every check, one after another
```

`pnpm check` has no test framework under it: each check is a script. `teamcheck` needs Docker, or a PostgreSQL named by
`REEMOAT_TEAM_TEST_DATABASE_URL`. `pnpm imagecheck` and `pnpm gitfloor` need the network and are not part of it.

## Documentation

| | |
|---|---|
| `docs/TEAM.md` | The team server: what it is, machines, settings |
| `docs/TEAM-API.md` | The team server's HTTP API |
| `docs/API.md` | The HTTP surface of the daemon and the identity server, 206 routes |
| `docs/PLUGINS.md` | Writing a plugin for a machine |
| `docs/RELEASING.md` | Versions and what a tag does |
| `docs/DECISIONS.md` | Why it is built this way: 1291 entries, a record that includes what was since removed |
| `deploy/README.md` | Deploying and updating |
| `CLAUDE.md`, `.claude/rules/` | What you need to change the code |
| `legacy/README.md` | What is kept and not run |
| `CHANGELOG.md` | What changed |
| `SECURITY.md` | The trust model, and how to report |

## License

[Apache-2.0](LICENSE), except `legacy/`, which stays under [AGPL-3.0-only](legacy/LICENSE), as does every version before
0.16.0. The name and the logo are not licensed with the code. Third-party licenses, and the one dependency that is **not** open
source, are in [`THIRD-PARTY.md`](THIRD-PARTY.md).

The Terms of Use, Acceptable Use Policy and Privacy Policy in
`packages/web/src/legal/` are **one operator's terms rather than this software's**,
and they are adapted from texts under CC BY 4.0 and CC0. If you run your own control
plane, replace the `OPERATOR` block in `packages/web/src/legal/operator.ts` and read
them: serving them unchanged names a
party your users have never dealt with. Nothing in them restricts any right this
license grants you.
