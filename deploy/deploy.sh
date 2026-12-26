#!/bin/sh
# deploy/deploy.sh [--service daemon|all] [--ref <git-ref>] [--force]
# Restarts only what the change touched. A server is updated by deploy/team.sh update.
set -eu

# shellcheck source=deploy/lib.sh
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)/lib.sh"

REF="origin/main"
WANT=""
FORCE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --service)
      [ $# -ge 2 ] || {
        echo "--service needs a value" >&2
        exit 2
      }
      WANT="$2"
      shift 2
      ;;
    --ref)
      [ $# -ge 2 ] || {
        echo "--ref needs a value" >&2
        exit 2
      }
      REF="$2"
      shift 2
      ;;
    --force)
      FORCE=1
      shift
      ;;
    -h | --help)
      echo "usage: deploy/deploy.sh [--service daemon|all] [--ref <git-ref>] [--force]"
      exit 0
      ;;
    *)
      echo "unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

TARGETS=""
case "$WANT" in
  "" | all)
    for svc in $SERVICES; do
      if svc_installed "$svc"; then TARGETS="${TARGETS:+$TARGETS }$svc"; fi
    done
    if [ -z "$TARGETS" ]; then
      echo "no Reemoat services are installed on this machine." >&2
      echo "  run: $DEPLOY_DIR/install.sh daemon" >&2
      exit 2
    fi
    ;;
  *)
    valid_service "$WANT" || {
      echo "unknown service: $WANT (expected one of: $SERVICES)" >&2
      exit 2
    }
    svc_installed "$WANT" || {
      echo "$WANT is not installed on this machine." >&2
      echo "  run: $DEPLOY_DIR/install.sh $WANT" >&2
      exit 2
    }
    TARGETS="$WANT"
    ;;
esac

echo "deploying: $TARGETS"
echo "  repository: $REPO_ROOT"

# Before anything irreversible: a missing tool must fail before git reset --hard moves the checkout.
require_deploy_tools $TARGETS

# After the reset a failure leaves the source at NEW and dependencies at OLD, so the trap says how to recover.
DEPLOY_STAGE=pre-reset
_on_exit() {
  _rc=$?
  case "${DEPLOY_STAGE:-}" in
    post-reset)
      [ "$_rc" -ne 0 ] || return 0
      echo >&2
      echo "deploy failed with the checkout already moved to ${NEW_SHORT:-?}." >&2
      echo "  dependencies may still be from ${OLD_SHORT:-?}, and the services are running" >&2
      echo "  whatever they last loaded." >&2
      ;;
    *) exit "$_rc" ;;
  esac
  echo >&2
  echo "  fix and retry:  $DEPLOY_DIR/deploy.sh --force" >&2
  echo "  or roll back:   $DEPLOY_DIR/deploy.sh --ref ${OLD_SHORT:-<old-sha>}" >&2
  exit "$_rc"
}
trap _on_exit EXIT

if [ -n "$("$GIT_BIN" -C "$REPO_ROOT" status --porcelain)" ]; then
  echo >&2
  echo "the working tree at $REPO_ROOT has uncommitted changes." >&2
  echo "deploy would run 'git reset --hard' and destroy them. Refusing." >&2
  echo >&2
  echo "  commit or stash them, or deploy from a separate clone:" >&2
  echo "    git clone <url> ~/srv/reemoat && ~/srv/reemoat/deploy/install.sh ..." >&2
  exit 2
fi

OLD=$("$GIT_BIN" -C "$REPO_ROOT" rev-parse HEAD)

if ! "$GIT_BIN" -C "$REPO_ROOT" fetch --quiet --prune origin; then
  # Not fatal: --ref may name a commit this clone holds, which is the rollback-during-an-outage case.
  echo "  warning: git fetch failed; resolving $REF from the local clone"
fi

NEW=$("$GIT_BIN" -C "$REPO_ROOT" rev-parse --verify "${REF}^{commit}" 2>/dev/null) || {
  echo "cannot resolve ref: $REF" >&2
  exit 2
}

