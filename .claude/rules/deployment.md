---
paths:
  - deploy/*
  - deploy/docker/*
  - deploy/launchd/*
  - deploy/systemd/*
  - .github/workflows/*
  - scripts/deploycheck.ts
  - scripts/imagecheck.ts
---

## Commands

```bash
curl -fsSL https://team.example/install.sh | sh
                                     # a machine, nothing to enrolled; the release's copy ASKS which server
  … | sh -s -- --url https://team.example  # or names it (REEMOAT_CONTROL_PLANE too)
  … | sh -s -- --enroll-code ec_…    # a minted code: no sign-in, no new machine
  … | sh -s -- --uninstall [--purge] # remove the unit, delete nothing; --purge deletes DB, checkout,
                                     #   worktrees and ~/.reemoat/servers, naming them first (Q7.148)
deploy/agents.sh --check | --only kimi | --refresh-only | --fail-if-locked
                                     # preview; one harness (a press); fetch nothing (deploy.sh,
                                     #   daily); exit 3 if another run holds the lock
deploy/agents.sh --source npm | --channel stable   # REEMOAT_AGENT_SOURCE / REEMOAT_AGENT_CHANNEL (Q4.115)
deploy/install.sh daemon [--non-interactive]  # enrolls with a server; flag: env file only
deploy/deploy.sh [--ref <sha>] [--service daemon]  # update; --ref is also the rollback
deploy/team.sh up                    # PostgreSQL, identity and the team server, in containers
```

## The one-liner

**`deploy/bootstrap.sh` is served at `/install.sh`; the names differ on purpose.** It
gets a machine from nothing and **hands off to `install.sh`** rather than
reimplementing unit rendering, `runtime_path` or the probe. An env file in place makes
the install non-interactive: interview and refusal-to-start are gated on
`cmp -s "$ENV_FILE" "$ENV_EXAMPLE"`. `services/premium`'s cloud-init relies on it.

**Which control plane: `--url`/`REEMOAT_CONTROL_PLANE`, else the origin `GET /install.sh`
substituted, else it asks, with no default.** `deploycheck` asserts real hosts are
named only inside `resolve_control_plane`, the hosted one is never the menu's first
row and is assigned only behind its answer. The README downloads a release asset,
never a control plane, so a download URL never picks the fleet; `ci-release.sh`'s
`publish` uploads `deploy/bootstrap.sh` as `install.sh`, and `docscheck` pins the
README's URL to `SOURCE_URL` plus that name. Q4.112.

**The substituted origin is `installOrigin`**: `cp-machines.md`, Q1.627.

**The menu is sign in or API key**; sign-up is a line naming `$CP/register`. With
`--enroll-code` on a host whose env file names `$CP`, `reenroll` moves one line and
puts the old file back if the start did not enroll; another control plane is
refused. `require_supervisor` refuses a Linux without systemd before any request.
**`sudo` runs in `linger_step` alone** (same text in `lib.sh`): `enable-linger`
unprivileged before the machine is made, measured on the marker file, then `sudo`
behind one tty answer, or `sudo -n` under `--yes`. Q4.106, Q1.625.

**One `main "$@"` on the last line**, so a truncated download runs nothing;
`deploycheck` asserts it. **stdin is the download**: questions go to `/dev/tty`;
`interactive()` (`[ -t 0 ] && [ -t 2 ]`) is not taught to redirect, which would break
every caller and `deploycheck`'s EOF-driven `ask` cases. **`PNPM_VERSION` and
`NODE_MAJOR` are tied to the root manifest by `deploycheck`**; `pincheck` does not
know them. **The machine is created before the clone**, so `409 machine_limit` is
cheap. **Only the enrollment code reaches disk**: an API key stays in memory; a minted
session is revoked with `DELETE /v1/me/sessions/current` (the `:id` form is below
`requirePasswordCurrent` and would 403).

**`--agent-source vendor|npm` and `--agent-channel stable|latest` go to the
bootstrap's `deploy/agents.sh` and into the env file** (`REEMOAT_AGENT_SOURCE=npm`,
`REEMOAT_AGENT_CHANNEL=stable`; defaults write nothing), so every refresh agrees. `parse_flags` refuses other
values; `existing_install` refuses both and names the env setting. The refresh
re-applies the channel with `claude install "$CHANNEL"`, never `claude update`, which
follows whatever the last install wrote. Q4.115.

## Deployment

**Two deployments.** The server side is `deploy/team.sh` and `deploy/docker/team.yml`; a daemon is a
unit on its host, installed by `install.sh` (Q4.1, Q4.2). One repository because `packages/control-plane`
imports the root `src/`; the identity server is per fleet and holds the signing key.

**`install.sh` is a wizard with a tty on stdin and stderr**, and without one still
writes the env file, renders the unit and refuses to start unconfigured. Q4.22. A
scraped marker carries its value: `admin password: ` never appears without it, both
scrapes are anchored `[^ ]+$`, the loop waits for key and password. Q4.31.

**Env files.** Every value is **single-quoted** (`run-daemon.sh` `.`-sources them, so
unquoted is code run as the daemon), and replacement avoids `awk -v`, which
escape-processes. Nothing in
`deploy/` knows this machine (root from the script, tools from `command -v`, paths
overridable); `render_unit` substitutes `@ENV_FILE@`, so an override must be in
`deploy.sh`'s environment too. Q4.9, Q4.32.

**The unit's PATH puts system directories first** (`/opt/homebrew/bin` is admin-writable
and would shadow `/usr/bin/git`, which `src/git.ts` spawns bare). `runtime_path` states
a disagreement and moves that tool's directory first, never refuses;
`REEMOAT_UNIT_PATH` overrides. Q4.8.

**Restart is gated on what changed.** A daemon restart costs **every in-flight turn and pending approval**, so
check for a session mid-turn or blocked first. `src/**` and `scripts/daemon.ts` restart it; **`RESTART_DEPS` is the
root `package.json` alone**, `pnpm-lock.yaml` no trigger (Q4.10). `^deploy/` is a trigger, and reloading is its own
verb: launchd `bootstrap` errors on a loaded label and `kickstart` re-reads nothing; systemd `enable --now` no-ops
on a running unit. Q4.15.

**`deploy.sh`** collects failures (`wait_healthy`, `svc_restart`) instead of stopping
half-way under `set -e`, Q4.16;
refuses a dirty tree (`git reset --hard`), resolves tools first, says what it runs,
honours `REEMOAT_DEPLOY_REQUIRE_SIGNATURE`, Q4.17, Q4.23; and ends at `/health`, with
the address from the service's env file, `REEMOAT_PORT=0` reported skipped, and a
probe that is not `curl` alone. Q4.19, Q4.24. **A unit that will not start is staged in `~/.reemoat/`**, never in
`~/Library/LaunchAgents` (bootstrapped at login, crash-looping under
`RunAtLoad`/`KeepAlive`) nor renamed there, a plist need not end in `.plist`; the test is "env file byte-for-byte the example", and the
interview writes a copy moved in after the last question. Q4.20, Q4.21.
**`UV_THREADPOOL_SIZE` is exported before `node` starts** by `run-daemon.sh` and the
`daemon` script; `scripts/daemon.ts`'s assignment runs after its imports. Q4.18.

## CI

**No workflow decides anything; a `ci-*.sh` script does, driven by `deploycheck`
through seams.**

- **Deploy** is `workflow_dispatch` only: `.github/workflows/deploy.yml` runs `deploy/ci-deploy.sh`, still written for
  an old installed control plane (`--service control-plane`, which `deploy.sh` now refuses). It refuses missing
  secrets, a non-green `check` and a daemon. Host key pinned from `DEPLOY_KNOWN_HOSTS`, never scanned. Q7.94.
- **Release** is a tag push: `deploy/ci-release.sh` verbs `plan`, `image`, `manifest`,
  `publish`, **each re-running every gate**. Refused: a tag the **six** version sites
  disagree with (both manifests, the root, `app.ts`'s `VERSION`, `src/version.ts`'s `DAEMON_VERSION`, the
  newest `CHANGELOG` heading), each naming its file; a non-green `check` (including
  `image`); a tag with a release **or an image**; an empty changelog section. A running
  `check` is waited for (`RELEASE_CHECK_WAIT_SECONDS`, 420s), no run refuses at once;
  `ci-deploy.sh` waits the same. Escapes `RELEASE_SKIP_CHECK_GATE`,
  `RELEASE_ALLOW_RETAG`; seams `GH`, `DOCKER`, `RELEASE_ROOT`.
- **`org.opencontainers.image.*` labels are derived from files** (`deploycheck` mutates
  the fixture). `source` is `SOURCE_URL`, not `repository.url`; with `GET /v1/instance`
  it is the only place the URL surfaces, so keep `SOURCE_URL`.
- **A tag publishes the image, `install.sh` and its checksum.** `manifest` needs `image` and `publish` needs both
  earlier jobs, with no `if:` overriding either.
- `plan` appends the licence and the source of the **tag**, from `SOURCE_URL`. `publish` does not ask image-exists; the
  release build has no `--load`. **`linux/amd64` only** (`RELEASE_PLATFORMS`); arm64
  needs an entry there and in `check.yml`.
- **Freshness**: `deploy/ci-freshness.sh` reads `@agentclientprotocol/*-acp` pins off
  `package.json` by shape, three questions each through `NPM_VIEW`. Behind is exit 0
  plus a row (`FRESHNESS_MAX_BEHIND` makes it a refusal), unlisted exit 2, unreachable
  exit 3. Weekly plus dispatch; `deploycheck` drives all five outcomes and reads
  `freshness.yml` back. `renovate.json`: proposals, `rangeStrategy: pin`, no
  automerge.
- **Scan**: `scan.yml`, CodeQL, dependency review and zizmor over a pull request. No release waits for it. Q4.135.

## Layout

| File | Holds |
|---|---|
| `deploy/lib.sh` | The **only** place that knows one machine from another: tools, units and their rendering and reload, `service_origin` |
| `deploy/deploy.sh` | On the daemon runs `deploy/agents.sh` **before** deciding the restart: source off the env file, prunes withheld, **`--refresh-only`**; an unfinished script is a stderr line, never a failed deploy |
| `deploy/run-daemon.sh` | What the supervisor runs; standalone |
| `deploy/agents.sh` | The agent CLIs (none vendored, Q4.114). `--source vendor` is vendor installers for three and npm for kimi; `npm` is all four under `~/.reemoat/toolchain`, a choice, never a fallback, deciding only how an *absent* harness installs — a present one refreshes through its own door (`provenance`). Callers: the bootstrap (`--install-agents`), `deploy.sh` and `src/agentupdate.ts` (`--refresh-only`), `src/agentinstall.ts` (`--only`). Exit 0 whatever vendors say, **3 only under `--fail-if-locked`**. `--only` is checked against `AGENTS` (= `AGENT_IDS`, `deploycheck`); `--skip` is not. `step: <agent> <phase>` is read only by `readStep`. A `mkdir` lock serialises callers; SIGPIPE ignored; the replaced npm build is kept one run, `--skip` being sampled at start. Writes `MANAGED_CLI_DIRS`, imported by `deploycheck`. `--skip <agent>` per live harness |
| `deploy/launchd/*.in`, `deploy/systemd/*.in` | One template per init system |
| `deploy/team.sh`, `deploy/docker/*` | The server side: filtered install, the page built in, PostgreSQL beside them |

## Easy to undo by accident

- `die` inside `$( )` ends only the subshell: a helper called that way assigns a global (`CP`, `resolve_control_plane`) or its caller checks first.
- `menu` in `bootstrap.sh`: Enter takes the first row, so nothing irreversible goes first; an unanswered one exits, since `return 1` there enrolls a second machine.
- No `trap` inside a helper: it replaces the script's own, which revokes the session or removes the half-written env file.
- `[ … ] && note` is never a function's last line: false, it ends the script under `set -e`.
- A secret goes by stdin, `curl -K` or `-e NAME` with no value, never argv; `umask` comes before the write, not `chmod` after it.
- `bootstrap.sh` repeats a few things of `lib.sh` on purpose: the checkout it finds may be older than the script.
- An agent's installer is downloaded whole and then run, never piped, never under `sudo`: run as root it leaves a program the user cannot update.
- The daemon's unit keeps `Restart=always` (it exits 0 on SIGTERM), `TimeoutStopSec` above its own 25 s, `KillMode=mixed` and `OOMPolicy=continue`.
- The launchd template sets no `ProcessType`: `Background` lets macOS starve the link to the server.
- A deploy workflow checks out its own commit, never `inputs.ref`: that script holds the server's key.
- The image installs where it runs: pnpm bakes the path into its shims. A root file it imports is named in the Dockerfile and `.dockerignore`.
