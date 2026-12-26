#!/bin/sh
# deploy/team.sh up [--url <address>] | down | status | logs [service] | update
# deploy/team.sh backup [folder] | restore <folder> [--yes] | admin <cpctl admin arguments> | two-factor-off <name or address>
set -eu

# shellcheck source=deploy/lib.sh
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)/lib.sh"

SELF="$DEPLOY_DIR/team.sh"
TEAM_ENV=${REEMOAT_TEAM_ENV_FILE:-$HOME/.reemoat/team.env}
TEAM_STATE=$(dirname -- "$TEAM_ENV")
TEAM_ADMIN_ENV="$TEAM_STATE/team-admin.env"
TEAM_PROJECT=reemoat-team
TEAM_IMAGES="reemoat/team reemoat/team-identity"
# How long `up` and `update` wait for both servers to answer.
TEAM_WAIT=${REEMOAT_TEAM_WAIT:-120}

usage() {
  sed -n '2,3s/^# //p' "$SELF"
}

die() {
  echo "$*" >&2
  exit 1
}

engine() {
  "${REEMOAT_DOCKER:-docker}" "$@"
}

# The subshell drops what the caller's shell exports: compose takes it over --env-file.
team_compose() {
  (
    unset REEMOAT_TEAM_PUBLIC_URL REEMOAT_TEAM_DB_PASSWORD REEMOAT_TEAM_SECRET_KEY REEMOAT_TEAM_IDENTITY_KEY REEMOAT_CP_KEY_SECRET REEMOAT_CP_SECRET_KEY REEMOAT_TEAM_TRUSTED_PROXY_HOPS REEMOAT_TEAM_PUBLISH REEMOAT_TEAM_PORT
    REEMOAT_TEAM_ENV_FILE=$TEAM_ENV
    export REEMOAT_TEAM_ENV_FILE
    exec "${REEMOAT_DOCKER:-docker}" compose --project-directory "$DEPLOY_DIR/docker" -p "$TEAM_PROJECT" \
      -f "$DEPLOY_DIR/docker/team.yml" --env-file "$TEAM_ENV" "$@"
  )
}

require_docker() {
  command -v "${REEMOAT_DOCKER:-docker}" >/dev/null 2>&1 || die "docker is needed and was not found."
  engine compose version >/dev/null 2>&1 || die "\`docker compose\` did not answer."
}

require_env() {
  [ -f "$TEAM_ENV" ] || die "there is no $TEAM_ENV here. Start with: $SELF up"
}

origin() {
  _host=$(file_value "$TEAM_ENV" REEMOAT_TEAM_PUBLISH)
  _port=$(file_value "$TEAM_ENV" REEMOAT_TEAM_PORT)
  case "$_host" in
    '' | 0.0.0.0) _host=127.0.0.1 ;;
    '::' | '[::]') _host='[::1]' ;;
  esac
  printf 'http://%s:%s' "$_host" "${_port:-7890}"
}

# /health is identity's, reached through the team server, so the two answers cover both.
wait_up() {
  _o=$(origin)
  _n=0
  while :; do
    if http_ok "$_o/team/v1/health" && http_ok "$_o/health"; then return 0; fi
    _n=$((_n + 1))
    [ "$_n" -lt "$TEAM_WAIT" ] || return 1
    sleep 1
  done
}

wait_database() {
  _n=0
  until team_compose exec -T postgres pg_isready -h 127.0.0.1 -U reemoat -d team >/dev/null 2>&1; do
    _n=$((_n + 1))
    [ "$_n" -lt 60 ] || die "the database did not come up. See: $SELF logs postgres"
    sleep 1
  done
}

images_present() {
  for _image in $TEAM_IMAGES; do
    engine image inspect "$_image:current" >/dev/null 2>&1 || return 1
  done
}

