# Deploying Reemoat

Two **deployments** ship from this repository, and three *services*: the control
plane is two containers from one image. Install the deployment — or the
deployments — a given machine should run; `install.sh control-plane` brings the
relay up beside the API and asks no extra questions.

| | `control-plane` | `relay` | `daemon` |
|---|---|---|---|
| How many | one per fleet | one, beside it | one per host that runs agents |
| Typically lives | a Linux box with a public address | the same box | wherever the code you work on lives, usually behind NAT |
| Runs as | **a container**, under Docker | the same image, second container | a launchd / systemd *user* unit |
| Needs | Docker with the compose plugin, git, node (for `deploy/`'s own probes) | — | Node ≥ 24, pnpm and git ≥ 2.31 |
| Builds on update | its image — the API and the relay, no web bundle | the same image | nothing |
| Holds | the Ed25519 key that signs every token | every daemon's tunnel, and nothing durable | your sessions, their worktrees, your agents' logins |
| Restart costs | nothing anyone is holding | **every tunnel in the fleet**: ~10–45s of reconnecting per open session, every in-flight request | **every live session becomes `interrupted`** |

**More than one relay is possible and is its own document** —
[`RELAYS.md`](RELAYS.md). Read it *before* the first daemon enrolls rather than
when you need it: two values are baked into every daemon at enrollment and
changing either costs a visit to every machine.

That last row is the whole reason the first two are separate. The API's inputs
move constantly and the relay's move rarely, so as one container the cheap deploy
paid the expensive price every time.

They share a repository because `packages/control-plane` imports the root `src/`
(`../../../src/token.js` and friends), so neither can be checked out alone.
That is the whole of what they have in common.

Neither has a build step *in the checkout*: both run from source under `tsx`, and
neither compiles anything at all now that the web bundle has left the image — a
control-plane host needs no pnpm, no `node_modules` and no particular Node version — see
[`docker/README.md`](docker/README.md), which is where everything about that
service's deployment now lives.

**The control plane has no unit.** `install.sh control-plane` builds an image and
brings up a compose stack; there is one way to run it, and `deploy/compose.sh` is
the wrapper everything goes through. `deploy/run-cp.sh` is on no code path any more but is deliberately still here:
a rendered unit's `ExecStart` points at it, so removing it from the checkout
takes the service down at the next *reboot* — measured, `EX_CONFIG` and a
ten-second crash loop. It goes in the commit that removes the last unit.

A launchd or systemd unit left over from an
earlier install is not migrated automatically, and `deploy.sh` **refuses to run**
while one is present: the reset would delete the program that unit execs, and
nothing would fail until the next reboot. `install.sh control-plane` refuses too
when there is a populated `~/.reemoat/control-plane.db` and no volume to read
instead — starting there would mint a new signing key and un-enroll the fleet
while looking perfectly healthy. Follow the migration runbook in
`docker/README.md`; the database holds the fleet's signing key and has to be
carried across by hand.

## Install

### The one-liner

On a machine that has nothing on it yet:

```
curl -fsSL https://github.com/rends-east/reemoat/releases/latest/download/install.sh | sh
```

**Three ways to say which control plane, and the download URL is not one of
them.** `--url` (or `REEMOAT_CONTROL_PLANE`) wins outright. Failing that, a copy
**served by a control plane** carries that control plane's own origin, which is
what Settings → Machines prints and why there is nothing to type there. Failing
both — which is this command, fetched from the repository — it **asks**, with no
default: a download URL says where the software is, and letting it also mean
"and join the author's fleet" is how a self-hoster's laptop ends up somewhere
they did not choose by pressing Enter.

The served copy is `text/plain` so it can be read in a browser before it is piped
into a shell; the release asset is the same file with no address in it.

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
| a setup code | `--enroll-code ec_…` — a flag, never a question. The app shows the whole command for a machine that was added and never set up (Settings → Machines → the machine → **Setup command**), and `cpctl provision` prints a code. Single-use, one hour, worth exactly one machine: it signs in to nothing and creates nothing. On a host already joined to that control plane it re-enrolls the daemon in place, and a code the daemon cannot redeem puts the previous settings back |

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
but are installed by `deploy/agents.sh`, when somebody chooses **Set up** in the
app or `--install-agents` names them — claude, codex, opencode and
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
in Settings → Machines, and doing it here would mean the uninstall path held a
credential.

⚠ Under `curl … | sh` the script's **stdin is the download**, so every question
is asked on `/dev/tty` and nothing here reads stdin. With no terminal it prints
the non-interactive invocation and exits rather than silently skipping the
questions.


The two roles need different things from the host, so they are two blocks
rather than one. **The control plane needs no `pnpm install`** — its
dependencies, its Node and its web bundle are all built into the image, and a
checkout with an empty `node_modules` installs it perfectly well. Verified by
doing exactly that from a fresh clone.

```sh
# the machine that will be the control plane — docker, git and node, no pnpm
git clone https://github.com/rends-east/reemoat.git ~/srv/reemoat
cd ~/srv/reemoat
deploy/install.sh control-plane
```

```sh
# each machine that will run agents — this one does need the workspace
git clone https://github.com/rends-east/reemoat.git ~/srv/reemoat
cd ~/srv/reemoat
pnpm install --frozen-lockfile
deploy/install.sh daemon
```

Run it once per role. **From a terminal it is a wizard** and walks the whole way;
run by a script it is a plain installer (see below).

`install.sh control-plane` does not ask about the web UI. The gate is built into
the image and served with no switch — it has to be, since password recovery
depends on it — and the *app* is not in the image at all. The corollary is worth
knowing: running `pnpm web:build` on the host changes nothing that is served,
because nothing mounts `dist` unless you uncomment the line
`docker/compose.yml` carries for it. It asks who should be able to reach the service,
**including where the relay is published**, which is a second listener separate from the API: leaving that
to its `0.0.0.0` default is how an operator who chose "this machine only" ended up
publishing one anyway. It writes the answers, starts it, and catches the admin API
key the control plane prints exactly once on its first start, saving it to
`~/.reemoat/cpctl.env`. That key is stored only as a hash, so if nobody catches
it the only way back is deleting the database — and it is still in the service's
log afterwards, which the installer now says out loud and chmods accordingly. It
then offers to create the first person and prints their user id and a one-time
password, which they sign in to the app with and must change there.

`install.sh daemon` asks how the daemon should decide who is asking. If a control plane was installed on
the same machine, the first option registers this host and mints an enrollment
code **for you** — the two `cpctl` calls that used to be a checklist. Otherwise it
takes a control-plane URL and a code you minted there, or generates a shared
secret for a single machine with no control plane at all.

It no longer asks **how browsers will reach this daemon**, because there is one
answer: through the control plane's relay. That question existed while a machine's
`baseUrl` was its routing policy, and the defect it was written to fix — a wizard
registering a machine as relay-only while the daemon went on listening on
`0.0.0.0:7887`, a listener on every interface that the registry said did not
exist — is now unreachable rather than fixed. `.env.example` binds `127.0.0.1`,
which is the setting that actually makes the relay the only entrance.

`install.sh control-plane` no longer asks whether to **enable** the relay either.
It is required: every daemon dials it and every request goes through it, so a
control plane without one is a fleet nobody can reach, and `pnpm cp` refuses to
start rather than pretend otherwise.

So both roles on one machine is two commands, and a split fleet is two commands
plus one `cpctl admin enroll` on the control plane, whose output the daemon's
wizard asks for.

**A separate clone is the right shape**, as above, rather than deploying from the
directory you edit in. `deploy.sh` moves the checkout with `git reset --hard`; it
refuses to run against a dirty working tree, but a clone you never edit is the
version of that rule you cannot trip over.

### Without a terminal

With stdin or **stderr** not a tty — or with `--non-interactive` — nothing is
asked. The environment file is written from the matching `.env.example`, the
daemon's unit is rendered into `~/.reemoat/<label>.pending` (the control plane
has none — nothing is created, so nothing can start it), and the service is
**not** started,
because starting an unconfigured one means a supervisor retrying it every ten
seconds. Fill the file in and run it again; that run installs the unit, removes the
staged copy, and starts it.

