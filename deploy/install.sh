#!/bin/sh
# Sets up one service on this host: a wizard with a terminal, a plain installer without one or under --non-interactive.
set -eu

# shellcheck source=deploy/lib.sh
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)/lib.sh"

usage() {
  echo "usage: deploy/install.sh daemon [--non-interactive]" >&2
  echo >&2
  echo "  daemon         owns agent sessions on this host; runs them as you" >&2
  echo >&2
  echo "  the server is put up with deploy/team.sh up" >&2
  exit 2
}

SERVICE=""
NON_INTERACTIVE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --non-interactive) NON_INTERACTIVE=1 ;;
    -h | --help) usage ;;
    -*) usage ;;
    *) [ -z "$SERVICE" ] || usage
      SERVICE="$1" ;;
  esac
  shift
done
[ -n "$SERVICE" ] || usage
valid_service "$SERVICE" || usage

echo
echo "installing $SERVICE"
echo "  repository:   $REPO_ROOT"
echo "  supervisor:   $INIT_SYSTEM"

NODE_BIN=$(resolve_bin node "$SERVICE")

NODE_MAJOR=$("$NODE_BIN" -e 'process.stdout.write(String(process.versions.node.split(".")[0]))')
if [ "$NODE_MAJOR" -lt 24 ]; then
  echo >&2
  echo "node $NODE_MAJOR is too old: the daemon requires >= 24." >&2
  echo "  node:sqlite is behind --experimental-sqlite before 24, and it" >&2
  echo "  opens a database before it serves anything." >&2
  exit 2
fi

TSX="$REPO_ROOT/node_modules/.bin/tsx"
if [ ! -x "$TSX" ]; then
  echo >&2
  echo "dependencies are not installed in this checkout." >&2
  echo "  run: (cd $REPO_ROOT && pnpm install --frozen-lockfile)" >&2
  exit 2
fi

# Precondition only: a host with no git must fail now, not in its first deploy.sh after the hard reset.
resolve_bin git "deploy/deploy.sh" >/dev/null
# The daemon's own floor, said here rather than at the first session somebody starts from a phone.
require_git_floor

ENV_FILE=$(env_file "$SERVICE")
ENV_EXAMPLE=$(env_example "$SERVICE")

# A daemon of the older system has this unit name and this home; re-rendering its unit would cut it off from its server.
_other=""
if [ -f "$ENV_FILE" ]; then
  _bound=$(file_value "$ENV_FILE" REEMOAT_CONTROL_PLANE)
  if [ -n "$_bound" ] && [ -z "$(file_value "$ENV_FILE" REEMOAT_TEAM_URL)" ] && ! http_ok "${_bound%/}/team/v1/health"; then
    _other="$ENV_FILE joins this computer's daemon to $_bound, which does not answer as a team server."
  fi
elif svc_installed "$SERVICE"; then
  _other="$(unit_target "$SERVICE") is installed, and there is no $ENV_FILE to say which server it answers."
fi
if [ -n "$_other" ]; then
  echo >&2
  echo "there is already a Reemoat daemon here for another server, and nothing was changed." >&2
  echo "  $_other" >&2
  echo "  To replace it: remove it with the one-line installer's --uninstall, move ~/.reemoat aside, run this again." >&2
  echo "  If that server is a team server, add REEMOAT_TEAM_URL=<its address> to $ENV_FILE." >&2
  exit 2
fi

if [ -f "$ENV_FILE" ]; then
  echo "  environment:  $ENV_FILE (existing, left alone)"
else
  ENV_DIR=$(dirname -- "$ENV_FILE")
  # Only a directory this script created is chmod'd: REEMOAT_ENV_FILE may point into a shared one such as /etc.
  if [ -d "$ENV_DIR" ]; then
    case "$(ls -ld -- "$ENV_DIR" | cut -c1-10)" in
      drwx------) ;;
      *)
        echo "  warning: $ENV_DIR already exists, is not 0700, and is about to hold"
        echo "           a credential. Not re-permissioning a directory I did not make:"
        echo "             chmod 700 $ENV_DIR"
        ;;
    esac
  else
    mkdir -p "$ENV_DIR"
    chmod 700 "$ENV_DIR"
  fi
  cp "$ENV_EXAMPLE" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  echo "  environment:  $ENV_FILE (created from $(basename -- "$ENV_EXAMPLE"))"
fi


# Staged beside the env file, outside any directory the supervisor scans, so nothing can start it.
STAGED_UNIT="$(dirname -- "$ENV_FILE")/$(basename -- "$(unit_target "$SERVICE")").pending"

ask_daemon() {
  echo
  echo "how should this daemon decide who is asking?"
  echo

  _pick=$(choose "identity" \
    "a shared secret — one credential, one machine, no server" \
    "enroll against a server")

  case "$_pick" in
    1)
      _token=$("$NODE_BIN" -e 'process.stdout.write(require("node:crypto").randomBytes(16).toString("hex"))')
      set_env REEMOAT_AUTH shared_secret "$ENV_FILE"
      set_env REEMOAT_TOKEN "$_token" "$ENV_FILE"
      echo
      echo "  shared secret written to $ENV_FILE"
      echo "  every client uses it. No fleet, no grants, nothing to enroll against."
      ;;
    2)
      _cp=$(ask "server URL" "http://127.0.0.1:7890")
      echo
      # The fleet-wide provisioning key is never asked for on the host being provisioned; only a single-use enrollment code travels here.
      echo "  this host needs an enrollment code: single-use, one hour."
      echo
      echo "  whoever will own the machine makes one, on the page under its settings, or with cpctl:"
      echo "    pnpm cpctl addmachine <name>           # creates the machine, prints its code"
      echo "  or an admin makes one for them:"
      echo "    deploy/team.sh admin addmachine <name> --owner <userId>"
      echo "    deploy/team.sh admin enroll <machineId>"
      echo
      _code=$(ask "enrollment code")
      set_env REEMOAT_AUTH signed "$ENV_FILE"
      set_env REEMOAT_CONTROL_PLANE "$_cp" "$ENV_FILE"
      set_env REEMOAT_ENROLL_CODE "$_code" "$ENV_FILE"
      ;;
  esac
}

