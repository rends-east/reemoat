# Deploying Reemoat

Two things are deployed from this repository: the **team server**, once, and a **daemon** on each machine that runs
agents.

| | team server | daemon |
|---|---|---|
| How many | one | one per host that runs agents |
| Put up with | `deploy/team.sh up` | the one-line installer, or `deploy/install.sh daemon` |
| Runs as | three containers: PostgreSQL, identity, team | a launchd / systemd *user* unit |
| Needs | Docker with the compose plugin, git | Node ≥ 24, pnpm and git ≥ 2.31 |
| Update | `deploy/team.sh update` | `deploy/deploy.sh` |
| Holds | accounts, the key that signs every token, the team's work and files | your sessions, their worktrees, your agents' logins |
| Restart costs | a few seconds; daemons link again by themselves | **every live session becomes `interrupted`** |

## The team server

`deploy/team.sh` runs the whole team server with Docker: PostgreSQL, the identity server and the team server, which is
the one address. The page, sign-in, the team API and the machines' links are all on it.

```sh
git clone https://github.com/rends-east/reemoat.git ~/srv/reemoat
cd ~/srv/reemoat
deploy/team.sh up --url https://team.example   # first time: settings, build, start, the first account's password
deploy/team.sh status                          # each service, and whether it answers
deploy/team.sh logs team                       # or postgres, identity; -f follows
deploy/team.sh down                            # stop; everything is kept
deploy/team.sh update                          # build this checkout, back up, restart, wait for health
deploy/team.sh backup [folder]                 # database, accounts and files together
deploy/team.sh restore <folder>                # asks first; the stack must be down
deploy/team.sh admin users                     # cpctl admin, inside the identity container
deploy/team.sh two-factor-off <name|address>   # somebody lost every second-step method, a sole admin too
```

The first `up` writes `~/.reemoat/team.env` with made-up secrets, readable by you alone, and prints the password of the
account `admin` once. The administrator's key that `admin` uses is kept beside it in `team-admin.env`. A backup holds
both files and so every secret of the server: keep it off this computer, and as closely as you would keep them.

The server listens on `127.0.0.1:7890`. `REEMOAT_TEAM_PUBLISH` and `REEMOAT_TEAM_PORT` change that. Mail and other
identity settings (`REEMOAT_CP_*`) go in the same file.

The address is written into the accounts' tokens and into every machine that joins, so choose it before the first `up`.
A machine joins with the command the page gives, `curl -fsSL <address>/install.sh | sh -s -- --enroll-code <code>`, and
the installer links its daemon to the team server by itself. `/v1/admin` is not reachable through the server.

`team.yml` is that stack: project `reemoat-team`, services `postgres`, `identity` and `team`, volumes `reemoat-team-db`,
`reemoat-team-identity` and `reemoat-team-files`. Only `team` publishes a port. It builds two images from the one
`Dockerfile`: the default target, tagged `reemoat/team-identity`, and `--target team`.

### TLS and a proxy in front

**TLS is your own proxy's**, in front of the server. The proxy must keep `Host`, send `x-forwarded-for` and
`x-forwarded-proto`, and pass WebSocket upgrades under `/team/`. For an `https` address the first `up` sets
`REEMOAT_TEAM_TRUSTED_PROXY_HOPS=1`; with nothing in front it must be 0.

**Raise its body limit, or uploads break and nothing here can tell you.** An attachment may be 100 MiB, and a proxy that
refuses it does so before the daemon sees the request.

| | |
|---|---|
| nginx | `client_max_body_size 110m;` (the default is **1 MB**) |
| Caddy | no limit by default |
| Cloudflare | 100 MB on the free and Pro plans, and not configurable |

### The pages identity serves

Besides the page itself, the identity server serves the screens whose flows begin in a mail client: `/register`,
`/confirm`, `/forgot`, `/reset`, `/verify` and the three legal documents. **`mail.public_url` must point at the
address people open**, since every confirmation, reset, verify and invitation link is built from it.
`REEMOAT_CP_INSTALL=0` turns off `GET /install.sh`, which is how the next machine joins.

### Rotating the signing key