secret() {
  _s=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
  [ ${#_s} -eq 64 ] || die "could not read 32 random bytes from /dev/urandom."
  printf '%s' "$_s"
}

# Each made once and never replaced; an install from before one of them gets it here.
ensure_secret_key() {
  # Authenticator-app secrets are sealed under the first; the team server asks identity which accounts are live with the second.
  for _name in REEMOAT_CP_SECRET_KEY REEMOAT_TEAM_IDENTITY_KEY; do
    if [ -z "$(file_value "$TEAM_ENV" "$_name")" ]; then
      _made=$(secret)
      set_env "$_name" "$_made" "$TEAM_ENV"
    fi
  done
  # Agents' stored environments and arguments are sealed under it.
  [ -z "$(file_value "$TEAM_ENV" REEMOAT_TEAM_SECRET_KEY)" ] || return 0
  _sk=$(head -c 32 /dev/urandom | base64 | tr -d '\n')
  [ ${#_sk} -eq 44 ] || die "could not read 32 random bytes from /dev/urandom."
  set_env REEMOAT_TEAM_SECRET_KEY "$_sk" "$TEAM_ENV"
}

check_url() {
  case "$1" in
    http://?* | https://?*) ;;
    *) die "the address must start with http:// or https://, got \"$1\"" ;;
  esac
  case "${1#*://}" in
    *[!]A-Za-z0-9.:[_-]*) die "the address must be a bare origin such as https://team.example, got \"$1\"" ;;
  esac
}

write_env() {
  _url="$1"
  _port=${REEMOAT_TEAM_PORT:-}
  case "$_port" in *[!0-9]*) die "REEMOAT_TEAM_PORT must be a number." ;; esac
  if [ -z "$_url" ]; then
    interactive || die "no address: run $SELF up --url https://team.example"
    _url=$(ask "the address people and machines will open" "http://127.0.0.1:${_port:-7890}")
  fi
  _url=${_url%/}
  check_url "$_url"
  case "$_url" in https://*) _hops=1 ;; *) _hops=0 ;; esac
  _db=$(secret)
  _key=$(secret)
  [ -d "$TEAM_STATE" ] || { mkdir -p "$TEAM_STATE" && chmod 700 "$TEAM_STATE"; }
  (
    umask 077
    {
      printf 'REEMOAT_TEAM_PUBLIC_URL=%s\n' "$_url"
      printf 'REEMOAT_TEAM_DB_PASSWORD=%s\n' "$_db"
      printf 'REEMOAT_CP_KEY_SECRET=%s\n' "$_key"
      printf 'REEMOAT_TEAM_TRUSTED_PROXY_HOPS=%s\n' "$_hops"
      if [ -n "${REEMOAT_TEAM_PUBLISH:-}" ]; then printf 'REEMOAT_TEAM_PUBLISH=%s\n' "$(sq "$REEMOAT_TEAM_PUBLISH")"; fi
      if [ -n "$_port" ]; then printf 'REEMOAT_TEAM_PORT=%s\n' "$_port"; fi
    } >"$TEAM_ENV.partial"
  )
  mv "$TEAM_ENV.partial" "$TEAM_ENV"
  echo "settings written to $TEAM_ENV"
  case "$_url" in
    http://127.0.0.1* | http://localhost*) ;;
    http://*) echo "note: $_url is not encrypted, and the server listens on 127.0.0.1 unless REEMOAT_TEAM_PUBLISH says otherwise." >&2 ;;
    *) echo "note: put your TLS proxy in front of $(origin); it must keep Host and send x-forwarded-for and x-forwarded-proto." >&2 ;;
  esac
}

# Identity prints the first account's password and key to its log, once; both are taken from there and the log is dropped.
first_account() {
  [ ! -f "$TEAM_ADMIN_ENV" ] || return 0
  _log=$(team_compose logs --no-color --no-log-prefix identity 2>/dev/null) || return 0
  _key=$(printf '%s\n' "$_log" | sed -n 's/^ *API key: \([A-Za-z0-9_-]*\).*/\1/p' | tail -1)
  [ -n "$_key" ] || return 0
  _pass=$(printf '%s\n' "$_log" | sed -n 's/^ *admin password: //p' | tail -1)
  (
    umask 077
    printf 'REEMOAT_CP_KEY=%s\n' "$(sq "$_key")" >"$TEAM_ADMIN_ENV"
  )
  echo
  echo "the first account:  admin"
  if [ -n "$_pass" ]; then
    echo "its password:       $_pass"
    echo "  Shown once and kept nowhere. Save it now."
  fi
  team_compose up -d --no-build --no-deps --force-recreate identity >/dev/null || echo "note: identity's log still holds that password." >&2
}