Four details, each of which was once wrong:

* The tty test is stdin and **stderr**, not stdout. Every prompt is written to
  stderr and only `ask`'s return value goes to stdout, so testing stdout meant
  `install.sh control-plane | tee install.log` silently became the plain installer.
* The condition is "the environment file is still byte-for-byte the example", not
  "this run created it". Otherwise a wizard interrupted at a prompt left the raw
  example in place, and the next run took the "existing, left alone" branch —
  skipping the interview and this guard with it.
* The interview writes to a copy and moves it into place only after the last
  question. `cmp` alone was not enough: the control-plane wizard writes the bind
  address and *then* asks for the port, so an interrupt in between left a file that
  differed from the example and the next run skipped everything again — this time
  starting a half-configured service.
* The unit is **staged outside `~/Library/LaunchAgents`**, in `~/.reemoat/`.
  launchd bootstraps every plist in that directory at login and the template carries
  `RunAtLoad` and `KeepAlive`, so writing it there and printing "not started"
  produced exactly the ten-second crash-loop the message exists to avoid, beginning
  at the next reboot. `launchd.plist(5)` says a plist is only *expected* to end in
  `.plist`, which is a convention rather than a promise, so a `.plist.pending`
  sibling is not a safe place to leave one either. systemd does not autostart an
  un-enabled unit, so the same code path behaved oppositely on its two halves.

