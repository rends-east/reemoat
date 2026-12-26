#!/bin/sh
# deploy/selfupdate.sh <state-dir> <version> <commit> <commit-before>. Launched by the daemon as a job of its own.
set -eu

# shellcheck source=deploy/lib.sh
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)/lib.sh"

# Everything is in functions and read before it runs: the deploy rewrites this file under it.
take_lock() {
  if mkdir "$STATE/lock" 2>/dev/null; then
    :
  else
    _held=$(cat "$STATE/lock/pid" 2>/dev/null || true)
    if [ -n "$_held" ] && kill -0 "$_held" 2>/dev/null; then exit 0; fi
    rm -rf "$STATE/lock"
    mkdir "$STATE/lock" || exit 0
  fi
  echo $$ >"$STATE/lock/pid"
  trap 'rm -rf "$STATE/lock"' EXIT
}

# Whether /health answers with this version.
says() {
  [ -n "$URL" ] && "$NODE_BIN" -e '
    fetch(process.argv[1], { signal: AbortSignal.timeout(2000) })
      .then((r) => r.json())
      .then((j) => process.exit(j.version === process.argv[2] ? 0 : 1))
      .catch(() => process.exit(1));
  ' "$URL" "$1" 2>/dev/null
}

# Within the bound, and still so a few seconds later.
comes_up() {
  _n=0
  while [ "$_n" -lt "${REEMOAT_SELF_UPDATE_HEALTH_S:-60}" ]; do
    if says "$1"; then
      sleep 3
      says "$1" && return 0
    fi
    _n=$((_n + 1))
    sleep 1
  done
  return 1
}

finish() {
  [ "$1" = ok ] || printf '%s %s\n' "$VERSION" "$2" >"$STATE/failed"
  printf '%s %s %s\n' "$1" "$VERSION" "${2:-}" >"$STATE/result"
  echo "self-update helper: $VERSION $1 ${2:-}"
}

# By hand rather than through the new deploy.sh, which may be what is broken.
go_back() {
  _reason=$1
  "$GIT_BIN" -C "$REPO_ROOT" reset --quiet --hard "$BEFORE"
  _i=0
  until (cd "$REPO_ROOT" && "$PNPM_BIN" install --frozen-lockfile); do
    _i=$((_i + 1))
    [ "$_i" -lt 3 ] || break
    sleep 5
  done
  # Never restarted: the daemon that answers is the old one, and stays.
  if [ -n "$WAS" ] && says "$WAS"; then
    finish failed "$_reason"
    return 0
  fi
  _i=0
  while [ "$_i" -lt 3 ]; do
    _unit=$(unit_target daemon)
    render_unit daemon "$_unit.new"
    if cmp -s "$_unit.new" "$_unit"; then
      rm -f "$_unit.new"
      svc_restart daemon || svc_start daemon || true
    else
      mv "$_unit.new" "$_unit"
      svc_reload daemon || true
    fi
    if comes_up "$WAS"; then
      finish failed "$_reason, so the version before it was put back"
      return 0
    fi
    _i=$((_i + 1))
  done
  finish failed "$_reason, and the version before it does not answer either"
}

main() {
  STATE=$1
  VERSION=$2
  COMMIT=$3
  BEFORE=$4
  take_lock
  : >"$STATE/ran"
  require_deploy_tools daemon
  _origin=$(service_origin daemon)
  URL=${_origin:+$_origin/health}
  WAS=$(sed -n 's/.*DAEMON_VERSION = "\([0-9.]*\)".*/\1/p' "$REPO_ROOT/src/version.ts")
  FORCE=""
  if [ "$("$GIT_BIN" -C "$REPO_ROOT" rev-parse HEAD)" = "$COMMIT" ]; then FORCE=--force; fi

  _deployed=yes
  # shellcheck disable=SC2086  # empty or one flag
  "$DEPLOY_DIR/deploy.sh" --service daemon --ref "$COMMIT" $FORCE || _deployed=no
  if [ "$("$GIT_BIN" -C "$REPO_ROOT" rev-parse HEAD)" != "$COMMIT" ]; then
    finish failed "deploy.sh refused it"
    return 0
  fi
  # A slow start fails deploy.sh's own wait and may still be in time for this one.
  if [ "$_deployed" = yes ] || ! says "$WAS"; then
    if comes_up "$VERSION"; then
      finish ok
      return 0
    fi
    go_back "the new version did not answer"
  else
    go_back "deploy.sh failed"
  fi
}

main "$@"
exit 0