```sh
deploy/team.sh admin signingkeys       # what exists, and which one signs
deploy/team.sh admin rotatekey         # mint a new one; the OLD one goes on signing
deploy/team.sh admin retirekey <kid>   # the switch: the next token is signed by the oldest key left
```

A daemon is handed the signing keys when it enrolls and at no other time, so after `rotatekey` enroll each machine again
with a new code before `retirekey`, which is refused while a machine has not been handed the new set. `--force` retires
anyway, for a leaked key: those machines refuse tokens signed by the new key until they enroll again.

`REEMOAT_CP_KEY_SECRET` wraps the private keys in identity's database; `team.sh` makes one on the first `up`. The service
refuses to start without the same value, so a backup must hold both, and it does.

## A machine that runs agents

### The one-liner

On a machine that has nothing on it yet:

```
curl -fsSL https://team.example/install.sh | sh
```

with your server's address: the page prints it whole. Each release carries the same file as `install.sh`. Take it from the
release's own page: while the older system is still live, releases of this one are not marked `latest`, and
`releases/latest` gives the **older** installer.

A computer holds one Reemoat daemon: both systems use the same service name, `~/.reemoat`, port `7887` and
`~/srv/reemoat`. The installer stops, before it changes anything, where a daemon is joined to another server. To move it:
`--uninstall`, then `mv ~/.reemoat ~/.reemoat.old`, then install again. Its sessions and worktrees stay in that folder.

**Three ways to say which server, and the download URL is not one of
them.** `--url` (or `REEMOAT_CONTROL_PLANE`) wins outright. Failing that, a copy
**served by the server** carries its own origin, which is
what the page's **Add a machine** prints and why there is nothing to type there. Failing
both — which is the release's copy — it **asks**, with no
default: a download URL says where the software is, and letting it also mean
"and join the author's fleet" is how a self-hoster's laptop ends up somewhere
they did not choose by pressing Enter.

The served copy is `text/plain` so it can be read in a browser before it is piped
into a shell; the release asset is the same file with no address in it. The script
still calls that server a control plane: it is the address `deploy/team.sh` puts up.

What it does, in order: refuses a Linux that does not run systemd, before it asks
for anything; checks this machine has git and a node ≥ 24 (installing
one under `~/.reemoat/toolchain` from the official tarball, checksum-verified, if
not); reads `GET /v1/instance` to learn whether that instance takes sign-ups, so
it can say where an account is made; asks for a credential; **makes the daemon
start at boot** (below); **creates the machine before it clones anything**, so a
refusal costs seconds rather than a clone, a ~220 MB `pnpm install` and ~700 MB of
agent CLIs; clones the version that instance runs; `pnpm install
--frozen-lockfile` (the daemon and the two ACP adapters — no CLI is vendored);
runs `deploy/agents.sh` for the coding-agent CLIs `--install-agents` names, and
for none by default; writes `~/.reemoat/daemon.env`; and then hands the rest to
`deploy/install.sh daemon --non-interactive`, which renders the unit, starts it
and probes it. It reimplements none of that.

Two things it asks for, and one it is only ever handed:

| | |
|---|---|
| signing in | name or email and a password, read off `/dev/tty` with echo off. The session it mints is revoked before the script exits. It creates no account: where `registration.enabled` is on it prints `<control-plane>/register`, which is the one sign-up form there is |
| an API key | pasted at the menu, or `REEMOAT_API_KEY=rk_…` (or `--api-key`, which is visible in `ps`). Used in memory to mint one code, then dropped; it is never written to disk |
| a setup code | `--enroll-code ec_…` — a flag, never a question. The page shows the whole command when a machine is added (**Add a machine**), and `cpctl provision` prints a code. Single-use, one hour, worth exactly one machine: it signs in to nothing and creates nothing. On a host already joined to that control plane it re-enrolls the daemon in place, and a code the daemon cannot redeem puts the previous settings back |

Flags: `--url`, `--api-key`, `--enroll-code`, `--label`, `--dir` (default
`~/srv/reemoat`), `--ref`, `--node`, `--agent-source vendor|npm`,
`--agent-channel stable|latest`, `--install-agents a,b`, `--yes`, `--uninstall`,
`--purge`, `--help`.