cmd_up() {
  _url=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --url)
        [ $# -ge 2 ] || die "--url needs a value"
        _url="$2"
        shift 2
        ;;
      *) die "unknown argument: $1" ;;
    esac
  done
  require_docker
  if [ ! -f "$TEAM_ENV" ]; then
    write_env "$_url"
  elif [ -n "$_url" ] && [ "${_url%/}" != "$(file_value "$TEAM_ENV" REEMOAT_TEAM_PUBLIC_URL)" ]; then
    die "the address is already $(file_value "$TEAM_ENV" REEMOAT_TEAM_PUBLIC_URL); enrolled machines know it. To change it, edit $TEAM_ENV."
  fi
  ensure_secret_key
  if ! images_present; then
    echo "building (the first time takes several minutes)"
    team_compose build
  fi
  team_compose up -d --no-build
  _up=0
  wait_up || _up=1
  # Also when unhealthy: the password is in the log whether or not the rest came up.
  first_account
  [ "$_up" = 0 ] && wait_up || die "not answering after ${TEAM_WAIT}s. See: $SELF status, $SELF logs"
  echo
  echo "the team server is up at $(file_value "$TEAM_ENV" REEMOAT_TEAM_PUBLIC_URL)"
}

cmd_status() {
  _bad=0
  for _svc in postgres identity team; do
    _ids=$(team_compose ps -q --status running "$_svc") || die "docker did not answer, so nothing is known."
    if [ -z "$_ids" ]; then
      printf '%-9s stopped\n' "$_svc"
      _bad=1
      continue
    fi
    _ok=0
    case "$_svc" in
      postgres) team_compose exec -T postgres pg_isready -h 127.0.0.1 -U reemoat -d team >/dev/null 2>&1 || _ok=1 ;;
      identity)
        team_compose exec -T identity node -e "fetch('http://127.0.0.1:7888/health',{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" >/dev/null 2>&1 || _ok=1
        ;;
      team) http_ok "$(origin)/team/v1/health" || _ok=1 ;;
    esac
    if [ "$_ok" = 0 ]; then
      printf '%-9s running, answers\n' "$_svc"
    else
      printf '%-9s running, does not answer\n' "$_svc"
      _bad=1
    fi
  done
  return "$_bad"
}

cmd_update() {
  images_present || die "nothing has been built here yet. Start with: $SELF up"
  ensure_secret_key
  for _image in $TEAM_IMAGES; do
    engine tag "$_image:current" "$_image:previous"
  done
  echo "building the checkout at $REPO_ROOT"
  team_compose build
  _backup="$TEAM_STATE/team-backups/$(date -u +%Y%m%dT%H%M%SZ)-before-update"
  if ! "$SELF" backup "$_backup"; then
    for _image in $TEAM_IMAGES; do
      engine tag "$_image:previous" "$_image:current" || true
    done
    die "the backup failed, so nothing was updated."
  fi
  if team_compose up -d --no-build && wait_up; then
    echo "updated, and both servers answer. The backup taken before it: $_backup"
    return 0
  fi
  echo "the update is not healthy. See: $SELF logs" >&2
  echo "to return to what ran before (what was written since the backup is lost):" >&2
  for _image in $TEAM_IMAGES; do
    echo "  docker tag $_image:previous $_image:current" >&2
  done
  echo "  $SELF down && $SELF restore $_backup && $SELF up" >&2
  exit 1
}