# The interview writes to a copy moved into place after the last answer, so an interrupted run leaves the example intact for the next cmp.
ENV_PARTIAL="$ENV_FILE.partial"
rm -f "$ENV_PARTIAL"
# restore_tty first because ask_secret turns echo off; the INT arm must exit, since a handler that returns lets the script carry on.
trap 'restore_tty; rm -f "$ENV_PARTIAL"' EXIT
trap 'restore_tty; rm -f "$ENV_PARTIAL"; exit 130' INT TERM

if cmp -s "$ENV_FILE" "$ENV_EXAMPLE" && interactive; then
  ENV_FINAL="$ENV_FILE"
  cp "$ENV_FILE" "$ENV_PARTIAL"
  chmod 600 "$ENV_PARTIAL"
  ENV_FILE="$ENV_PARTIAL"
  ask_daemon
  mv "$ENV_PARTIAL" "$ENV_FINAL"
  ENV_FILE="$ENV_FINAL"
  ENV_ANSWERED=1
else
  ENV_ANSWERED=0
fi

LABEL=$(unit_label "$SERVICE")
LOG_DIR=$(log_dir)
NAME="$LABEL"

# An if, not an AND-list: under set -e a failing AND-list kills a fresh install.
UNIT_EXISTED=0
if svc_installed "$SERVICE"; then UNIT_EXISTED=1; fi

# A unit that will not be started is staged, never installed: launchd loads every plist in LaunchAgents at login.

if [ "$ENV_ANSWERED" = "0" ] && cmp -s "$ENV_FILE" "$ENV_EXAMPLE"; then
  echo
  render_unit "$SERVICE" "$STAGED_UNIT"
  echo "  unit:         $STAGED_UNIT"
  echo "                (staged, not installed — nothing will try to start it)"
  echo
  echo "$ENV_FILE is still the example and is not filled in."
  echo "Not starting $SERVICE: it would fail, and the supervisor would retry it"
  echo "every 10 seconds while you read this."
  echo
  echo "Set at least REEMOAT_TOKEN — the daemon exits 2 without one:"
  echo "  echo \"REEMOAT_TOKEN='\$(openssl rand -hex 16)'\" >> $ENV_FILE"
  echo
  echo "Then run this again, from a terminal, to be walked through the rest."
  exit 0
fi

echo
render_unit "$SERVICE"
TARGET=$(unit_target "$SERVICE")
rm -f "$STAGED_UNIT"
echo "  unit:         $TARGET"

# Before the start, so a unit enabled now also starts at boot (Q4.106).
if [ "$INIT_SYSTEM" = systemd ]; then
  if [ "$(linger_step none)" = off ] && interactive; then
    echo
    echo "  lingering is off for $(id -un), so $LABEL would stop at logout and not start at boot."
    if confirm "turn it on — this runs: sudo loginctl enable-linger $(id -un)" y; then
      linger_step asked >/dev/null
    fi
  fi
  user_bus wait
fi

START_FAILED=0
HEALTH_FAILED=0
if [ "$UNIT_EXISTED" = "1" ]; then
  echo
  echo "  $LABEL is already installed, so this re-reads its unit — which restarts it."
  echo "  every live session becomes 'interrupted'; reattach with: pnpm client resume <id>"
  if svc_reload "$SERVICE"; then
    echo "  reloaded:     $NAME"
  else
    echo "  could not reload $NAME — see $(log_hint "$SERVICE")" >&2
    START_FAILED=1
  fi
elif svc_start "$SERVICE"; then
  echo "  started:      $NAME"
else
  echo "  could not start $NAME — see $(log_hint "$SERVICE")" >&2
  START_FAILED=1
fi

if [ "$START_FAILED" = "0" ]; then
  wait_healthy "$SERVICE" || HEALTH_FAILED=1
fi

echo
echo "done. update it later with: $DEPLOY_DIR/deploy.sh --service $SERVICE"
echo "logs: $(log_hint "$SERVICE")"

case "$INIT_SYSTEM" in
  systemd)
    if ! linger_on; then
      echo
      echo "warning: lingering is off for $(id -un), so this unit stops at logout and"
      echo "         does not start at boot. To fix that, once:"
      echo "           sudo loginctl enable-linger $(id -un)"
    fi
    ;;
  launchd)
    echo
    echo "note: this starts when $(id -un) logs in, not at boot: a gui/ agent needs a"
    echo "      login session. On a headless Mac, enable automatic login."
    ;;
esac

# Deferred to here so an unhealthy start still keeps everything this run captured.
if [ "$START_FAILED" != "0" ] || [ "$HEALTH_FAILED" != "0" ]; then
  echo >&2
  echo "$SERVICE is installed but is not answering." >&2
  echo "  Everything above still happened, including any credential captured." >&2
  echo "  Fix the cause, then: $DEPLOY_DIR/deploy.sh --service $SERVICE --force" >&2
  echo "  logs: $(log_hint "$SERVICE")" >&2
  exit 1
fi