A non-interactive run against an **already configured** file does start the
service. That is the update path, and it is what keeps `install.sh` callable from a
script.

### The environment files

Nothing in this repository reads a `.env` file on its own. There is no dotenv
dependency and no `--env-file` anywhere, so the environment is whatever the
supervisor was given, and these files are where the wrappers read it from:

| Service | File | Seeded from | Override with |
|---|---|---|---|
| `daemon` | `~/.reemoat/daemon.env` | `.env.example` | `REEMOAT_ENV_FILE` |
| `control-plane` | `~/.reemoat/control-plane.env` | `packages/control-plane/.env.example` | `REEMOAT_CP_ENV_FILE` |
| `relay` | the control plane's, exactly | — | `REEMOAT_CP_ENV_FILE` |

**One file for both containers, deliberately.** They are two processes of one
deployment and the database path, the relay port and the issuer have to agree
between them or the pair does not work at all — a second file would be a second
place for them to disagree, silently, with a relay answering 401 to every request
because its `iss` no longer matches.

#### What a browser is served

**The gate, and nothing else.** Nine addresses — `/register`, `/confirm`,
`/forgot`, `/reset`, `/verify`, the three legal documents, and `/app` — served by
the control plane itself, from a bundle in its image. Not a separate service:
same process, same port, same container.

They are served because their flows *begin in a mail client*: `/confirm`,
`/reset` and `/verify` are links somebody opens in a browser, and
`POST /v1/forgot` is the only remedy this service has for a forgotten password.
`/app` is where each of them ends — the page saying the product is an app, with a
download link where `REEMOAT_CP_APP_DOWNLOAD_URL` names one.

**The app itself is not in the image and cannot be served from it.** The Reemoat
app carries its own copy of the interface, compiled into its binary, and never
downloads one. `/` and every address belonging to the app answer the JSON error
envelope — a **closed list** rather than an SPA fallback, so this is a property of
the image rather than of routing.

What does not change either way: `/health`, every `/v1` route, `/install.sh`, the
relay listener, the tunnel endpoint, enrollment, tokens, grants. `docs/API.md` has
the table.

⚠ **`mail.public_url` must point at whatever serves those nine addresses.** Every
confirmation, reset, verify and invitation link is built from it. Pointed
somewhere that does not serve them, they land on the error envelope —
`GET /v1/admin/settings` and `cpctl admin settings` report it as a problem when it
names a control plane with no gate. The gate also takes a **pasted link or code**,
for the case a mail client rewrites the URL and drops the fragment the token rides
on.

⚠ **Serving the whole app is not an option any more, and the variable that offered
it is deleted.** A browser holds no device key, so it cannot open the encrypted
channel a daemon is reached through — it could load the client and reach no machine
at all. `pnpm web` in dev is what replaced the checkout case; nothing serves a built
copy over HTTP. Q1.649.

`REEMOAT_CP_INSTALL=0` turns off `GET /install.sh`, which is how the next machine
joins. It is the only variable of its shape left — *either* a boolean *or* a path —
and `=1` means the built-in default, because `deploy/bootstrap.sh` really is in the
image.

Two more overrides exist and are install-time rather than runtime.
`REEMOAT_CPCTL_ENV` moves the admin-key file. `REEMOAT_UNIT_PATH` replaces the
`PATH` baked into the unit outright — needed only on a machine with two copies of
`node` or `git`, where the resolved one is put ahead of the system
directories and `install.sh` says so, naming the directory's mode if it is writable
by more than its owner.

Both are created `0600` inside a `0700` directory, beside the databases.