# What was running before a backup runs again after it, however the backup ends.
resume() {
  _rc=$?
  rm -rf "$PART"
  # shellcheck disable=SC2086 # a list of service names
  [ -z "$WAS" ] || team_compose start $WAS >/dev/null || echo "note: could not start $WAS again. Run: $SELF up" >&2
  # Both answer only together, so one that ran alone is not waited for.
  [ "$WAS" != " identity team" ] || wait_up || echo "note: not answering after ${TEAM_WAIT}s. See: $SELF status, $SELF logs" >&2
  [ "$DB_WAS" != stopped ] || team_compose stop postgres >/dev/null || true
  exit "$_rc"
}

cmd_backup() {
  require_docker
  require_env
  _out=${1:-$TEAM_STATE/team-backups/$(date -u +%Y%m%dT%H%M%SZ)}
  [ ! -e "$_out" ] || die "$_out is already there. Name a folder that is not."
  umask 077
  mkdir -p "$(dirname -- "$_out")"
  mkdir "$_out.part" || die "$_out.part is left from an earlier run; remove it first."
  PART="$_out.part"
  WAS=""
  for _svc in identity team; do
    [ -z "$(team_compose ps -q --status running "$_svc")" ] || WAS="$WAS $_svc"
  done
  DB_WAS=running
  [ -n "$(team_compose ps -q --status running postgres)" ] || DB_WAS=stopped
  trap resume EXIT
  trap 'exit 130' INT TERM

  echo "stopping the two servers for the copy"
  team_compose stop team identity >/dev/null
  team_compose up -d --no-build postgres >/dev/null
  wait_database
  team_compose exec -T postgres pg_dump -U reemoat -Fc team >"$PART/team.dump"
  team_compose run --rm --no-deps -T identity node -e '
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(process.env.REEMOAT_CP_DB);
    db.prepare("VACUUM INTO ?").run("/tmp/snapshot.db");
    db.close();
    process.stdout.write(require("node:fs").readFileSync("/tmp/snapshot.db"));
  ' >"$PART/identity.db"
  team_compose run --rm --no-deps -T team tar -C /var/lib/reemoat-files -cf - . >"$PART/files.tar"
  for _file in team.dump identity.db files.tar; do
    [ -s "$PART/$_file" ] || die "$_file came out empty; no backup was made."
  done
  cp "$TEAM_ENV" "$PART/team.env"
  [ ! -f "$TEAM_ADMIN_ENV" ] || cp "$TEAM_ADMIN_ENV" "$PART/team-admin.env"
  mv "$PART" "$_out"
  echo "backed up to $_out"
  echo "  it holds the server's secrets; keep a copy off this computer."
}

stop_database() {
  _rc=$?
  team_compose stop postgres >/dev/null || true
  exit "$_rc"
}