if [ "$OLD" = "$NEW" ] && [ "$FORCE" -eq 0 ]; then
  echo "  already at $("$GIT_BIN" -C "$REPO_ROOT" rev-parse --short "$NEW") — nothing to do"
  echo
  _idle_failed=""
  for svc in $TARGETS; do
    running=$(svc_pid "$svc" || true)
    echo "$svc: pid ${running:-none}"
    wait_healthy "$svc" || _idle_failed="${_idle_failed:+$_idle_failed }$svc"
  done
  [ -z "$_idle_failed" ] || {
    echo "not answering: $_idle_failed" >&2
    exit 1
  }
  exit 0
fi

OLD_SHORT=$("$GIT_BIN" -C "$REPO_ROOT" rev-parse --short "$OLD")
NEW_SHORT=$("$GIT_BIN" -C "$REPO_ROOT" rev-parse --short "$NEW")
echo "  $OLD_SHORT -> $NEW_SHORT ($REF)"

echo "  $("$GIT_BIN" -C "$REPO_ROOT" log -1 --format='%an, %ad — %s' --date=short "$NEW")"
if [ -n "${REEMOAT_DEPLOY_REQUIRE_SIGNATURE:-}" ]; then
  if "$GIT_BIN" -C "$REPO_ROOT" verify-commit "$NEW" 2>/dev/null; then
    echo "  signature: ok"
  else
    echo "commit $NEW_SHORT carries no signature this machine trusts," >&2
    echo "and REEMOAT_DEPLOY_REQUIRE_SIGNATURE is set. Refusing." >&2
    exit 2
  fi
fi

"$GIT_BIN" -C "$REPO_ROOT" reset --quiet --hard "$NEW"
DEPLOY_STAGE=post-reset

CHANGED=$("$GIT_BIN" -C "$REPO_ROOT" diff --name-only "$OLD" "$NEW")

touched() {
  if [ "$FORCE" -eq 1 ]; then return 0; fi
  for _pat in "$@"; do
    if printf '%s\n' "$CHANGED" | grep -Eq "$_pat"; then return 0; fi
  done
  return 1
}

INSTALL_DEPS='^package\.json$|^pnpm-lock\.yaml$|^pnpm-workspace\.yaml$|^packages/[^/]+/package\.json$'

# Root manifest only: a packages/web or lockfile-only change must not restart the daemon and drop its live turns.
RESTART_DEPS='^package\.json$'

# The workspace packages the daemon imports as source run in its process too.
SHARED='^src/|^packages/(board|protocol)/src/'

# Only this machine's init system's template: the other one is inert here and must not trigger a reload.
UNITS="^deploy/$INIT_SYSTEM/"

if touched "$INSTALL_DEPS" || [ ! -x "$REPO_ROOT/node_modules/.bin/tsx" ]; then
  echo "  pnpm install"
  (cd "$REPO_ROOT" && "$PNPM_BIN" install --frozen-lockfile)
else
  echo "  pnpm install: skipped (no manifest or lockfile change)"
fi

restart_list=""
reload_list=""

FAILED=""