The daemon exits 2 without `REEMOAT_TOKEN` (or `REEMOAT_AUTH=signed`), and the
control plane exits 2 without `REEMOAT_CP_RELAY_URL`. Everything else on the
control plane has a default, which is exactly why its file is still worth
reading: the API is published on `127.0.0.1`, so out of the box it is a control
plane nothing outside that machine can reach.

Two settings decide whether a fleet works at all:

* `REEMOAT_CP_PUBLISH` — `127.0.0.1` by default, deliberately: this process
  holds the signing key, so exposing it should be a decision. It is the host side
  of the published port; `REEMOAT_CP_HOST` is the *in-container* bind and is
  pinned to `0.0.0.0` by `deploy/docker/compose.yml`, so editing it has no
  effect. Put a TLS terminator in front rather than publishing wide and
  unencrypted; browsers hold API keys against this origin. On Linux a published
  port is a DNAT rule evaluated before the chain `ufw` writes to, so name one
  interface address rather than `0.0.0.0`.
* `REEMOAT_CP_RELAY_URL` — the address daemons will dial, and it is **required**:
  every request to every machine goes down the tunnel its daemon holds, so a
  control plane without a relay is a fleet nobody can reach, and `pnpm cp`
  refuses to start rather than pretend otherwise. It must be the URL clients use,
  not the bind address: derived from the latter you get `http://0.0.0.0:7889`,
  which works nowhere. The one exception is `REEMOAT_CP_RELAY_MODE=none`, for an
  install that has no relay, as the team server's has not.

## Update

```sh
deploy/deploy.sh                          # to origin/main, whatever this host runs
deploy/deploy.sh --ref v1.2.3             # or any commit-ish
deploy/deploy.sh --service daemon         # just one, on a host running both
deploy/deploy.sh --force                  # redo the current commit
```

With no `--service` it acts on whatever is installed here, so the same command is
correct on a control-plane VPS and on a daemon host.

It fetches, refuses a dirty tree, resets to the ref, installs dependencies if the
manifests moved, and then does per-service work based on **what actually
changed**:

| Changed | Effect |
|---|---|
| any `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` | `pnpm install`, **only on a host running the daemon**. No restart on its own |
| `src/**`, `packages/control-plane/**`, `packages/web/**`, `deploy/docker/**`, `.dockerignore`, the manifests | the image rebuilds, **once**, for both containers |
| the rebuilt image having a **different id** | control plane recreates |
| that **and** `src/relay/**`, `src/{token,auth,http,cors}.ts`, `packages/control-plane/src/relay/**`, `store.ts`, `keys.ts`, `schema.sql`, the manifests | relay recreates — and *only* then |
| `deploy/docker/compose.yml`, `deploy/compose.sh` | both recreate |
| no relay container existing yet | relay is created, whatever the diff says |
| `src/**`, `scripts/daemon.ts`, root `package.json`, `deploy/run-daemon.sh` | daemon restarts |
| `deploy/launchd/**`, `deploy/systemd/**` | the daemon's unit re-rendered and reloaded, which restarts it |

Two things in that table are worth reading twice.

**A change under `packages/web` costs a rebuild, and what it rebuilds is the
gate.** That directory is still on `CP_IMAGE_INPUTS` as a whole prefix, because
the gate is built from `packages/web/src` plus `gate.html`, `vite.gate.config.ts`,
`tsconfig.json` and `public/` — a narrower pattern is one that misses a rebuild,
and `cp_image_fingerprint` would then inspect an image that was never built and
report "unchanged". What *has* changed is the blast radius: a screen somebody sees
after signing in is in the app's bundle, which this image does not carry, so it
costs no deploy here at all. And the relay is recreated only when the image moved
**and** something the relay is actually built from moved with it, so none of this
drops a tunnel.

What is left of the old escape-hatch paragraph is its one true half: a host
directory still cannot reach the container through the environment alone, because
`compose.yml` declares the volumes and `compose.sh` execs one fixed `-f`. The
commented web-bundle mount it argued about is gone with the variable that would have
named it — there is no browser UI to mount.

**The recreate is decided by what the image is, not by the paths.** A rebuild
whose layers all came from cache produces byte-identical layers and config and
nothing is recreated, so the path list above is what triggers a *build*; the
measurement is what triggers a restart. It errs safely — a cold cache says
"changed" when nothing did, and `compose up -d` is idempotent, so a wrong guess
costs a log line.