cmd_restore() {
  _from=""
  _yes=0
  while [ $# -gt 0 ]; do
    case "$1" in
      --yes) _yes=1 ;;
      -*) die "unknown argument: $1" ;;
      *) _from="$1" ;;
    esac
    shift
  done
  [ -n "$_from" ] || die "which folder? $SELF restore <folder>"
  for _file in team.dump identity.db files.tar team.env; do
    [ -s "$_from/$_file" ] || die "$_from is not a backup: it has no $_file."
  done
  require_docker
  _running=$(engine ps -q --filter "label=com.docker.compose.project=$TEAM_PROJECT") || die "docker did not answer."
  [ -z "$_running" ] || die "the stack is running. Stop it first: $SELF down"
  if [ "$_yes" != 1 ]; then
    interactive || die "restore replaces everything here; say --yes to do it without being asked."
    confirm "replace the database, the accounts and the files here with $_from?" n || die "nothing was changed."
  fi
  umask 077
  if [ ! -f "$TEAM_ENV" ]; then
    [ -d "$TEAM_STATE" ] || mkdir -p "$TEAM_STATE"
    cp "$_from/team.env" "$TEAM_ENV"
  else
    # Identity's keys in the backup open only with the secret they were wrapped under.
    set_env REEMOAT_CP_KEY_SECRET "$(file_value "$_from/team.env" REEMOAT_CP_KEY_SECRET)" "$TEAM_ENV"
    # And the agents' secrets in the database only under theirs.
    for _name in REEMOAT_TEAM_SECRET_KEY REEMOAT_CP_SECRET_KEY REEMOAT_TEAM_IDENTITY_KEY; do
      _sk=$(file_value "$_from/team.env" "$_name")
      [ -z "$_sk" ] || set_env "$_name" "$_sk" "$TEAM_ENV"
    done
  fi
  [ ! -f "$_from/team-admin.env" ] || cp "$_from/team-admin.env" "$TEAM_ADMIN_ENV"
  images_present || team_compose build

  trap stop_database EXIT
  trap 'exit 130' INT TERM
  team_compose up -d --no-build postgres >/dev/null
  wait_database
  # The volume may have been made with another password than the file now names. On stdin, never argv.
  printf "ALTER USER reemoat PASSWORD '%s';\n" "$(file_value "$TEAM_ENV" REEMOAT_TEAM_DB_PASSWORD)" |
    team_compose exec -T postgres psql -q -v ON_ERROR_STOP=1 -U reemoat -d postgres
  team_compose exec -T postgres dropdb --force --if-exists -U reemoat team
  team_compose exec -T postgres createdb -U reemoat team
  team_compose exec -T postgres pg_restore --exit-on-error --no-owner -U reemoat -d team <"$_from/team.dump"
  team_compose run --rm --no-deps -T identity node -e '
    const fs = require("node:fs");
    const db = process.env.REEMOAT_CP_DB;
    fs.writeFileSync(db + ".restore", fs.readFileSync(0), { mode: 0o600 });
    for (const end of ["-wal", "-shm"]) fs.rmSync(db + end, { force: true });
    fs.renameSync(db + ".restore", db);
  ' <"$_from/identity.db"
  team_compose run --rm --no-deps -T team sh -c 'find /var/lib/reemoat-files -mindepth 1 -delete && tar -C /var/lib/reemoat-files -xf -' <"$_from/files.tar"
  echo "restored from $_from. Start it with: $SELF up"
}

cmd_admin() {
  require_docker
  require_env
  [ -f "$TEAM_ADMIN_ENV" ] || die "there is no administrator's key at $TEAM_ADMIN_ENV."
  REEMOAT_CP_KEY=$(file_value "$TEAM_ADMIN_ENV" REEMOAT_CP_KEY)
  export REEMOAT_CP_KEY
  _tty=""
  [ -t 0 ] || _tty=-T
  # `-e NAME` without a value keeps the key out of argv.
  # shellcheck disable=SC2086 # empty or one flag
  team_compose exec $_tty -e REEMOAT_CP_KEY identity node --import tsx scripts/cpctl.ts admin "$@"
}

# For somebody who lost every method, a sole admin too: it writes identity's database and asks for no sign-in.
cmd_two_factor_off() {
  [ $# -eq 1 ] || die "which account? $SELF two-factor-off <name or address>"
  require_docker
  require_env
  _tty=""
  [ -t 0 ] || _tty=-T
  # shellcheck disable=SC2086 # empty or one flag
  team_compose exec $_tty identity node --import tsx scripts/twofactoroff.ts "$1"
}

case "$TEAM_ENV" in
  /*) ;;
  *) die "REEMOAT_TEAM_ENV_FILE must be an absolute path, got \"$TEAM_ENV\"" ;;
esac
[ $# -gt 0 ] || {
  usage >&2
  exit 2
}
VERB="$1"
shift
case "$VERB" in
  up) cmd_up "$@" ;;
  down)
    require_docker
    require_env
    team_compose down
    echo "stopped. The database, the accounts and the files are kept."
    ;;
  status)
    require_docker
    require_env
    cmd_status
    ;;
  logs)
    require_docker
    require_env
    team_compose logs --tail 200 "$@"
    ;;
  update)
    require_docker
    require_env
    cmd_update
    ;;
  backup) cmd_backup "$@" ;;
  restore) cmd_restore "$@" ;;
  admin) cmd_admin "$@" ;;
  two-factor-off) cmd_two_factor_off "$@" ;;
  -h | --help | help) usage ;;
  *)
    usage >&2
    exit 2
    ;;
esac