**What it will not do:** no package manager, nothing written to a shell profile,
and `sudo` for exactly one command, which it asks about first:
`sudo loginctl enable-linger <you>`, and only on a Linux that will not start your
services at boot without it. It tries that unprivileged before it asks; `--yes`
tries only a `sudo` that needs no password, and with no terminal and no `--yes`
nothing is run as root at all. The run's last lines say whether the daemon comes back by itself
after a reboot, with the command where it does not. Reemoat's own state is under
`~/.reemoat` and the checkout. The
coding-agent CLIs are not part of `pnpm install` — nothing vendors them any more —
but are installed by `deploy/agents.sh`, when somebody chooses **Set up** on the
page or `--install-agents` names them — claude, codex, opencode and
cursor with each vendor's own installer into the vendors' own directories
(`~/.local/bin`, `~/.local/share/claude`, `~/.local/share/cursor-agent`,
`~/.codex`, `~/.opencode`), because none of those installers is relocatable, and
kimi and grok from the npm registry into `~/.reemoat/toolchain`.
`--agent-source npm` installs every one that has a package from the npm registry
instead, everything under `~/.reemoat/toolchain`, for a machine that cannot reach
the vendors' hosts — cursor has none, so it takes its vendor's installer either way (point npm at your mirror the way npm is pointed
anywhere, in `~/.npmrc` or `npm_config_registry`); it is written into the env
file as `REEMOAT_AGENT_SOURCE=npm`, so the daemon's daily re-run of that script —
which is what keeps them current — agrees with the install. It is a choice rather
than a fallback: a vendor outage never switches a machine to a differently built
binary by itself. And it decides only how a CLI that is missing is installed — one
already on the machine keeps being refreshed the way it was installed — which is
also why the flag is refused on a machine that is already set up: the setting is
`REEMOAT_AGENT_SOURCE` in the env file, and the installer says so. Which of claude's
two release channels the machine follows is the same shape — `--agent-channel
stable|latest`, `latest` by default because the model list is what the binary
publishes and `stable` trailed it by weeks and a model, written into the env file
as `REEMOAT_AGENT_CHANNEL=stable` only when chosen, and re-applied by every daily
refresh rather than only by the install. `REEMOAT_AGENT_UPDATES=off` stops the re-run, and
`deploy/agents.sh --check` previews one. The daemon does not need node on *your*
`PATH` — `runtime_path` bakes the resolved one into the unit.

`--uninstall` stops the service, removes its unit, and removes a toolchain this
script installed — only once the service is confirmed stopped. If it cannot be
(a checkout it cannot find), it exits non-zero, leaves the toolchain the unit
still runs, and says which `--dir` would work. It **names your data and deletes
none of it**: the env file, the SQLite database and above all
`~/.reemoat/worktrees`, which holds git working copies that may carry uncommitted
work. The toolchain it removes holds the CLIs installed from npm — kimi and grok, and
every other one with a package under `--agent-source npm` — so those go with it;
the vendor-installed CLIs stay, and so does every sign-in, which lives in the
vendors' own directories (`~/.claude`, `~/.codex`, `~/.kimi-code`, `~/.grok`,
opencode's data directory, and cursor's — the macOS keychain, or
`~/.config/cursor` on Linux) that nothing here touches. `--purge`
deletes the data too, and always asks first, naming the database, the checkout,
every worktree and the desktop app's daemons for other servers under
`~/.reemoat/servers` — each of those a database and working copies of its own;
`--yes` answers. Neither retires the machine row — that is one tap
in the page's list of machines, and doing it here would mean the uninstall path held a
credential.

⚠ Under `curl … | sh` the script's **stdin is the download**, so every question
is asked on `/dev/tty` and nothing here reads stdin. With no terminal it prints
the non-interactive invocation and exits rather than silently skipping the
questions.

### From a clone

```sh
git clone https://github.com/rends-east/reemoat.git ~/srv/reemoat
cd ~/srv/reemoat
pnpm install --frozen-lockfile
deploy/install.sh daemon
```

From a terminal it is a wizard; run by a script it is a plain installer. It asks how the daemon should decide who is
asking: a shared secret for a single machine with no server, or enrollment against a server, with the address (by default
`http://127.0.0.1:7890`) and a code made there (`deploy/team.sh admin addmachine`, then `admin enroll`, or the page's
command). The daemon binds `127.0.0.1`; the team server is reached over a link the daemon dials.