The measurement is `cp_image_fingerprint` and deliberately not `.Id`. With the
containerd image store `.Id` is the OCI index digest, which buildkit re-exports
on every build: three cached builds of an unchanged tree gave three ids while
`.RootFS` and `.Config` were byte-identical, so this used to recreate the control
plane on every deploy that rebuilt.

`src/**` still affects both, because both use it — but now it means "rebuild the
image" on one side and "restart the process" on the other, from one diff.

**Installing a dependency and restarting a service are separate rows, and that
is deliberate.** Only the *root* `package.json` names what the daemon loads, so
only it restarts one. `packages/web/package.json` and `pnpm-lock.yaml` trigger
the install and nothing else: they were once part of the restart test, which
meant a lucide-react bump turned every live session `interrupted` to deliver a
change to a bundle the daemon does not serve. The cost of the narrower rule is
stated rather than hidden — a transitive dependency of the daemon that moves in
the lockfile alone reaches the running process at its *next* restart, which is
what a running process does with its already-loaded modules regardless.

**`deploy/` is not exempt from its own gating.** A changed wrapper restarts the
service that runs it, and a changed unit template is re-rendered here rather than
waiting for somebody to run `install.sh` again. Before those two rows existed, a
new `KeepAlive` or `TimeoutStopSec` was checked out and took effect never.

Finally it waits for `GET /health` on each service and exits non-zero if one does
not answer, so "deployed" means more than "the supervisor did not complain". Every
target is probed even when an earlier one failed: they used to abort the loop, so
on a host running both, a daemon that failed its probe left the control plane
un-restarted and unmentioned, after the checkout had already moved.

Three cases report `skipped` rather than failing, and none of them fails the
deploy: no environment file, an environment file that will not source, and a
relay-only daemon with `REEMOAT_PORT=0`, which has no port to probe and no way to
learn one. The probe uses `curl` where it exists and node where it does not, so a
slim image without curl does not report every service as dead.

### Rolling back

`deploy/deploy.sh --ref <older-sha>`. There is no separate mechanism: a deployment
is a checkout, and pinning the commit is the whole of it.

On a host running the **published** image instead of a built one, the equivalent is
the image tag. Every release publishes `sha-<12>` alongside the version tag, and
that one is stable by construction — point `REEMOAT_CP_IMAGE` at the older of the
two and `deploy/compose.sh pull && deploy/compose.sh up -d`. The recreate is
decided the same way it always is, by `cp_image_fingerprint`, which reads what the
image *is* rather than where it came from.

## Operating

| | launchd (macOS) | systemd (Linux) |
|---|---|---|
| Unit | `~/Library/LaunchAgents/com.reemoat.<service>.plist` | `~/.config/systemd/user/reemoat-<service>.service` |
| Logs | `~/Library/Logs/reemoat/<service>.log` | `journalctl --user -u reemoat-<service>` |
| Restart | `launchctl kickstart -k gui/$(id -u)/com.reemoat.<service>` | `systemctl --user restart reemoat-<service>` |
| Stop | `launchctl bootout gui/$(id -u)/com.reemoat.<service>` | `systemctl --user stop reemoat-<service>` |

**This table is the daemon's.** The control plane has no unit, no plist and no
journal; its equivalents are `deploy/compose.sh ps`, `logs`, `up -d` and `down`.

The daemon is a **user** service: everything it stores lives under `$HOME`, and it
must not run as root, or every agent it spawns runs as root.

That has one setup consequence per platform, and neither is optional:

* **systemd** — a `--user` unit starts at boot only for a user with lingering on;
  without it the service stops when your last session ends and does not come back
  after a reboot. Both installers turn it on before the first start:
  `loginctl enable-linger` unprivileged, and where the system refuses that, one
  question and `sudo loginctl enable-linger <user>` (above). The answer is read off
  `/var/lib/systemd/linger/<user>`, the file logind reads at boot, and both say so
  where it is still off.
* **launchd** — a `gui/` agent starts when that user logs in, not at boot, and
  that is by design: agent sign-ins live in the login keychain. A headless Mac
  needs automatic login enabled.

Neither applies to the control plane any more, and that is one of the clearer
wins in moving it into a container: a stack under `restart: unless-stopped` is
supervised by the system Docker daemon, so it survives logout and reboot with no
lingering and no automatic login.

### If you put a proxy in front

Nothing here ships one, and `install.sh` recommends one twice: for TLS in front of
a service bound to loopback, and because `x-forwarded-for` is only worth believing
when something you control wrote it. If you have one, **it needs one setting**.

