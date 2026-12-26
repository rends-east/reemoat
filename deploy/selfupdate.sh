#!/bin/sh
# deploy/selfupdate.sh <state-dir> <version> <commit> <commit-before> [database]. Launched by the daemon as a job of its own.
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

# Only what the half checkout brought goes; what stood there before it stays.
put_back() {
  "$GIT_BIN" -C "$REPO_ROOT" -c core.quotePath=false diff --no-renames --name-only --diff-filter=A "$BEFORE" "$COMMIT" |
    while IFS= read -r _path; do
      [ -n "$("$GIT_BIN" --literal-pathspecs -C "$REPO_ROOT" ls-files --others -- "$_path")" ] || continue
      if grep -qxF -- "$_path" "$STATE/kept"; then continue; fi
      rm -f -- "$REPO_ROOT/$_path" || exit 1
      (cd "$REPO_ROOT" && rmdir -p -- "$(dirname -- "$_path")") 2>/dev/null || true
    done || return 1
  "$GIT_BIN" -C "$REPO_ROOT" reset --quiet --hard "$BEFORE" || return 1
  rm -f "$STATE/broken"
}

# SQLite's own copy of the live file, so what is in the WAL is in it.
copy_database() {
  rm -f "$STATE/database" "$STATE/database.new"
  [ -n "$DB" ] && [ -f "$DB" ] || return 0
  (umask 077 && "$NODE_BIN" -e '
    const { DatabaseSync } = require("node:sqlite");
    new DatabaseSync(process.argv[1], { timeout: 10000 }).prepare("VACUUM INTO ?").run(process.argv[2]);
  ' "$DB" "$STATE/database.new") && mv "$STATE/database.new" "$STATE/database" && return 0
  rm -f "$STATE/database.new"
  return 1
}

stop_daemon() {
  case "$INIT_SYSTEM" in
    launchd)
      _job="gui/$(id -u)/$(unit_label daemon)"
      launchctl bootout "$_job" 2>/dev/null || true
      _n=0
      while launchctl print "$_job" >/dev/null 2>&1; do
        _n=$((_n + 1))
        [ "$_n" -lt 300 ] || return 1
        sleep 0.1
      done
      ;;
    systemd) systemctl --user stop "$(unit_label daemon).service" ;;
  esac
}

# With the daemon stopped, and only where the old code would refuse the file.
database_back() {
  _takes=$(sed -n 's/^export const SCHEMA_VERSION = \([0-9]*\);.*/\1/p' "$REPO_ROOT/src/store/sqlite.ts" 2>/dev/null)
  [ -n "$_takes" ] || return 0
  _newer=$("$NODE_BIN" -e '
    const { DatabaseSync } = require("node:sqlite");
    const row = new DatabaseSync(process.argv[1], { timeout: 10000 }).prepare("PRAGMA user_version").get();
    console.log(Number(row.user_version) > Number(process.argv[2]) ? "yes" : "no");
  ' "$DB" "$_takes") || return 1
  [ "$_newer" = yes ] || return 0
  mv "$STATE/database" "$DB.restore" && rm -f "$DB-wal" "$DB-shm" && mv "$DB.restore" "$DB" || return 1
  _db=", with the database as it was before"
}

LEFT="the checkout is left half changed and could not be put back; Try again puts it back first"

# By hand rather than through the new deploy.sh, which may be what is broken.
go_back() {
  _reason=$1
  printf '%s %s\n' "$BEFORE" "$COMMIT" >"$STATE/broken"
  if ! put_back; then
    finish failed "$_reason, and $LEFT"
    return 0
  fi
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
  _db=""
  if [ -f "$STATE/database" ]; then
    { stop_daemon && database_back; } || _db=", and the database from before could not be put back"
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
      finish failed "$_reason, so the version before it was put back$_db"
      return 0
    fi
    _i=$((_i + 1))
  done
  finish failed "$_reason, and the version before it does not answer either$_db"
}

main() {
  STATE=$1
  VERSION=$2
  COMMIT=$3
  BEFORE=$4
  DB=${5:-}
  take_lock
  : >"$STATE/ran"
  require_deploy_tools daemon
  _origin=$(service_origin daemon)
  URL=${_origin:+$_origin/health}
  WAS=$(sed -n 's/.*DAEMON_VERSION = "\([0-9.]*\)".*/\1/p' "$REPO_ROOT/src/version.ts")
  FORCE=""
  if [ "$("$GIT_BIN" -C "$REPO_ROOT" rev-parse HEAD)" = "$COMMIT" ]; then FORCE=--force; fi
  if [ -n "$("$GIT_BIN" -C "$REPO_ROOT" status --porcelain)" ]; then
    finish failed "the checkout has uncommitted changes"
    return 0
  fi
  # Reading both sides makes a partial clone fetch every blob the checkout will want.
  if ! "$GIT_BIN" -C "$REPO_ROOT" diff --binary --no-ext-diff --no-textconv --no-renames "$BEFORE" "$COMMIT" >/dev/null; then
    finish failed "the new release could not be fetched whole, so nothing was changed"
    return 0
  fi
  if ! copy_database; then
    finish failed "the database could not be copied, most likely for lack of room, so nothing was changed"
    return 0
  fi
  "$GIT_BIN" -C "$REPO_ROOT" -c core.quotePath=false diff --no-renames --name-only --diff-filter=A "$BEFORE" "$COMMIT" |
    while IFS= read -r _path; do
      if [ -e "$REPO_ROOT/$_path" ]; then printf '%s\n' "$_path"; fi
    done >"$STATE/kept"
  # Stays while the tree may be half changed, so a helper that dies here is still cleaned up after.
  printf '%s %s\n' "$BEFORE" "$COMMIT" >"$STATE/broken"

  _deployed=yes
  # shellcheck disable=SC2086  # empty or one flag
  "$DEPLOY_DIR/deploy.sh" --service daemon --ref "$COMMIT" $FORCE || _deployed=no
  if [ "$("$GIT_BIN" -C "$REPO_ROOT" rev-parse HEAD)" != "$COMMIT" ]; then
    if [ -z "$("$GIT_BIN" -C "$REPO_ROOT" status --porcelain || echo unreadable)" ]; then
      rm -f "$STATE/broken"
      finish failed "deploy.sh refused it"
    elif put_back; then
      finish failed "the checkout stopped halfway, so it was put back"
    else
      finish failed "$LEFT"
    fi
    return 0
  fi
  rm -f "$STATE/broken"
  # A slow start fails deploy.sh's own wait and may still be in time for this one.
  if [ "$_deployed" = yes ] || ! says "$WAS"; then
    if comes_up "$VERSION"; then
      rm -f "$STATE/database"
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