for svc in $TARGETS; do
  echo
  echo "$svc:"

  # Rendered to one side and compared, so a template edit that leaves the rendered bytes alone costs no reload.
  if touched "$UNITS"; then
    _unit=$(unit_target "$svc")
    render_unit "$svc" "$_unit.new"
    if cmp -s "$_unit.new" "$_unit"; then
      rm -f "$_unit.new"
      echo "  unit: unchanged (template moved, render did not)"
    else
      mv "$_unit.new" "$_unit"
      echo "  unit: re-rendered ($_unit)"
      reload_list="${reload_list:+$reload_list }$svc"
    fi
  fi

  case "$svc" in
    daemon)
      # Refresh, never install, the agent CLIs before the restart: pnpm install brings none (Q4.114); the channel is passed so a stable host stays stable (Q4.115).
      # Every prune is withheld, since only the daemon knows which harness has a live agent; a refresh is seen at the CLI's next use (Q6.112).
      _daemon_env=$(env_file daemon)
      _agent_updates=$(file_value "$_daemon_env" REEMOAT_AGENT_UPDATES | tr '[:upper:]' '[:lower:]')
      case "$_agent_updates" in
        off | 0 | false | no | never)
          echo "  agents: off (REEMOAT_AGENT_UPDATES=$_agent_updates), so nothing is installed or refreshed here either"
          ;;
        *)
          # Lowercased, as the daemon's agentSourceFrom reads it, so one env file never gives two answers.
          _agent_source=$(file_value "$_daemon_env" REEMOAT_AGENT_SOURCE | tr '[:upper:]' '[:lower:]')
          [ "$_agent_source" = npm ] || _agent_source=vendor
          _agent_channel=$(file_value "$_daemon_env" REEMOAT_AGENT_CHANNEL | tr '[:upper:]' '[:lower:]')
          [ "$_agent_channel" = stable ] || _agent_channel=latest
          _agent_claude=$(file_value "$_daemon_env" CLAUDE_CODE_EXECUTABLE)
          _agent_codex=$(file_value "$_daemon_env" CODEX_PATH)
          echo "  agents ($_agent_source, refresh only)"
          (
            PATH="${NODE_BIN:+$(dirname -- "$NODE_BIN"):}$PATH"; export PATH
            [ -z "$_agent_claude" ] || { CLAUDE_CODE_EXECUTABLE=$_agent_claude; export CLAUDE_CODE_EXECUTABLE; }
            [ -z "$_agent_codex" ] || { CODEX_PATH=$_agent_codex; export CODEX_PATH; }
            "$REPO_ROOT/deploy/agents.sh" --source "$_agent_source" --channel "$_agent_channel" --refresh-only --skip claude --skip codex --skip opencode --skip kimi --skip grok --skip cursor
          ) || echo "  agents: the script did not finish; the daemon retries daily" >&2
          ;;
      esac
      if touched "$SHARED" '^scripts/daemon\.ts$' "$RESTART_DEPS" '^deploy/run-daemon\.sh$'; then
        restart_list="${restart_list:+$restart_list }$svc"
      fi
      ;;
  esac
done

act_list="$reload_list"
for svc in $restart_list; do
  case " $reload_list " in
    *" $svc "*) ;;
    *) act_list="${act_list:+$act_list }$svc" ;;
  esac
done

echo
if [ -z "$act_list" ]; then
  echo "restart: none"
else
  # A case over every service with no catch-all: a missing arm would announce the wrong cost.
  for svc in $act_list; do
    case "$svc" in
      daemon)
        echo "restart: daemon — the daemon reattaches an agent to each session on"
        echo "         its way back up, in the same conversation. A turn that was"
        echo "         in flight does not continue, and a pending approval is gone."
        ;;
    esac
  done
fi

# Failures are collected, not fatal: every target is finished and the exit status is decided at the end.

for svc in $TARGETS; do
  before=$(svc_pid "$svc" || true)
  case " $reload_list " in
    *" $svc "*)
      if svc_reload "$svc"; then
        echo "$svc: pid ${before:-none} -> $(svc_pid "$svc" || true) (unit reloaded)"
      else
        echo "$svc: reload FAILED" >&2
        FAILED="${FAILED:+$FAILED }$svc"
        continue
      fi
      ;;
    *)
      case " $restart_list " in
        *" $svc "*)
          if svc_restart "$svc"; then
            echo "$svc: pid ${before:-none} -> $(svc_pid "$svc" || true)"
          else
            echo "$svc: restart FAILED" >&2
            FAILED="${FAILED:+$FAILED }$svc"
            continue
          fi
          ;;
        *)
          echo "$svc: pid ${before:-none} (unchanged)"
          ;;
      esac
      ;;
  esac
  wait_healthy "$svc" || FAILED="${FAILED:+$FAILED }$svc"
done

# The deploy itself is finished; clearing the stage keeps the EXIT trap's warning off a successful run.
DEPLOY_STAGE=done

echo
if [ -n "$FAILED" ]; then
  echo "deployed $("$GIT_BIN" -C "$REPO_ROOT" rev-parse --short "$NEW")" >&2
  echo "but these are not answering: $FAILED" >&2
  for svc in $FAILED; do echo "  logs: $(log_hint "$svc")" >&2; done
  exit 1
fi
echo "deployed $("$GIT_BIN" -C "$REPO_ROOT" rev-parse --short "$NEW")"