**Raise the body limit, or uploads break and nothing here can tell you.** An
attachment may be 100 MiB, and it streams straight through the relay to the daemon
— no service in this repository buffers it or caps it below that. A proxy that
does refuses with a 413 of its own, *before* the daemon sees the request, so the
chip in the composer shows a failure the daemon has no record of.

| | |
|---|---|
| nginx | `client_max_body_size 110m;` — the default is **1 MB**, which refuses almost every attachment |
| Caddy | no limit by default; only set `request_body { max_size }` if you want one |
| Cloudflare | 100 MB on the free and Pro plans, and **not configurable** — an attachment at the cap will not fit through it |

110m rather than 100m: `Content-Length` counts the whole request, and the file is
not the whole request.

Also give it a generous read timeout on `POST /sessions/:id/uploads`. The client
allows a slow upload up to 45 minutes and gives up on **stalling** rather than on
duration; a proxy that times out on duration will cut a transfer that is working.

### Backing up the control plane

**One command, and it is not optional.**

```sh
deploy/backup.sh --schedule        # daily at 04:17, via this host's own init
deploy/backup.sh                   # or take one now
```

The volume holds `signing_keys.private_pem` — the Ed25519 key that mints every
token in the fleet — plus every user, password hash, machine, grant, and the SMTP
password. A daemon holds the key set it enrolled with and takes later ones off its tunnel
dial, and that dial is authenticated by a tunnel key whose hash is in this file
too — so losing it is not a service to restore: it is a fresh enrollment code typed
on every machine in the fleet, by whoever owns it. `deploy/docker/README.md` says
so under *Migrating*, and until `backup.sh` existed the only thing this repository
offered was the five-line `VACUUM INTO` in that same file — a technique, never a
schedule, sitting inside a section about Time Machine.

`VACUUM INTO` rather than a copy, because the database runs in WAL mode and the
file on disk is not the database. It runs against the live service and needs no
downtime; each snapshot is verified with `PRAGMA integrity_check` before it counts
as one, kept 0600, and fourteen are retained.

⚠ **`--schedule` puts snapshots on the host they came from, which is not a
backup.** It removes the failure where nobody ever takes one; copying them off is
still yours. `--dir` points it at whatever you sync.

### Rotating the fleet's signing key

```sh
pnpm cpctl admin signingkeys     # what exists, and which one signs
pnpm cpctl admin rotatekey       # mint a new one; both are published, the OLD one goes on signing
pnpm cpctl admin fleet           # who has not been offered the new key set yet
pnpm cpctl admin retirekey <kid> # the switch: the next token is signed by the oldest key left
pnpm cpctl admin retirekey <kid> --force   # the same, with machines still behind: for a leaked key
```

**Two acts, and no visit to any machine.** A root key vouches for the signing
keys in a *statement*, and the relay hands the newest statement to every daemon
on its tunnel dial; a daemon that is already dialled in is told there is a newer
one on the relay's next ping and redials for it. So `rotatekey` reaches the fleet
by itself, within about a ping for machines that are online and on the next dial
for the rest, and because the **oldest** active key keeps signing, nothing stops
verifying in between. `retirekey` is the switch — and it is **refused** while a
dialled-in machine has not been offered the statement yet, naming the machines
as `admin fleet` lists them. `--force` retires anyway, which is what a leaked
key calls for: those machines refuse tokens until their next dial, and
restarting the relay makes every daemon dial at once. No more than 16 keys may
be active at a time — as many as a statement names — so `rotatekey` is refused
there until one is retired.

**What a retire costs, forced or not.** Every capability an app holds was signed
by the key just retired, and the relay stops verifying a retired key within a
second. An app mints a new one only 90 s before the old one expires, so with the
default 300 s lifetime every app reads its machines as unreachable for up to
210 s; nothing is lost, and each comes back by itself. A link between two
machines carries a 90-day capability, and that stays refused until its owner's
app is next opened. And the count is of machines that have not been *offered*
the statement, not of machines that took it: a daemon that was offered one and
refused it is not in it.

For a leaked database that is the whole remedy: `rotatekey`, restart the relay,
`retirekey` — with `--force` where a machine too old to take a statement is
still dialled in. Tokens the old key signed stop verifying at each daemon as it
takes the statement that no longer names it, not 300 s later.

