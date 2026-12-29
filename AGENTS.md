# Reemoat

`CLAUDE.md` imports this file. The team server stores and sees the content. Agents run on users' machines
as those users, without a sandbox. Never claim end-to-end encryption or a blind server.
See `docs/TEAM.md` for the product and `SECURITY.md` for trust.

## Read only what you need

- Start with the exact symbol, literal text or route in the owning package. For a common name, find files with
  `rg -l` first. Group related names in one query, e.g.
  `rg -n --heading -M 160 --max-columns-preview -C 2 'symbol|caller' paths…`.
- Treat the hits as your first read. Fill gaps by line number, including clipped hits. Aim for the relevant
  function or 20–40 lines at a time. Combine ranges with `sed -n '32,42p;76,88p' file` or Read with offset
  and limit. Expand when needed for correctness. Reopen lines only if changed or missing from context.
- For a question, follow the code until each requested fact is verified. Answer directly with source locations.
  Leave files unchanged. For edits and reviews use the rules below.

## Before editing or judging a diff

From the root ask once for the relevant files together. Prefer files to directories.

```sh
node scripts/rules-for.ts src/registry.ts scripts/daemon.ts
node scripts/rules-for.ts                     # staged, unstaged and untracked
node scripts/rules-for.ts --base origin/team  # PR and local changes
```

Use the actual PR base. If unavailable, name the changed files. `whole` is complete. `lines` indexes
`.claude/rules/`. Read the ranges you need, including relevant table rows. Reuse rules in context,
including those loaded by Claude Code on Read. Look up new areas and refresh rules after compaction.

**Review** the entire diff, including new files without rules. Check every listed statement and invariant.
For each defect give the file and line, a concrete trigger and what goes wrong.
End with what you did not cover.

## Where to work and test

Node >=24, strict TypeScript, ESM. Everything except `packages/web` runs via `tsx`. Use `pnpm install`
for missing dependencies, then `pnpm -s <check>`. Drivers run the real thing.

| Area | Locations | Checks |
|---|---|---|
| Machine daemon, ACP, worktrees, plugins | `src/`, `scripts/daemon.ts`, `plugins/`, `src/team/` for the server link | `daemoncheck [part...]`, `foldercheck` for concurrent git work |
| PostgreSQL team server, feeds, runs, API and MCP | `packages/team` | `teamcheck [part...]` with Docker or `REEMOAT_TEAM_TEST_DATABASE_URL` |
| Identity, SQLite, tokens | `packages/control-plane` | `identitycheck`, `authcheck` |
| Team page and gate | `packages/web`, `packages/ui` | `webcheck`. Read `packages/ui/README.md` before screen edits |
| Shared types and behaviour, board, CLI | `packages/protocol`, `packages/board`, `packages/cli` | `protocolcheck`, `boardcheck`, `clicheck` respectively |
| Gateway, versions, deployment | `src/`, `deploy/team.sh`, `deploy/README.md` | `gatewaycheck`, `pincheck`, `deploycheck` |

Find test parts with `rg -l 'symbol' scripts packages/team/scripts -g 'daemoncheck.*.ts' -g 'teamcheck.*.ts'`.
Run the affected parts together, e.g. `pnpm -s daemoncheck team-link tasks`. Run the full `daemoncheck`
once at the end for cross-cutting changes to `registry.ts`, `session.ts`, `events.ts` or `server.ts`.
`pnpm check` runs all offline drivers. `imagecheck` and `gitfloor` need the network.

For local runs use `pnpm cp` (7888), `pnpm --filter @reemoat/team team` (7890, set
`REEMOAT_TEAM_DATABASE_URL` and `REEMOAT_TEAM_IDENTITY_URL`), `pnpm web` (`REEMOAT_TEAM_DEV_URL`)
and `pnpm daemon`. See `.env.example`. The terminal client is `scripts/client.ts`.

## Invariants

**Daemon**

- Dependencies go `server` → `registry` → `session` → `acp/*`. `events.ts` is shared. Clients may leave
  without the agent noticing. The daemon owns the state and normalizes agents' ACP events. See also
  `src/acp/more.ts` for extra programs.
- `src/` never imports `packages/control-plane`. Share via `src/` or `packages/protocol`.
- No stdout or stderr in `src/`. Inject callbacks and print in `scripts/`. Exceptions are opening stores in
  `store/sqlite.ts` and child entries `plugins/runner.ts` and `acp/bridge/main.ts` (protocol stdout).
- Stored settings override env (`.env.example`). `REEMOAT_HOME` defaults to `~/.reemoat` and holds SQLite
  (`REEMOAT_DB`), worktrees and unreported finishes. Restart interrupts running sessions and restores
  agents except those of team runs.
- Machines dial the team server, never the reverse. Local-only machines dial nothing. Verify tokens offline
  with machine id as `aud`. Only enrollment contacts identity.
- `REEMOAT_ROOTS` limits only the picker. Stripping env gives no isolation. Team runs grant all permissions.
  `SessionRuntime` is the sandbox seam. Test permission prompts with `kimi` or empty `CLAUDE_CONFIG_DIR`
  to avoid settings that grant everything.
- Plugins run as the user. The browser renders descriptions only. Only a button or `--install-agents`
  installs an agent. Daily updates only refresh.

**Servers**

- All workspace changes go through `Feed.write` under the workspace row lock. No network inside.
- `sight.ts` alone determines visibility. New feed kinds are hidden by default. `emitTo` restricts recipients.
- A run token gets only `AGENT_MAY` routes and listed fields. Recheck permission on claim.
  Propagate the bounded chain when an agent causes another run.
- Seal secrets in the vault. Never log, list or return them in refusals. Fetch user addresses only via `Outside`
  or `GitOutside`. Append schema steps to `db.ts`. Never edit a released step.
- Identity's `app.use("/v1/*", …)` gate is positional. Put public routes above it. Schema only grows.
- Leave `legacy/` alone. Keep `LEGACY_STORAGE` in `packages/web/src/cp.ts` for old browsers.

## Change together

- Team route, field, limit or feed kind → `docs/TEAM-API.md`. Feed kinds also need `sight.ts` and the page's `apply.ts` or store.
- Daemon or identity route → `docs/API.md` and route counts there and in the README.
- Hand-copied event or type → `packages/web/src/wire.ts`. Root import into a package → `.dockerignore` and `deploy/docker/Dockerfile`.
- User-visible change → `CHANGELOG.md` under `## [Unreleased]` without Q-numbers. Keep affected rules current.
- Check `docs/DECISIONS.md` before reversing a choice. Record decisions someone could undo, update counts
  in `README.md` and `.github/ISSUE_TEMPLATE/config.yml`. Cite decisions as `Q<group>.<n>`. Q7 lists non-goals.

## Finish a change

Use `.js` relative imports, `node:` builtins, `import type` and hand validation (no zod). Stateful classes use a private
constructor and static async factory. Return unsubscribe functions. Make shutdown idempotent.
Default to no comments. Explain hidden constraints beside the line in two lines at most, including scripts
and configs. Explain empty catches. Keep nearby comments current. No banners, dead code or TODO without a ticket.

Add a regression check to the owning driver. See it fail first when possible. Run the area check,
`pnpm -s typecheck` and `pnpm -s docscheck`. Redirect long output to a temporary file. Show only failures.
Preserve exit codes. Check your diff and `git diff --check`. Keep going until verified.
Lead with the result. Name checks, outcomes and gaps briefly. Commit, push, publish or deploy only when asked.