A separate clone is the right shape rather than the directory you edit in: `deploy.sh` moves the checkout with
`git reset --hard`, and refuses a dirty tree.

### Without a terminal

With stdin or **stderr** not a tty, or with `--non-interactive`, nothing is asked. The environment file is written from
`.env.example`, the unit is rendered into `~/.reemoat/<label>.pending`, and the service is **not** started, because an
unconfigured one would be retried every ten seconds. Fill the file in and run it again; that run installs the unit,
removes the staged copy and starts it. A run against an already configured file does start it, which is what keeps
`install.sh` callable from a script.

### The environment file

Nothing in this repository reads a `.env` file on its own. The daemon's is `~/.reemoat/daemon.env`, seeded from
`.env.example`, moved by `REEMOAT_ENV_FILE`, and created `0600` inside a `0700` directory. The daemon exits 2 without
`REEMOAT_TOKEN` or `REEMOAT_AUTH=signed`. `REEMOAT_UNIT_PATH` replaces the `PATH` baked into the unit, needed only on a
machine with two copies of `node` or `git`.

## Update a daemon

```sh
deploy/deploy.sh                    # to origin/main
deploy/deploy.sh --ref v1.2.3       # or any commit-ish
deploy/deploy.sh --force            # redo the current commit
```

It fetches, refuses a dirty tree, resets to the ref, installs dependencies if the manifests moved, and then acts on what
changed:

| Changed | Effect |
|---|---|
| any `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` | `pnpm install`; no restart on its own |
| `src/**`, `scripts/daemon.ts`, root `package.json`, `deploy/run-daemon.sh` | the daemon restarts |
| `deploy/launchd/**`, `deploy/systemd/**` | the unit is re-rendered and reloaded, which restarts it |

Only the root `package.json` names what the daemon loads, so a dependency of the web page moving restarts nothing. Then
it waits for `GET /health` and exits non-zero if the daemon does not answer.

A daemon linked to a team server also does this by itself when the server is newer: `deploy/selfupdate.sh`, launched as a
job of its own, runs `deploy/deploy.sh --ref` and goes back if the new release does not answer. See `docs/TEAM.md`;
`REEMOAT_SELF_UPDATE=off` turns it off. Its lines are in the daemon's log, and under systemd in
`journalctl --user -u reemoat-update`.

### Rolling back

`deploy/deploy.sh --ref <older-sha>`: a deployment is a checkout, and pinning the commit is the whole of it.

## Operating a daemon

| | launchd (macOS) | systemd (Linux) |
|---|---|---|
| Unit | `~/Library/LaunchAgents/com.reemoat.daemon.plist` | `~/.config/systemd/user/reemoat-daemon.service` |
| Logs | `~/Library/Logs/reemoat/daemon.log` | `journalctl --user -u reemoat-daemon` |
| Restart | `launchctl kickstart -k gui/$(id -u)/com.reemoat.daemon` | `systemctl --user restart reemoat-daemon` |
| Stop | `launchctl bootout gui/$(id -u)/com.reemoat.daemon` | `systemctl --user stop reemoat-daemon` |

It is a **user** service: everything it stores lives under `$HOME`, and it must not run as root, or every agent it spawns
runs as root.

* **systemd**: a `--user` unit starts at boot only for a user with lingering on. Both installers turn it on before the
  first start, and say so where it is still off.
* **launchd**: a `gui/` agent starts when that user logs in, not at boot, because agent sign-ins live in the login
  keychain. A headless Mac needs automatic login.

Another init system: `deploy/run-daemon.sh` reads the environment file and `exec`s the daemon; point anything at it.
`install.sh daemon` and the restart half of `deploy.sh` will not work there, and say so.

A daemon kept to its owner's computer (`pnpm client local-only on`) dials no server until `local-only off`.

## An older server, with a relay

A server installed before the team server (`install.sh control-plane`, with its relay) is not migrated here, and nothing
in this checkout runs it: leave its checkout on the tag `relay-last` (commit `0c55b25`), where its documents and
`deploy.sh` are, and do not point that checkout's update at a later ref, which no longer knows `--service control-plane`.
Nothing here reads or changes its database. That database holds the fleet's signing key, so keep backing it up with that
checkout's `deploy/backup.sh`.