⚠ **A daemon older than this takes no statement** — `cpctl admin fleet` lists it
as *announces none* — and for that machine rotation is still what it was: it
verifies against the set it captured at enrollment. Updating it is enough: a key
it holds introduces the root, a since-retired one too while the announcement has
room for it (eight entries, handovers and active keys first). Past that it has to
be re-enrolled. The control plane still refuses to retire the last active key.

⚠ **`cpctl` and the control plane are updated together, the control plane
first.** On a control plane from before statements `rotatekey` makes the new
key sign at once, so `rotatekey` and `retirekey` look for the root first and
stop, saying so, where there is none.

### Keeping the keys off the host

Two separate things, and neither is on by default.

**The database at rest.** Set `REEMOAT_CP_KEY_SECRET` in the control plane's env
file and the private keys in the database are stored wrapped under it; the first
start wraps what is there and scrubs the plain copies out of the file and its
write-ahead log. Snapshots and backups made before that start still hold the
key in the clear, so after first setting the secret run `rotatekey` and then
`retirekey` once: the key that signs from then on was never stored unwrapped.
A root made on this host before the secret is in those backups as well, and
handing it over, below, is what leaves them behind. From then on the service
**refuses to start** without the same value rather than mint a key no daemon
holds, so keep it somewhere the backups are not — a snapshot together with that
value is the signing key again.
`compose.yml` pins it empty on the relay, which shares the database file and
loads no private key. It protects a copied file or a leaked backup; somebody
running code on the host can still ask the service to sign.

**The root.** By default the control plane makes the root itself and keeps its
private half in the database, which is what makes rotation need no ceremony. To
keep it somewhere the control plane's host cannot reach:

```sh
pnpm cpctl root new --out ~/reemoat-root.pem     # on YOUR machine; prints the public half
pnpm cpctl admin root adopt '<that public jwk>'  # the server signs the handover, then erases its own
pnpm cpctl admin keyset draft | pnpm cpctl root sign --key ~/reemoat-root.pem | pnpm cpctl admin keyset install
```

From then on the last line is how a statement is made, after every `rotatekey`
and every `retirekey` — which say so — and `retirekey` is refused until a
statement names the key that would sign next. The draft is the server's own
word for which keys to vouch for, so `root sign` prints its issuer, its version
and every key id to stderr before signing — stdout stays the statement, so the
pipe is unchanged — and refuses a draft in which an id is not its key's own.
Pass `--expect <kid,kid,...>` with the ids you mean to vouch for, and it
refuses a draft that names anything but exactly those.

What it buys: somebody who takes the host can use the signing key they find
there, and cannot make the fleet accept one of their own, so
`rotatekey` + sign + `retirekey` from your machine ends it. What it costs: that
file is now the one thing that cannot be lost.

### Another init system

Not required, and less required than it was. The **control plane** needs none at
all — it is a container. For the **daemon**, `deploy/run-daemon.sh` is an ordinary
program that reads the environment file and `exec`s the service; point anything
at it. `install.sh daemon` and the restart half of `deploy.sh` are what will not
work there, and they say so rather than guess.

## The team server on one computer

`deploy/team.sh` runs the whole team server with Docker: PostgreSQL, the identity server and the team server, which is
the one address. The page, sign-in, the team API and the machines' links are all on it. There is no relay: identity runs
with `REEMOAT_CP_RELAY_MODE=none`, so a joining machine is given no relay address and dials none. A daemon that enrolled
while one was still named keeps dialing it, and logging that it cannot, until it enrolls again with a new code.

```sh
deploy/team.sh up --url https://team.example   # first time: settings, build, start, the first account's password
deploy/team.sh status                          # each service, and whether it answers
deploy/team.sh logs team                       # or postgres, identity; -f follows
deploy/team.sh down                            # stop; everything is kept
deploy/team.sh update                          # build this checkout, back up, restart, wait for health
deploy/team.sh backup [folder]                 # database, accounts and files together
deploy/team.sh restore <folder>                # asks first; the stack must be down
deploy/team.sh admin users                     # cpctl admin, inside the identity container
```

The first `up` writes `~/.reemoat/team.env` with made-up secrets, readable by you alone, and prints the password of the
account `admin` once. The administrator's key that `admin` uses is kept beside it in `team-admin.env`. A backup holds
both files and so every secret of the server: keep it off this computer, and as closely as you would keep them.