## Continuous deployment

**Nothing deploys on a push.** `.github/workflows/check.yml` runs the checks and `scan.yml` reads pull
requests for vulnerabilities. Two workflows deploy, both by hand:

- `deploy-team.yml` updates the team server with `deploy/ci-team.sh`, which checks the ref out on the host and runs
  `deploy/team.sh update`. Its environment, secrets and refusals are in [docs/TEAM.md](../docs/TEAM.md#updating). A
  failed health check fails the job and prints how to go back to the backup.
- `deploy.yml` updates a **control plane** of the older system, with `deploy/ci-deploy.sh`. From a branch of the older
  code it works as before. Here it refuses a ref with no such service before it reaches the host.

## Releasing

**A release is a tag push, and that is the one thing here that a push does start.**
It is not a contradiction of the section above: *when to deploy* is a judgement
about somebody's running work, and it stays manual; *what v0.1.0 is* was decided
the moment a person typed `git tag`. The tag is the record of that decision, so it
is also the trigger.

```bash
git tag v0.1.0 && git push origin v0.1.0
```

`.github/workflows/release.yml` decides nothing but the shape of its own graph,
the same way `deploy.yml` does not. `deploy/ci-release.sh` holds every gate, in
five verbs — `plan`, `image`, `manifest`, `app`, `publish` — and each of them
re-runs all of them, because a workflow is a graph somebody can re-run one job of.
`deploycheck` compares that list against the workflow's `run:` lines in both
directions, which is how the `app` verb came to be noticed: nine refusals, ~125
lines and no caller, with four documents describing the wiring anyway. It refuses:

- a tag the **six** places the version is written disagree with — the root
  manifest, both packages, `app.ts`'s `VERSION` and the newest dated heading in
  `CHANGELOG.md` — naming the file that disagrees;
- a commit whose `check` run is not green. Stronger than the deploy gate: the
  `check` workflow is green only if the `image` job is, so the image about to be
  pushed is the one `imagecheck` already built and started;
- a tag that already has a release **or an image**. The second matters more —
  GitHub refuses to create a release twice, and GHCR moves a tag without a word;
- an empty `CHANGELOG.md` section, since the release page is that section.

A `check` run that is **still going** is waited for rather than refused — up to
`RELEASE_CHECK_WAIT_SECONDS` (420 by default, polled every
`RELEASE_CHECK_POLL_SECONDS`). It has to be: `release.yml` fires on the tag push
and `check.yml` fires on that same push, so the gate always runs while the run it
is asking about is in flight. Reading the verdict once meant a release only
succeeded if the branch had been pushed minutes earlier, which is how v0.9.0's
first attempt died. A commit with **no** run at all is still an instant refusal —
that is what a missing `actions: read` looks like, and it must stay loud.

`RELEASE_SKIP_CHECK_GATE=1` and `RELEASE_ALLOW_RETAG=1` are the escapes, and both
are deliberately awkward to type. `deploycheck` drives all of it with no registry
and no forge.

**What it publishes:** a GitHub Release whose notes are the changelog section, and
`ghcr.io/rends-east/reemoat/team-identity` (the identity server's image) under three tags — the version, a
`sha-<12>`, and `latest`. No rolling `0.1` or `0`: under SemVer a 0.x minor is the
breaking one, so those names would promise stability they cannot keep. Build
provenance is attested, verifiable with `gh attestation verify`.

**`linux/amd64` only**, and the reason is the same one the Dockerfile gives against
alpine: `check.yml`'s image job runs on `ubuntu-latest`, so nothing has ever built
or started this image on arm64, and the release path is the wrong place for a
first. `RELEASE_PLATFORMS` is the one variable that changes it — and the price of
admission is a matching matrix entry in `check.yml`, so `imagecheck` gets there
first.

**The older system follows other names.** Its image is `control-plane`, which nothing here pushes, and the release is not
marked `latest` unless the repository variable `RELEASE_MARK_LATEST` is `1`: set it when the older system is retired.

`deploy/team.sh` builds its images from the checkout and pulls none of these.