The server listens on `127.0.0.1:7890`. **TLS is your own proxy's**, in front of it. The proxy must keep `Host`, send
`x-forwarded-for` and `x-forwarded-proto`, and pass WebSocket upgrades under `/team/`. For an `https` address the first
`up` sets `REEMOAT_TEAM_TRUSTED_PROXY_HOPS=1`; with nothing in front it must be 0. `REEMOAT_TEAM_PUBLISH` and
`REEMOAT_TEAM_PORT` change where it listens. Mail and other identity settings (`REEMOAT_CP_*`) go in the same file.

The address is written into the accounts' tokens and into every machine that joins, so choose it before the first `up`.
A machine joins with the command the page gives, `curl -fsSL <address>/install.sh | sh -s -- --enroll-code <code>`, and
the installer links its daemon to the team server by itself. `/v1/admin` is not reachable through the server.

## Continuous deployment

**Nothing deploys on a push, deliberately.** `.github/workflows/check.yml` runs
the checks and stops there. Beside it, `.github/workflows/deploy.yml` is a
`workflow_dispatch` and nothing else — no push trigger, no schedule — and it
deploys the **control plane only**. The workflow itself decides nothing: it
checks out the ref and calls `deploy/ci-deploy.sh`, which is where the secret
guard, the CI gate and the ssh live so that `deploycheck` can drive every branch
of them with no host and no secrets.

**That script refuses to deploy a daemon**, rather than merely not offering to,
and the reason is the daemon's restart cost: on a machine where you develop and
run agents at once, a deploy interrupts every turn in flight and drops every
pending approval. The sessions come back `interrupted` and resume; the
half-finished work in them does not. So a daemon stays `deploy/deploy.sh
--service daemon`, run by a person on the host, in front of the work it costs.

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
`ghcr.io/rends-east/reemoat/control-plane` under three tags — the version, a
`sha-<12>`, and `latest`. No rolling `0.1` or `0`: under SemVer a 0.x minor is the
breaking one, so those names would promise stability they cannot keep. Build
provenance is attested, verifiable with `gh attestation verify`.

**`linux/amd64` only**, and the reason is the same one the Dockerfile gives against
alpine: `check.yml`'s image job runs on `ubuntu-latest`, so nothing has ever built
or started this image on arm64, and the release path is the wrong place for a
first. `RELEASE_PLATFORMS` is the one variable that changes it — and the price of
admission is a matching matrix entry in `check.yml`, so `imagecheck` gets there
first.

### Running the published image

**A host is in one mode or the other, and `REEMOAT_CP_IMAGE` is what says
which.** A registry-qualified ref pulls; a bare one builds. Set it in the control
plane's env file and `deploy.sh` follows it:

```bash
# in the control plane's env file
REEMOAT_CP_IMAGE='ghcr.io/rends-east/reemoat/control-plane:v0.4.0'
```

```bash
deploy/deploy.sh --service control-plane     # pulls, then restarts only what moved
```

`deploy.sh` prints `source: pull` or `source: build` on every run, so the mode is
in the log rather than inferred from which line produced output.
`REEMOAT_CP_SOURCE=build|pull` overrides the derivation for the one ambiguous
case — an image loaded locally under a registry-shaped name — and an unrecognised
value is refused rather than defaulted.

In pull mode there is no diff to consult, so the pull is unconditional and
`CP_IMAGE_INPUTS` does not apply: `CP_IMAGE_INPUTS` is a *guess* at what a build
would produce, and against a registry the ref names exact bytes. Everything
downstream is unchanged — `cp_image_fingerprint` inspects the local image either
way, so `CP_IMAGE_MOVED` and the `RELAY_INPUTS` rule that decides whether the
fleet's tunnels drop behave exactly as they do after a build.

⚠ **This used not to work, and the instructions above are the fix.** They
previously said to set the variable in the env file and then use `compose.sh`
directly — and the env-file half was inert: compose gives the *shell environment*
precedence over `--env-file` for `${...}` interpolation, and `compose.sh` exported
its own default before compose ever ran. Measured, `deploy/compose.sh config` with
a registry ref in that file still printed `image: reemoat/control-plane:current`.
There is one resolver now (`cp_image_ref` in `lib.sh`), every script reads it, and
`deploycheck` asserts no script holds a second copy of the default.

⚠ **`install.sh` still only builds.** First-time setup on a pull host is
`install.sh` for the env file and the stack, then set the variable and
`deploy.sh`.

⚠ **The published image is `linux/amd64` only** (`RELEASE_PLATFORMS`), so an
arm64 host still builds.
